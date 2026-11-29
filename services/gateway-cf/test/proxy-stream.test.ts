import { describe, expect, it } from "vitest";
import { handleChatCompletions } from "../src/proxy/openai";
import { handleMessages } from "../src/proxy/anthropic";
import { sendThresholdAlerts } from "../src/webhook";
import { hmacSha256Hex } from "../src/crypto";
import type { ThresholdAlert } from "../src/types";
import {
  RESERVED_USD,
  auditRows,
  chatBody,
  fakeBudget,
  fakeCtx,
  fakeFetch,
  fakePricing,
  jsonResponse,
  msgBody,
  post,
  seed,
  sse,
  sseResponse,
  testEnv,
} from "./proxy-helpers";

function setup(
  upstream: Parameters<typeof fakeFetch>[0],
  budgetOpts?: Parameters<typeof fakeBudget>[0],
) {
  const budget = fakeBudget(budgetOpts);
  const pricing = fakePricing();
  const f = fakeFetch(upstream);
  const c = fakeCtx();
  return {
    budget,
    pricing,
    f,
    c,
    deps: { budget: () => budget, pricing, fetch: f.fn, now: () => Date.now() },
  };
}

const alert: ThresholdAlert = {
  capId: "cap1",
  scope: "workspace",
  scopeId: null,
  thresholdPct: 80,
  spentUsd: 8,
  limitUsd: 10,
  period: "2026-11",
};

describe("OpenAI streaming", () => {
  const stream = sse(
    { id: "1", choices: [{ delta: { content: "he" } }], usage: null },
    { id: "1", choices: [{ delta: { content: "llo" } }], usage: null },
    {
      id: "1",
      choices: [],
      usage: {
        prompt_tokens: 40,
        completion_tokens: 60,
        prompt_tokens_details: { cached_tokens: 10 },
      },
    },
    "[DONE]",
  );

  it("injects include_usage, passes bytes through unchanged, settles actual usage after the stream", async () => {
    const s = await seed();
    const t = setup(() => sseResponse(stream));
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, {
        ...chatBody,
        stream: true,
        stream_options: { foo: 1 },
      }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(JSON.parse(t.f.calls[0]!.body).stream_options).toEqual({ foo: 1, include_usage: true });
    expect(await res.text()).toBe(stream);
    await t.c.flush();
    expect(t.budget.settles).toEqual([{ reservationId: "res1", actualUsd: (40 + 60 + 10) / 1e6 }]);
    expect(t.pricing.calls[0]).toMatchObject({
      inputTokens: 40,
      outputTokens: 60,
      cachedInputTokens: 10,
    });
    expect((await auditRows(s.workspaceId))[0]).toMatchObject({
      decision: "allowed",
      input_tokens: 40,
      output_tokens: 60,
    });
  });

  it("does not add stream_options to non-streaming requests", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse({ usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(JSON.parse(t.f.calls[0]!.body).stream_options).toBeUndefined();
  });

  it("settles the reserved amount when usage never arrives", async () => {
    const s = await seed();
    const t = setup(() =>
      sseResponse(sse({ id: "1", choices: [{ delta: { content: "x" } }], usage: null }, "[DONE]")),
    );
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, { ...chatBody, stream: true }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    await res.text();
    await t.c.flush();
    expect(t.budget.settles[0]?.actualUsd).toBe(RESERVED_USD);
  });

  it("settles the reserved amount when the client disconnects", async () => {
    const s = await seed();
    const t = setup(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(
                new TextEncoder().encode(
                  sse({ choices: [{ delta: { content: "a" } }], usage: null }),
                ),
              );
              // never closes: the client walks away first
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, { ...chatBody, stream: true }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    await t.c.flush();
    expect(t.budget.settles).toHaveLength(1);
    expect(t.budget.settles[0]?.actualUsd).toBe(RESERVED_USD);
  });
});

describe("Anthropic streaming", () => {
  const stream = sse(
    {
      type: "message_start",
      message: {
        id: "m",
        usage: {
          input_tokens: 100,
          output_tokens: 1,
          cache_read_input_tokens: 30,
          cache_creation_input_tokens: 20,
        },
      },
    },
    { type: "content_block_delta", delta: { type: "text_delta", text: "hi" } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 75 } },
    { type: "message_stop" },
  );

  it("combines message_start input/cache usage with message_delta output usage", async () => {
    const s = await seed();
    const t = setup(() => sseResponse(stream, 23));
    const res = await handleMessages(
      post("/v1/messages", s.rawKey, { ...msgBody, stream: true }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(await res.text()).toBe(stream);
    await t.c.flush();
    expect(t.pricing.calls[0]).toMatchObject({
      provider: "anthropic",
      inputTokens: 130,
      outputTokens: 75,
      cachedInputTokens: 30,
      cacheWriteTokens: 20,
    });
    expect(t.budget.settles[0]?.actualUsd).toBe((130 + 75 + 30 + 20) / 1e6);
    // Anthropic requests are not given OpenAI stream_options.
    expect(JSON.parse(t.f.calls[0]!.body).stream_options).toBeUndefined();
  });

  it("a stream that ends before message_delta settles the reserved amount", async () => {
    const s = await seed();
    const t = setup(() =>
      sseResponse(
        sse({ type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 1 } } }),
      ),
    );
    const res = await handleMessages(
      post("/v1/messages", s.rawKey, { ...msgBody, stream: true }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    await res.text();
    await t.c.flush();
    expect(t.budget.settles[0]?.actualUsd).toBe(RESERVED_USD);
  });
});

describe("threshold webhooks", () => {
  const SECRET = "whsec_test_123";

  it("signs the exact body with HMAC-SHA256 and delivers one event per alert", async () => {
    const s = await seed({ webhook: { url: "https://hooks.example.com/rx", secret: SECRET } });
    const f = fakeFetch(() => new Response("ok"));
    const n = await sendThresholdAlerts(
      testEnv(),
      s.workspaceId,
      [alert, { ...alert, thresholdPct: 100 }],
      f.fn,
    );
    expect(n).toBe(2);
    for (const call of f.calls) {
      expect(call.url).toBe("https://hooks.example.com/rx");
      expect(call.init.redirect).toBe("manual");
      expect(call.init.signal).toBeDefined();
      expect(call.headers.get("x-rakshex-signature")).toBe(
        `sha256=${await hmacSha256Hex(SECRET, call.body)}`,
      );
      const body = JSON.parse(call.body);
      expect(body).toMatchObject({ type: "budget.threshold", workspaceId: s.workspaceId });
      expect(body.data.thresholdPct).toBeGreaterThan(0);
    }
  });

  it("never calls a non-https, private or unconfigured webhook", async () => {
    for (const url of [
      "http://hooks.example.com/rx",
      "https://127.0.0.1/x",
      "https://localhost/x",
    ]) {
      const s = await seed({ webhook: { url, secret: SECRET } });
      const f = fakeFetch(() => new Response("ok"));
      expect(await sendThresholdAlerts(testEnv(), s.workspaceId, [alert], f.fn)).toBe(0);
      expect(f.calls).toHaveLength(0);
    }
    const none = await seed();
    const f = fakeFetch(() => new Response("ok"));
    expect(await sendThresholdAlerts(testEnv(), none.workspaceId, [alert], f.fn)).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it("a failing webhook does not throw, and a settle with alerts delivers them after the response", async () => {
    const s = await seed({ webhook: { url: "https://hooks.example.com/rx", secret: SECRET } });
    const hookCalls: string[] = [];
    const t = setup(
      (call) => {
        if (call.url.startsWith("https://hooks.example.com")) {
          hookCalls.push(call.url);
          throw new Error("hook down");
        }
        return jsonResponse({ usage: { prompt_tokens: 1, completion_tokens: 1 } });
      },
      { alerts: [alert] },
    );
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    await t.c.flush();
    expect(hookCalls).toHaveLength(1);
    expect(await auditRows(s.workspaceId)).toHaveLength(1);
  });
});
