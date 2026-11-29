#!/usr/bin/env node
/**
 * Measure the live gateway from this machine. Costs $0: no request reaches a
 * paid provider with a real key.
 *
 *   RAKSHEX_GATEWAY_URL=https://rakshex-gateway.rakshex.workers.dev \
 *   RAKSHEX_ADMIN_TOKEN=... node scripts/measure-live.mjs [--n 40] [--burst 30]
 *
 * 1. Latency (client side, includes this machine's network): /health, a
 *    rejected key (401, D1 lookup), and a budget refusal (403: auth + pricing +
 *    Durable Object reserve).
 * 2. Burst at the cap: one workspace with a cap that fits exactly K worst-case
 *    reservations, a dummy provider key, and N concurrent calls. Admitted calls
 *    reach the provider, get 401 for the dummy key, and are settled at $0, so
 *    a reservation can be released and reused while the burst is still
 *    arriving. "admitted" can therefore exceed K without any race. The strict
 *    check is that spend after the burst is exactly $0 and the counter never
 *    went negative or stuck (all reservations settled).
 */

const BASE = (process.env.RAKSHEX_GATEWAY_URL || "").replace(/\/+$/, "");
const ADMIN = process.env.RAKSHEX_ADMIN_TOKEN || "";
if (!/^https:\/\//.test(BASE) || !ADMIN) {
  console.error("set RAKSHEX_GATEWAY_URL (https) and RAKSHEX_ADMIN_TOKEN");
  process.exit(1);
}
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : dflt;
};
const N = arg("n", 40);
const BURST = arg("burst", 30);

const adminH = { authorization: `Bearer ${ADMIN}`, "content-type": "application/json" };
async function admin(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: adminH, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${t.slice(0, 120)}`);
  return t ? JSON.parse(t) : null;
}

function pct(xs, p) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
const fmt = (xs) =>
  `p50 ${pct(xs, 50).toFixed(0)} ms  p95 ${pct(xs, 95).toFixed(0)} ms  min ${Math.min(...xs).toFixed(0)}  max ${Math.max(...xs).toFixed(0)}`;

async function timed(fn) {
  const t0 = performance.now();
  const r = await fn();
  await r.text();
  return { ms: performance.now() - t0, status: r.status };
}

async function series(label, fn, expect) {
  await (await fn()).text(); // warm the connection and the isolate
  const ms = [];
  for (let i = 0; i < N; i++) {
    const r = await timed(fn);
    if (r.status !== expect) throw new Error(`${label}: expected ${expect}, got ${r.status}`);
    ms.push(r.ms);
  }
  console.log(`${label.padEnd(26)} n=${N}  ${fmt(ms)}`);
}

const chat = (key, maxTokens) =>
  fetch(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "gpt-4o-mini", max_tokens: maxTokens, messages: [{ role: "user", content: "hi" }] }),
  });

// Setup: a throwaway workspace with a dummy provider key (never valid).
const ws = await admin("POST", "/admin/v1/workspaces", { name: "measure-live (internal)" });
const key = await admin("POST", `/admin/v1/workspaces/${ws.id}/keys`, { name: "measure" });
await admin("PUT", `/admin/v1/workspaces/${ws.id}/providers/openai`, { apiKey: "sk-dummy-invalid-measure" });
await admin("PUT", `/admin/v1/workspaces/${ws.id}/caps`, { scope: "workspace", scopeId: null, limitUsd: 0.0001 });

console.log(`gateway ${BASE}  workspace ${ws.id}\n`);
await series("GET /health", () => fetch(`${BASE}/health`), 200);
await series("401 bad key", () => chat("rkx_AAAAAAAAAAAA_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", 16), 401);
await series("403 budget refusal", () => chat(key.rawKey, 1_000_000), 403);

// Burst at the cap. gpt-4o-mini worst case for max_tokens 1000 ~ $0.0006.
const K = 3;
const perCall = 0.0006 + 0.0000005;
await admin("PUT", `/admin/v1/workspaces/${ws.id}/caps`, { scope: "workspace", scopeId: null, limitUsd: perCall * K });
const t0 = performance.now();
const results = await Promise.all(Array.from({ length: BURST }, () => chat(key.rawKey, 1000).then(async (r) => (await r.text(), r.status))));
const wall = performance.now() - t0;
const counts = results.reduce((m, s) => ((m[s] = (m[s] || 0) + 1), m), {});
await new Promise((r) => setTimeout(r, 1500)); // let waitUntil settles finish
const caps = await admin("GET", `/admin/v1/workspaces/${ws.id}/caps`);
const spent = caps.caps[0].spentUsd;
console.log(`\nburst: ${BURST} concurrent calls, cap fits ${K} reservations, wall ${wall.toFixed(0)} ms`);
console.log(`  status counts: ${JSON.stringify(counts)}  (401 = admitted, provider rejected dummy key; 403 = refused by cap)`);
console.log(`  spend after burst: $${spent}  -> ${spent === 0 ? "PASS (every reservation settled, nothing leaked)" : "FAIL"}`);

await admin("POST", `/admin/v1/keys/${key.keyId}/revoke`);
console.log(`\ncleanup: key revoked (workspace ${ws.id} kept for the audit trail)`);
if (spent !== 0) process.exit(2);
