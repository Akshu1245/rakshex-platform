/**
 * End to end inside workerd with the REAL pieces: admin API, WorkspaceBudget
 * Durable Object, pricing catalog, D1 and the router. Only the AI provider is
 * faked (no network). This is the test that proves the modules fit together.
 */
import { env } from "cloudflare:test";
import { exports as workerExports } from "cloudflare:workers";
// The default export of the main Worker (src/index.ts), typed loosely for tests.
const exports = workerExports as unknown as { default: { fetch(req: Request): Promise<Response> } };
import { describe, expect, it } from "vitest";
import { handleChatCompletions } from "../src/proxy/openai";
import { actualCostUsd } from "../src/pricing";
import { budgetFor } from "../src/env";
import { fakeCtx, fakeFetch, PROVIDER_KEY } from "./proxy-helpers";

const BASE = "https://gateway.test";
const auth = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };

async function admin(method: string, path: string, body?: unknown) {
  const res = await exports.default.fetch(
    new Request(`${BASE}${path}`, {
      method,
      headers: auth,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
}

function chat(key: string, body: unknown) {
  return new Request(`${BASE}/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const okUpstream = () =>
  fakeFetch(
    () =>
      new Response(
        JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion",
          model: "gpt-4o-mini",
          choices: [
            { index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );

async function setupPartner(capUsd: number) {
  const ws = await admin("POST", "/admin/v1/workspaces", { name: "E2E Partner" });
  expect(ws.status).toBe(201);
  const workspaceId: string = ws.json.id;

  const key = await admin("POST", `/admin/v1/workspaces/${workspaceId}/keys`, { name: "beta" });
  expect(key.status).toBe(201);

  const prov = await admin("PUT", `/admin/v1/workspaces/${workspaceId}/providers/openai`, {
    apiKey: PROVIDER_KEY,
  });
  expect(prov.status).toBeLessThan(300);
  expect(prov.text).not.toContain(PROVIDER_KEY);

  const cap = await admin("PUT", `/admin/v1/workspaces/${workspaceId}/caps`, {
    scope: "workspace",
    scopeId: null,
    limitUsd: capUsd,
  });
  expect(cap.status).toBeLessThan(300);

  return { workspaceId, rawKey: key.json.rawKey as string, keyId: key.json.keyId as string };
}

describe("end to end: admin -> gateway -> real budget + pricing", () => {
  it("allows a call under the cap, charges the real price, and audits it", async () => {
    const p = await setupPartner(0.001);
    const up = okUpstream();
    const { ctx, flush } = fakeCtx();

    const res = await handleChatCompletions(
      chat(p.rawKey, {
        model: "gpt-4o-mini",
        max_tokens: 16,
        messages: [{ role: "user", content: "hello" }],
      }),
      env,
      ctx,
      { fetch: up.fn },
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as object).toMatchObject({
      choices: [{ message: { content: "hi" } }],
    });
    await flush();

    // Provider got the partner's real key, not the gateway key.
    expect(up.calls).toHaveLength(1);
    expect(up.calls[0]!.headers.get("authorization")).toBe(`Bearer ${PROVIDER_KEY}`);

    const expected = actualCostUsd({
      model: "gpt-4o-mini",
      provider: "openai",
      inputTokens: 10,
      outputTokens: 5,
    }).costUsd;
    const caps = await budgetFor(env, p.workspaceId).listCaps();
    expect(caps).toHaveLength(1);
    expect(caps[0]!.spentUsd).toBeCloseTo(expected, 12);

    const rows = await env.DB.prepare(
      "SELECT decision, actual_usd, model FROM audit WHERE workspace_id = ?",
    )
      .bind(p.workspaceId)
      .all<{ decision: string; actual_usd: number; model: string }>();
    expect(rows.results).toEqual([
      { decision: "allowed", actual_usd: expect.closeTo(expected, 12), model: "gpt-4o-mini" },
    ]);
  });

  it("refuses a call whose worst case would pass the cap, before calling the provider", async () => {
    const p = await setupPartner(0.001);
    const up = okUpstream();
    const { ctx, flush } = fakeCtx();

    // 1,000,000 output tokens of gpt-4o-mini is far above a $0.001 cap.
    const res = await handleChatCompletions(
      chat(p.rawKey, {
        model: "gpt-4o-mini",
        max_tokens: 1_000_000,
        messages: [{ role: "user", content: "x" }],
      }),
      env,
      ctx,
      { fetch: up.fn },
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: { code: string; type: string } };
    expect(body.error.code).toBe("rakshex_budget_blocked");
    expect(body.error.type).toBe("policy_error");
    await flush();

    expect(up.calls).toHaveLength(0);
    const caps = await budgetFor(env, p.workspaceId).listCaps();
    expect(caps[0]!.spentUsd).toBe(0);
    const blocked = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit WHERE workspace_id = ? AND decision = 'blocked'",
    )
      .bind(p.workspaceId)
      .first<{ n: number }>();
    expect(blocked!.n).toBe(1);
  });

  it("an unknown model is priced at the catalog ceiling and blocked by a small cap", async () => {
    const p = await setupPartner(0.01);
    const up = okUpstream();
    const { ctx } = fakeCtx();
    const res = await handleChatCompletions(
      chat(p.rawKey, {
        model: "brand-new-model-x",
        max_tokens: 4096,
        messages: [{ role: "user", content: "x" }],
      }),
      env,
      ctx,
      { fetch: up.fn },
    );
    // 4096 output tokens at the ceiling output price is well above $0.01.
    expect(res.status).toBe(403);
    expect(up.calls).toHaveLength(0);
  });

  it("a revoked key is rejected through the real router, with no provider call", async () => {
    const p = await setupPartner(1);
    const revoke = await admin("POST", `/admin/v1/keys/${p.keyId}/revoke`);
    expect(revoke.status).toBe(200);

    const res = await exports.default.fetch(
      chat(p.rawKey, {
        model: "gpt-4o-mini",
        max_tokens: 16,
        messages: [{ role: "user", content: "x" }],
      }),
    );
    expect(res.status).toBe(401);
  });

  it("spend accumulates across calls until the cap refuses the next one", async () => {
    // Each call reserves the worst case for 16 output tokens of gpt-4o-mini and
    // settles 15 tokens of real usage. Find a cap that fits exactly two calls.
    const p = await setupPartner(1);
    const up = okUpstream();
    const one = actualCostUsd({
      model: "gpt-4o-mini",
      provider: "openai",
      inputTokens: 10,
      outputTokens: 5,
    }).costUsd;
    await budgetFor(env, p.workspaceId).setCap({
      scope: "workspace",
      scopeId: null,
      limitUsd: one * 2 + 1e-5,
    });

    const results: number[] = [];
    for (let i = 0; i < 6; i++) {
      const { ctx, flush } = fakeCtx();
      const res = await handleChatCompletions(
        chat(p.rawKey, {
          model: "gpt-4o-mini",
          max_tokens: 16,
          messages: [{ role: "user", content: "hello" }],
        }),
        env,
        ctx,
        { fetch: up.fn },
      );
      results.push(res.status);
      await res.text();
      await flush();
    }
    // Some calls pass, then the cap refuses every later call; spend never passes the cap.
    expect(results[0]).toBe(200);
    const firstBlock = results.indexOf(403);
    expect(firstBlock).toBeGreaterThan(0);
    expect(results.slice(firstBlock).every((s) => s === 403)).toBe(true);
    const caps = await budgetFor(env, p.workspaceId).listCaps();
    expect(caps[0]!.spentUsd).toBeLessThanOrEqual(caps[0]!.limitUsd + 1e-12);
    expect(up.calls.length).toBe(firstBlock);
  });
});
