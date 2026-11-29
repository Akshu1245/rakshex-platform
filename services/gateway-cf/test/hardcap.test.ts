import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import { handleChatCompletions } from "../src/proxy/openai";
import { DEFAULT_OUTPUT_ALLOWANCE } from "../src/pricing";
import { hmacSha256Hex } from "../src/crypto";
import {
  fakeBudget,
  fakeCtx,
  fakeFetch,
  fakePricing,
  jsonResponse,
  post,
  seed,
  testEnv,
} from "./proxy-helpers";

const ok = {
  id: "c1",
  choices: [{ message: { role: "assistant", content: "yo" } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
};
const noLimit = { model: "gpt-4o", messages: [{ role: "user", content: "hi" }] };

function setup(budgetOpts?: Parameters<typeof fakeBudget>[0]) {
  const budget = fakeBudget(budgetOpts);
  const pricing = fakePricing();
  const f = fakeFetch(() => jsonResponse(ok));
  const c = fakeCtx();
  return {
    budget,
    pricing,
    f,
    c,
    deps: { budget: () => budget, pricing, fetch: f.fn, now: () => Date.now() },
  };
}

async function call(
  body: unknown,
  headers: Record<string, string> = {},
  budgetOpts?: Parameters<typeof fakeBudget>[0],
  seedOpts?: Parameters<typeof seed>[0],
) {
  const s = await seed(seedOpts ?? { providers: [{ provider: "openai" }] });
  const t = setup(budgetOpts);
  const req = post("/v1/chat/completions", s.rawKey, body);
  for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
  const res = await handleChatCompletions(req, testEnv(), t.c.ctx, t.deps);
  await t.c.flush();
  return { res, t, s };
}

describe("hard ceiling per call", () => {
  it("sends the priced allowance as max_completion_tokens to OpenAI when the client sets no limit", async () => {
    const { res, t } = await call(noLimit);
    expect(res.status).toBe(200);
    const sent = JSON.parse(t.f.calls[0]!.body);
    expect(sent.max_completion_tokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
    expect(sent.max_tokens).toBeUndefined();
    expect(t.pricing.worstCalls[0]!.maxOutputTokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
  });

  it("sends max_tokens to an openai_compatible host", async () => {
    const { t } = await call(noLimit, { "x-rakshex-provider": "openai_compatible" }, undefined, {
      providers: [{ provider: "openai_compatible", baseUrl: "https://api.groq.com/openai/v1" }],
    });
    const sent = JSON.parse(t.f.calls[0]!.body);
    expect(sent.max_tokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
    expect(sent.max_completion_tokens).toBeUndefined();
  });

  it("leaves a client limit untouched", async () => {
    const { t } = await call({ ...noLimit, max_completion_tokens: 77 });
    const sent = JSON.parse(t.f.calls[0]!.body);
    expect(sent.max_completion_tokens).toBe(77);
    expect(sent.max_tokens).toBeUndefined();
    expect(t.pricing.worstCalls[0]!.maxOutputTokens).toBe(77);
  });
});

describe("OpenAI n choices", () => {
  it("reserves the output allowance once per choice", async () => {
    const { t } = await call({ ...noLimit, max_tokens: 100, n: 3 });
    expect(t.pricing.worstCalls[0]!.maxOutputTokens).toBe(300);
  });

  it("without a limit, reserves n times the default allowance", async () => {
    const { t } = await call({ ...noLimit, n: 2 });
    expect(t.pricing.worstCalls[0]!.maxOutputTokens).toBe(2 * DEFAULT_OUTPUT_ALLOWANCE);
  });

  it("rejects a bad n without reserving or calling upstream", async () => {
    for (const n of [0, 1.5, 129, "2"]) {
      const { res, t } = await call({ ...noLimit, n });
      expect(res.status).toBe(400);
      expect(t.budget.reserves).toHaveLength(0);
      expect(t.f.calls).toHaveLength(0);
    }
  });
});

describe("100% alert on block", () => {
  it("delivers the blocked alert from a refusal to the workspace webhook", async () => {
    const hooks: { body: string; sig: string | null }[] = [];
    const s = await seed({
      providers: [{ provider: "openai" }],
      webhook: { url: "https://hooks.example.com/x", secret: "hook-secret-0123456789" },
    });
    const alert = {
      capId: "cap1",
      scope: "workspace" as const,
      scopeId: null,
      thresholdPct: 100,
      spentUsd: 9.99,
      limitUsd: 10,
      period: "2026-11",
      trigger: "blocked" as const,
    };
    const budget = fakeBudget({ refuse: "Budget Lock: over", blockAlerts: [alert] });
    const c = fakeCtx();
    const f = fakeFetch((call) => {
      hooks.push({ body: call.body, sig: call.headers.get("x-rakshex-signature") });
      return new Response("ok");
    });
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, noLimit),
      testEnv(),
      c.ctx,
      { budget: () => budget, pricing: fakePricing(), fetch: f.fn, now: () => Date.now() },
    );
    await c.flush();
    expect(res.status).toBe(403);
    expect(hooks).toHaveLength(1);
    const ev = JSON.parse(hooks[0]!.body);
    expect(ev.type).toBe("budget.threshold");
    expect(ev.data).toMatchObject({ thresholdPct: 100, trigger: "blocked" });
    expect(hooks[0]!.sig).toBe(
      `sha256=${await hmacSha256Hex("hook-secret-0123456789", hooks[0]!.body)}`,
    );
    void env;
  });
});
