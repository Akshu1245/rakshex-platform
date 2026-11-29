import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { budgetFor } from "../src/env";
import { handleChatCompletions } from "../src/proxy/openai";
import { RATE_LIMIT_PER_MINUTE } from "../src/proxy/common";
import { chatBody, fakeCtx, fakeFetch, fakePricing, post, seed, testEnv } from "./proxy-helpers";

const t0 = Date.parse("2027-01-01T00:00:10.000Z");

describe("per-key rate limit (in the workspace Durable Object)", () => {
  it("admits exactly N calls per key per minute, then refuses; other keys unaffected; resets next minute", async () => {
    const b = budgetFor(env, `ws_rl_${Date.now()}`);
    const r = (keyId: string, now: number) =>
      b.reserve({
        requestId: crypto.randomUUID(),
        keyId,
        agentId: null,
        amountUsd: 0,
        ratePerMinute: 3,
        now,
      });
    const a = [];
    for (let i = 0; i < 5; i++) a.push(await r("k1", t0 + i * 1000));
    expect(a.map((x) => x.allowed)).toEqual([true, true, true, false, false]);
    const limited = a[3]!;
    expect("rateLimited" in limited && limited.rateLimited).toBe(true);
    if ("retryAfterSec" in limited) expect(limited.retryAfterSec).toBeGreaterThan(0);
    expect((await r("k2", t0 + 5000)).allowed).toBe(true);
    expect((await r("k1", t0 + 60_000)).allowed).toBe(true);
  });

  it("concurrent calls cannot slip past the limit", async () => {
    const b = budgetFor(env, `ws_rl_c_${Date.now()}`);
    const res = await Promise.all(
      Array.from({ length: 30 }, () =>
        b.reserve({
          requestId: crypto.randomUUID(),
          keyId: "k",
          agentId: null,
          amountUsd: 0,
          ratePerMinute: 10,
          now: t0,
        }),
      ),
    );
    expect(res.filter((x) => x.allowed)).toHaveLength(10);
  });

  it("the proxy answers 429 with retry-after and calls no provider", async () => {
    const s = await seed({ providers: [{ provider: "openai" }] });
    const f = fakeFetch(
      () =>
        new Response(JSON.stringify({ usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
          status: 200,
        }),
    );
    const c = fakeCtx();
    const deps = {
      budget: (id: string) => budgetFor(env, id),
      pricing: fakePricing(),
      fetch: f.fn,
      now: () => Date.now(),
    };
    const statuses: number[] = [];
    let last: Response | null = null;
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE + 2; i++) {
      last = await handleChatCompletions(
        post("/v1/chat/completions", s.rawKey, chatBody),
        testEnv(),
        c.ctx,
        deps,
      );
      statuses.push(last.status);
      if (last.status === 429) break;
      await last.text();
    }
    await c.flush();
    expect(statuses.filter((x) => x === 200).length).toBeLessThanOrEqual(RATE_LIMIT_PER_MINUTE);
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await last!.json()) as any).error.code).toBe("rakshex_rate_limited");
    expect(f.calls.length).toBe(statuses.filter((x) => x === 200).length);
    // 61 sequential proxy calls: can pass 5 s when the whole suite runs at once.
  }, 30_000);
});
