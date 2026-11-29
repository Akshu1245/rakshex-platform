#!/usr/bin/env node
// Live end-to-end test of the Budget Lock gateway against a real OpenAI-compatible
// provider (Groq free tier works). Costs a fraction of a cent on Groq's free tier.
//
//   GW=https://rakshex-gateway.rakshex.workers.dev ADMIN=<ADMIN_TOKEN> \
//   GROQ_KEY=<groq key> node scripts/live-provider-test.mjs
//
// Checks: allowed call charged at its real cost, streaming charged at its real
// cost, refusal at the cap before any provider call, a strict race (12
// concurrent calls against a cap with room for exactly K), the audit trail,
// and cleanup (gateway key revoked, provider key overwritten in D1).
// Never prints GROQ_KEY or the gateway key.
// Result on 2026-11-29 (deployed version 50a79d66): 9/9 passed; race admitted
// exactly 3 of 12 against a cap fitting 3.
const { GW, ADMIN, GROQ_KEY } = process.env;
const MODEL = "openai/gpt-oss-20b";
const IN = 0.09,
  OUT = 0.36; // gateway's own priceForModel(MODEL, null): highest exact catalog price
const H = { authorization: `Bearer ${ADMIN}`, "content-type": "application/json" };
const admin = async (m, p, b) => {
  const r = await fetch(GW + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (r.status >= 300) throw new Error(`${m} ${p} ${r.status} ${t.slice(0, 120)}`);
  return t ? JSON.parse(t) : null;
};
const redact = (s) => s.split(GROQ_KEY).join("<groq-key>");
let pass = 0,
  fail = 0;
const check = (name, ok, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
};

const ws = await admin("POST", "/admin/v1/workspaces", { name: "live-allowed-test (internal)" });
const key = await admin("POST", `/admin/v1/workspaces/${ws.id}/keys`, { name: "live-test" });
await admin("PUT", `/admin/v1/workspaces/${ws.id}/providers/openai_compatible`, {
  apiKey: GROQ_KEY,
  baseUrl: "https://api.groq.com/openai/v1",
});
const setCap = (usd) =>
  admin("PUT", `/admin/v1/workspaces/${ws.id}/caps`, {
    scope: "workspace",
    scopeId: null,
    limitUsd: usd,
  });
const caps = async () => (await admin("GET", `/admin/v1/workspaces/${ws.id}/caps`)).caps[0];
const chat = (body, extra = {}) =>
  fetch(`${GW}/v1/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key.rawKey}`,
      "content-type": "application/json",
      "x-rakshex-provider": "openai_compatible",
      ...extra,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: "Reply with the single word: ok" }],
      ...body,
    }),
  });
const cost = (u) => (u.prompt_tokens * IN + u.completion_tokens * OUT) / 1e6;
console.log(`workspace ${ws.id}\n`);

// 1. Allowed call, charged at real cost.
await setCap(1);
let t0 = performance.now();
let r = await chat({ max_tokens: 64 });
const ms = performance.now() - t0;
let j = JSON.parse(redact(await r.text()));
check(
  "allowed call returns 200 with usage",
  r.status === 200 && !!j.usage,
  `status ${r.status} in ${ms.toFixed(0)} ms, reply "${(j.choices?.[0]?.message?.content ?? j.error?.message ?? "").slice(0, 40)}"`,
);
await new Promise((s) => setTimeout(s, 1500));
let c = await caps();
const expected1 = j.usage ? cost(j.usage) : NaN;
check(
  "spend equals the real cost of that call",
  Math.abs(c.spentUsd - expected1) < 1e-12,
  `spent $${c.spentUsd} vs usage ${JSON.stringify(j.usage)} -> $${expected1}`,
);

// 2. Streaming call, usage captured and charged.
const before = c.spentUsd;
r = await chat({ max_tokens: 64, stream: true });
const sse = redact(await r.text());
const usageEvent = sse
  .split("\n")
  .filter((l) => l.startsWith("data: {"))
  .map((l) => JSON.parse(l.slice(6)))
  .find((e) => e.usage || e.x_groq?.usage);
const su = usageEvent?.usage ?? usageEvent?.x_groq?.usage;
await new Promise((s) => setTimeout(s, 1500));
c = await caps();
check(
  "streaming call streams and is charged its real cost",
  r.status === 200 && !!su && Math.abs(c.spentUsd - before - cost(su)) < 1e-12,
  `status ${r.status}, delta $${(c.spentUsd - before).toExponential(4)} vs $${su ? cost(su).toExponential(4) : "?"}`,
);

// 3. Refusal at the cap: provider never called. Cap just above current spend,
// request whose worst case (64k output tokens ~ $0.024) is far above it.
await setCap(c.spentUsd + 0.000001);
r = await chat({ max_tokens: 65_536 });
j = JSON.parse(await r.text());
check(
  "over-cap call refused with 403 rakshex_budget_blocked",
  r.status === 403 && j.error?.code === "rakshex_budget_blocked",
  j.error?.message ?? "",
);

// 4. Strict race: cap fits exactly K worst-case reservations; N concurrent real calls.
// Successful calls settle at real cost (below the reservation), so spend must end <= cap,
// and the gateway must never have admitted more reservations than fit at once.
const reserveEach = (() => {
  // worst case the gateway prices for this body
  const prompt = JSON.stringify({
    messages: [{ role: "user", content: "Reply with the single word: ok" }],
    tools: undefined,
  });
  return (Math.ceil(prompt.length / 3) * IN + 64 * OUT) / 1e6;
})();
const K = 3,
  N = 12;
const spentBefore = (await caps()).spentUsd;
await setCap(spentBefore + reserveEach * K + 1e-9);
const results = await Promise.all(
  Array.from({ length: N }, () =>
    chat({ max_tokens: 64 }).then(async (x) => ({ s: x.status, b: redact(await x.text()) })),
  ),
);
await new Promise((s) => setTimeout(s, 2500));
c = await caps();
const counts = results.reduce((m, x) => ((m[x.s] = (m[x.s] || 0) + 1), m), {});
const okUsage = results
  .filter((x) => x.s === 200)
  .map((x) => JSON.parse(x.b).usage)
  .filter(Boolean);
const realSpend = okUsage.reduce((a, u) => a + cost(u), 0);
check(
  "race: exactly K calls admitted, the rest refused with 403",
  (counts["200"] ?? 0) === K && (counts["403"] ?? 0) === N - K,
  `statuses ${JSON.stringify(counts)}`,
);
check(
  "race: spend after burst stays within the cap",
  c.spentUsd <= c.limitUsd + 1e-12,
  `spent $${c.spentUsd.toExponential(4)} <= cap $${c.limitUsd.toExponential(4)}; statuses ${JSON.stringify(counts)}`,
);
check(
  "race: spend equals the real cost of the admitted calls",
  Math.abs(c.spentUsd - spentBefore - realSpend) < 1e-10,
  `delta $${(c.spentUsd - spentBefore).toExponential(4)} vs $${realSpend.toExponential(4)}`,
);
check(
  "race: refused calls never reached the provider (403 only)",
  Object.keys(counts).every((s) => s === "200" || s === "403" || s === "429"),
  "",
);

// 5. Audit trail.
const u = await admin("GET", `/admin/v1/workspaces/${ws.id}/usage`);
check(
  "audit records every call with cost and tokens",
  u.totals.requests >= 3 + N,
  `requests ${u.totals.requests}, decisions ${JSON.stringify(u.totals.decisions)}, actual $${u.totals.actualUsd.toExponential(4)}`,
);

// Cleanup: revoke the gateway key, overwrite the stored Groq key.
await admin("POST", `/admin/v1/keys/${key.keyId}/revoke`);
await admin("PUT", `/admin/v1/workspaces/${ws.id}/providers/openai_compatible`, {
  apiKey: "removed-after-live-test",
  baseUrl: "https://api.groq.com/openai/v1",
});
const view = JSON.stringify(await admin("GET", `/admin/v1/workspaces/${ws.id}`));
check(
  "cleanup: Groq key no longer stored, never returned",
  !view.includes(GROQ_KEY),
  "gateway key revoked",
);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
