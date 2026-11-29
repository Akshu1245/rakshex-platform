import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CACHE_WRITE_MULTIPLIER,
  DEFAULT_OUTPUT_ALLOWANCE,
  actualCostUsd,
  priceForModel,
  worstCaseCostUsd,
} from "../src/pricing";
import type { Provider } from "../src/types";

const RUNS = { numRuns: 200 };
const providerArb = fc.constantFrom<Provider | null>(
  "openai",
  "anthropic",
  "openai_compatible",
  null,
);
const modelArb = fc.oneof(
  fc.constantFrom(
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-5",
    "o3",
    "claude-sonnet-4",
    "claude-opus-4-1",
    "gemini-2.0-flash",
  ),
  fc.constantFrom("gpt-4o", "claude-sonnet-4").map((m) => `${m}-2027-01-01`),
  fc.string({ maxLength: 24 }),
);
const tokens = fc.integer({ min: 0, max: 5_000_000 });
const payloadArb = fc.oneof(fc.string({ maxLength: 2000 }), fc.jsonValue());
const frac = fc.double({ min: 0, max: 1, noNaN: true });

describe("pricing properties", () => {
  it("prices are finite and non-negative", () => {
    fc.assert(
      fc.property(modelArb, providerArb, (model, provider) => {
        const p = priceForModel(model, provider);
        for (const n of [p.inputPer1M, p.outputPer1M, p.cachedInputPer1M]) {
          expect(Number.isFinite(n)).toBe(true);
          expect(n).toBeGreaterThanOrEqual(0);
        }
      }),
      RUNS,
    );
  });

  it("an unknown model is never cheaper than a known one", () => {
    fc.assert(
      fc.property(
        modelArb,
        providerArb,
        // Symbols only: random letters/digits can spell a real model name (seed
        // -66486309 produced "Hy3", a real catalog entry), which is then
        // correctly priced as that model, not as an unknown one.
        fc.stringMatching(/^[!#%&*~^+=]{1,10}$/),
        (model, provider, junk) => {
          const unknown = priceForModel(`zz!${junk}!zz`, provider);
          const known = priceForModel(model, provider);
          expect(unknown.source).toBe("unknown_ceiling");
          expect(unknown.inputPer1M).toBeGreaterThanOrEqual(15);
          expect(unknown.outputPer1M).toBeGreaterThanOrEqual(75);
          expect(unknown.inputPer1M).toBeGreaterThanOrEqual(known.inputPer1M);
          expect(unknown.outputPer1M).toBeGreaterThanOrEqual(known.outputPer1M);
          expect(unknown.cachedInputPer1M).toBeGreaterThanOrEqual(known.cachedInputPer1M);
        },
      ),
      RUNS,
    );
  });

  it("worst case is finite, non-negative and uses the default output allowance", () => {
    fc.assert(
      fc.property(modelArb, providerArb, payloadArb, (model, provider, payload) => {
        const w = worstCaseCostUsd({ model, provider, promptPayload: payload });
        expect(w.outputTokens).toBe(DEFAULT_OUTPUT_ALLOWANCE);
        expect(Number.isFinite(w.costUsd)).toBe(true);
        expect(w.costUsd).toBeGreaterThanOrEqual(0);
      }),
      RUNS,
    );
  });

  it("worst case covers the actual cost when usage stays within the reservation", () => {
    fc.assert(
      fc.property(
        modelArb,
        providerArb,
        payloadArb,
        fc.integer({ min: 1, max: 100_000 }),
        frac,
        frac,
        frac,
        (model, provider, payload, maxOut, inFrac, outFrac, cacheFrac) => {
          const w = worstCaseCostUsd({
            model,
            provider,
            promptPayload: payload,
            maxOutputTokens: maxOut,
          });
          const promptTokens = Math.floor(w.inputTokens * inFrac);
          const outputTokens = Math.floor(maxOut * outFrac);
          // Anthropic: any share of the prompt may be billed as a cache write.
          // Cache-write tokens are PART of the prompt and are reported outside
          // input_tokens (src/proxy/usage.ts), so split the prompt, never add
          // writes on top of a full prompt (that double counts: seed 35529284).
          const cacheWriteTokens =
            provider === "anthropic" ? Math.floor(promptTokens * cacheFrac) : 0;
          const inputTokens = promptTokens - cacheWriteTokens;
          const a = actualCostUsd({ model, provider, inputTokens, outputTokens, cacheWriteTokens });
          expect(a.costUsd).toBeLessThanOrEqual(w.costUsd * (1 + 1e-12) + 1e-18);
        },
      ),
      RUNS,
    );
  });

  it("an Anthropic prompt fully billed as cache write is covered by the reservation", () => {
    const payload = { messages: [{ role: "user", content: "x".repeat(3000) }] };
    const w = worstCaseCostUsd({
      model: "claude-sonnet-4",
      provider: "anthropic",
      promptPayload: payload,
      maxOutputTokens: 100,
    });
    const a = actualCostUsd({
      model: "claude-sonnet-4",
      provider: "anthropic",
      inputTokens: 0,
      cacheWriteTokens: w.inputTokens,
      outputTokens: 100,
    });
    expect(a.costUsd).toBeCloseTo(w.costUsd, 12);
    expect(CACHE_WRITE_MULTIPLIER).toBe(1.25);
  });

  it("actual cost is monotonic in output and cache-write tokens", () => {
    fc.assert(
      fc.property(
        modelArb,
        providerArb,
        tokens,
        tokens,
        tokens,
        tokens,
        tokens,
        (model, provider, i, o, w, dw, dout) => {
          const base = actualCostUsd({
            model,
            provider,
            inputTokens: i,
            outputTokens: o,
            cacheWriteTokens: w,
          }).costUsd;
          const moreOut = actualCostUsd({
            model,
            provider,
            inputTokens: i,
            outputTokens: o + dout,
            cacheWriteTokens: w,
          }).costUsd;
          const moreWrite = actualCostUsd({
            model,
            provider,
            inputTokens: i,
            outputTokens: o,
            cacheWriteTokens: w + dw,
          }).costUsd;
          expect(Number.isFinite(base) && base >= 0).toBe(true);
          expect(moreOut).toBeGreaterThanOrEqual(base);
          expect(moreWrite).toBeGreaterThanOrEqual(base);
        },
      ),
      RUNS,
    );
  });

  it("worst case is monotonic in prompt size and output limit", () => {
    fc.assert(
      fc.property(
        modelArb,
        providerArb,
        fc.string({ maxLength: 500 }),
        fc.string({ maxLength: 500 }),
        fc.integer({ min: 0, max: 50_000 }),
        fc.integer({ min: 0, max: 50_000 }),
        (model, provider, a, b, m, dm) => {
          const small = worstCaseCostUsd({
            model,
            provider,
            promptPayload: a,
            maxOutputTokens: m,
          }).costUsd;
          const longer = worstCaseCostUsd({
            model,
            provider,
            promptPayload: a + b,
            maxOutputTokens: m,
          }).costUsd;
          const moreOut = worstCaseCostUsd({
            model,
            provider,
            promptPayload: a,
            maxOutputTokens: m + dm,
          }).costUsd;
          expect(longer).toBeGreaterThanOrEqual(small);
          expect(moreOut).toBeGreaterThanOrEqual(small);
        },
      ),
      RUNS,
    );
  });
});
