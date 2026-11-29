// Run: node --test scripts/create-partner.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPlan, buildPlan, parseArgs, summary } from "./create-partner.mjs";

const ENV = {
  RAKSHEX_GATEWAY_URL: "https://gw.example",
  RAKSHEX_ADMIN_TOKEN: "admin-token-123",
  PARTNER_PROVIDER_KEY: "sk-partner-SECRET",
};

test("parses flags and refuses stray arguments", () => {
  assert.deepEqual(parseArgs(["--name", "Acme", "--yes"]), { yes: true, name: "Acme" });
  assert.throws(() => parseArgs(["--name"]), /needs a value/);
  assert.throws(() => parseArgs(["oops"]), /unexpected/);
});

test("validates inputs before any network call", () => {
  const base = { name: "Acme", "monthly-cap-usd": "50" };
  assert.throws(() => buildPlan(base, { ...ENV, RAKSHEX_GATEWAY_URL: "http://gw.example" }), /https origin/);
  assert.throws(() => buildPlan(base, { ...ENV, PARTNER_PROVIDER_KEY: "" }), /env only/);
  assert.throws(() => buildPlan({ ...base, "monthly-cap-usd": "-1" }, ENV), /above 0/);
  assert.throws(() => buildPlan({ ...base, provider: "openai_compatible" }, ENV), /--base-url is required/);
  assert.throws(() => buildPlan({ ...base, "base-url": "https://x.example" }, ENV), /only for openai_compatible/);
  assert.throws(() => buildPlan({ ...base, "agent-cap-usd": "5" }, ENV), /needs --agent/);
  assert.throws(() => buildPlan({ ...base, "webhook-url": "https://h.example" }, ENV), /PARTNER_WEBHOOK_SECRET/);
  const plan = buildPlan(base, ENV);
  assert.equal(plan.monthlyCapUsd, 50);
  assert.ok(plan.lines.every((l) => !l.includes("sk-partner-SECRET")), "dry-run plan must not show the key");
});

test("applies the plan in order with the admin token and never leaks the provider key", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init.method, auth: init.headers.authorization, body: init.body ? JSON.parse(init.body) : undefined, redirect: init.redirect });
    const path = new URL(url).pathname;
    if (path === "/admin/v1/workspaces") return new Response(JSON.stringify({ id: "ws_abc" }), { status: 201 });
    if (path.endsWith("/owner-tokens")) return new Response(JSON.stringify({ tokenId: "TOKID0000001", rawToken: "rkxo_TOKID0000001_" + "o".repeat(32) }), { status: 201 });
    if (path.endsWith("/keys")) return new Response(JSON.stringify({ keyId: "KEYID0000001", rawKey: "rkx_KEYID0000001_" + "s".repeat(32) }), { status: 201 });
    return new Response("{}", { status: 200 });
  };
  const plan = buildPlan(
    { name: "Acme", provider: "openai_compatible", "base-url": "https://api.groq.com/openai/v1", "monthly-cap-usd": "50", agent: "bot", "agent-cap-usd": "5" },
    ENV,
  );
  const result = await applyPlan(plan, ENV, fakeFetch);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${new URL(c.url).pathname}`),
    [
      "POST /admin/v1/workspaces",
      "POST /admin/v1/workspaces/ws_abc/keys",
      "PUT /admin/v1/workspaces/ws_abc/providers/openai_compatible",
      "PUT /admin/v1/workspaces/ws_abc/caps",
      "PUT /admin/v1/workspaces/ws_abc/caps",
      "POST /admin/v1/workspaces/ws_abc/owner-tokens",
    ],
  );
  assert.ok(calls.every((c) => c.auth === "Bearer admin-token-123" && c.redirect === "manual"));
  assert.deepEqual(calls[1].body, { name: "beta", agentId: "bot" });
  assert.deepEqual(calls[2].body, { apiKey: "sk-partner-SECRET", baseUrl: "https://api.groq.com/openai/v1" });
  assert.deepEqual(calls[4].body, { scope: "agent", scopeId: "bot", limitUsd: 5 });

  const text = summary(plan, result);
  assert.ok(text.includes(result.rawKey));
  assert.ok(text.includes(result.ownerToken) && result.ownerToken.startsWith("rkxo_"));
  assert.ok(text.includes("x-rakshex-provider: openai_compatible"));
  assert.ok(text.includes("x-rakshex-agent-id: bot"));
  assert.ok(!text.includes("sk-partner-SECRET"));
  assert.ok(!text.includes("admin-token-123"));
});

test("reports admin errors without echoing secrets", async () => {
  const plan = buildPlan({ name: "Acme", "monthly-cap-usd": "50" }, ENV);
  const failing = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  await assert.rejects(applyPlan(plan, ENV, failing), (err) => {
    assert.match(err.message, /unauthorized/);
    assert.ok(!err.message.includes("sk-partner-SECRET") && !err.message.includes("admin-token-123"));
    return true;
  });
});
