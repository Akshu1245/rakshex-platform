import { describe, expect, it } from "vitest";
import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { handleResponses } from "../src/proxy/responses";
import { handleEmbeddings } from "../src/proxy/embeddings";
import { DEFAULT_OUTPUT_ALLOWANCE, priceForModel } from "../src/pricing";
import { STORED_CONTEXT_ALLOWANCE } from "../src/proxy/common";
import worker from "../src/index";
import {
  fakeBudget,
  fakeCtx,
  fakeFetch,
  fakePricing,
  jsonResponse,
  post,
  seed,
  sse,
  sseResponse,
  testEnv,
} from "./proxy-helpers";

const respOk = {
  id: "resp_1",
  object: "response",
  output: [{ type: "message", content: [{ type: "output_text", text: "hi" }] }],
  usage: {
    input_tokens: 1000,
    output_tokens: 300,
    input_tokens_details: { cached_tokens: 200 },
    output_tokens_details: { reasoning_tokens: 100 },
  },
};
const embOk = {
  object: "list",
  data: [{ embedding: [0.1] }],
  usage: { prompt_tokens: 42, total_tokens: 42 },
};

async function run(
  handler: typeof handleResponses,
  path: string,
  body: unknown,
  upstream: (c: { url: string; body: string }) => Response,
  seedOpts: Parameters<typeof seed>[0] = { providers: [{ provider: "openai" }] },
  headers: Record<string, string> = {},
) {
  const s = await seed(seedOpts);
  const budget = fakeBudget();
  const pricing = fakePricing();
  const f = fakeFetch(upstream);
  const c = fakeCtx();
  const req = post(path, s.rawKey, body);
  for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
  const res = await handler(req, testEnv(), c.ctx, {
    budget: () => budget,
    pricing,
    fetch: f.fn,
    now: () => Date.now(),
  });
  const text = await res.text();
  await c.flush();
  return { res, text, budget, pricing, f };
}

describe("/v1/responses", () => {
  it("forwards to /responses, sets max_output_tokens when absent, settles real usage", async () => {
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "gpt-4o-mini", input: "hello" },
      () => jsonResponse(respOk),
    );
    expect(r.res.status).toBe(200);
    expect(r.f.calls[0]!.url).toBe("https://up.test/v1/responses");
    const sent = JSON.parse(r.f.calls[0]!.body);
    expect(sent.max_output_tokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
    expect(sent.max_completion_tokens).toBeUndefined();
    expect(r.pricing.worstCalls[0]!.maxOutputTokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
    expect(r.pricing.calls[0]).toMatchObject({
      inputTokens: 1000,
      outputTokens: 300,
      cachedInputTokens: 200,
    });
    expect(r.budget.settles[0]!.actualUsd).toBeGreaterThan(0);
  });

  it("keeps the max_output_tokens the client sends", async () => {
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "gpt-4o-mini", input: "x", max_output_tokens: 77 },
      () => jsonResponse(respOk),
    );
    expect(JSON.parse(r.f.calls[0]!.body).max_output_tokens).toBe(77);
    expect(r.pricing.worstCalls[0]!.maxOutputTokens).toBe(77);
  });

  it("reserves extra input for a stored conversation", async () => {
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "gpt-4o-mini", input: "next", previous_response_id: "resp_0" },
      () => jsonResponse(respOk),
    );
    expect(r.pricing.worstCalls[0]!.extraInputTokens).toBe(STORED_CONTEXT_ALLOWANCE);
  });

  it("refuses background mode, hosted tools and empty input before reserving", async () => {
    for (const body of [
      { model: "gpt-4o-mini", input: "x", background: true },
      { model: "gpt-4o-mini", input: "x", tools: [{ type: "web_search_preview" }] },
      {
        model: "gpt-4o-mini",
        input: "x",
        tools: [{ type: "file_search", vector_store_ids: ["v"] }],
      },
      { model: "gpt-4o-mini", input: "" },
    ]) {
      const r = await run(handleResponses, "/v1/responses", body, () => jsonResponse(respOk));
      expect(r.res.status).toBe(400);
      expect(r.budget.reserves).toHaveLength(0);
      expect(r.f.calls).toHaveLength(0);
    }
    const ok = await run(
      handleResponses,
      "/v1/responses",
      {
        model: "gpt-4o-mini",
        input: "x",
        tools: [{ type: "function", name: "f", parameters: {} }],
      },
      () => jsonResponse(respOk),
    );
    expect(ok.res.status).toBe(200);
  });

  it("streams through unchanged and settles from response.completed", async () => {
    const stream = sse(
      { type: "response.created", response: { id: "resp_1" } },
      { type: "response.output_text.delta", delta: "hi" },
      {
        type: "response.completed",
        response: {
          id: "resp_1",
          usage: { input_tokens: 50, output_tokens: 7, input_tokens_details: { cached_tokens: 0 } },
        },
      },
    );
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "gpt-4o-mini", input: "x", stream: true },
      () => sseResponse(stream),
    );
    expect(r.text).toBe(stream);
    expect(r.pricing.calls[0]).toMatchObject({ inputTokens: 50, outputTokens: 7 });
  });

  it("an unfinished stream settles at the reserved amount", async () => {
    const stream = sse(
      { type: "response.created", response: { id: "r" } },
      { type: "response.output_text.delta", delta: "h" },
    );
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "gpt-4o-mini", input: "x", stream: true },
      () => sseResponse(stream),
    );
    expect(r.pricing.calls).toHaveLength(0);
    expect(r.budget.settles[0]!.actualUsd).toBeGreaterThan(0);
  });

  it("uses the openai_compatible base URL", async () => {
    const r = await run(
      handleResponses,
      "/v1/responses",
      { model: "openai/gpt-oss-20b", input: "x" },
      () => jsonResponse(respOk),
      { providers: [{ provider: "openai_compatible", baseUrl: "https://api.groq.com/openai/v1" }] },
      { "x-rakshex-provider": "openai_compatible" },
    );
    expect(r.f.calls[0]!.url).toBe("https://api.groq.com/openai/v1/responses");
  });
});

describe("/v1/embeddings", () => {
  it("forwards to /embeddings, reserves no output, settles prompt tokens", async () => {
    const r = await run(
      handleEmbeddings,
      "/v1/embeddings",
      { model: "text-embedding-3-small", input: ["a", "b"] },
      () => jsonResponse(embOk),
    );
    expect(r.res.status).toBe(200);
    expect(r.f.calls[0]!.url).toBe("https://up.test/v1/embeddings");
    const sent = JSON.parse(r.f.calls[0]!.body);
    expect(sent.max_tokens).toBeUndefined();
    expect(sent.max_completion_tokens).toBeUndefined();
    expect(r.pricing.worstCalls[0]!.maxOutputTokens).toBe(0);
    expect(r.pricing.calls[0]).toMatchObject({ inputTokens: 42, outputTokens: 0 });
  });

  it("refuses stream and bad input before reserving", async () => {
    for (const body of [
      { model: "text-embedding-3-small", input: "a", stream: true },
      { model: "text-embedding-3-small", input: [] },
      { model: "text-embedding-3-small" },
    ]) {
      const r = await run(handleEmbeddings, "/v1/embeddings", body, () => jsonResponse(embOk));
      expect(r.res.status).toBe(400);
      expect(r.budget.reserves).toHaveLength(0);
    }
  });

  it("prices OpenAI embedding models at list price, not the unknown ceiling", () => {
    expect(priceForModel("text-embedding-3-small", "openai")).toMatchObject({
      inputPer1M: 0.02,
      outputPer1M: 0,
      source: "exact",
    });
    expect(priceForModel("text-embedding-3-large", null).inputPer1M).toBe(0.13);
  });
});

describe("routing", () => {
  it("routes POST /v1/responses and /v1/embeddings and refuses other methods", async () => {
    for (const p of ["/v1/responses", "/v1/embeddings"]) {
      const ctx = createExecutionContext();
      const get = await worker.fetch(new Request(`https://gw.test${p}`), env, ctx);
      expect(get.status).toBe(405);
      const noKey = await worker.fetch(
        new Request(`https://gw.test${p}`, { method: "POST", body: "{}" }),
        env,
        ctx,
      );
      expect(noKey.status).toBe(401);
      await waitOnExecutionContext(ctx);
    }
  });
});
