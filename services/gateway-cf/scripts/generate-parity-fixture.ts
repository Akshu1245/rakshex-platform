/**
 * Generates test/fixtures/pricing_parity.json from the REFERENCE gateway
 * pricing (apps/api/services/gateway/gatewayPricing.ts), pinned to the bundled
 * LiteLLM seed so results are deterministic.
 * Run from apps/api:
 *   pnpm --filter @rakshex/api exec tsx ../../services/gateway-cf/scripts/generate-parity-fixture.ts
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRICING_CATALOG } from "../../../packages/pricing-engine/src/catalog";
import { loadLiteLLMPricing, mergeCatalogs } from "../../../packages/pricing-engine/src/litellm";
import {
  actualCostUsd,
  priceForModel,
  setGatewayPricingCatalogForTests,
  worstCaseCostUsd,
} from "../../../apps/api/services/gateway/gatewayPricing";

const outPath = new URL("../test/fixtures/pricing_parity.json", import.meta.url);

// Force the seed: empty cache dir + a fetch that always fails.
const seed = await loadLiteLLMPricing({
  cacheDir: mkdtempSync(join(tmpdir(), "rkx-pricing-")),
  fetchImpl: (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch,
});
if (seed.source !== "seed") throw new Error(`expected seed source, got ${seed.source}`);
setGatewayPricingCatalogForTests(mergeCatalogs(PRICING_CATALOG, seed.versions));

// Deterministic RNG (mulberry32).
let state = 0x5eed1234;
function rnd(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;

const providers = [
  "openai",
  "anthropic",
  "openai_compatible",
  null,
  "azure",
  "Anthropic",
  "OpenAI",
  "bedrock",
  "google",
] as const;
const known = [
  "gpt-4o",
  "gpt-4o-mini",
  "gpt-5",
  "gpt-5-pro",
  "o3",
  "o1",
  "claude-sonnet-4",
  "claude-opus-4-1",
  "claude-sonnet-4-5",
  "claude-haiku-3.5",
  "gemini-2.0-flash",
  "gpt-4.1",
  "gpt-3.5-turbo",
];
const seedModels = seed.versions.map((v) => v.model);
const models: string[] = [...known];
for (const m of known) {
  models.push(
    `${m}-2024-08-06`,
    `${m}-2027-01-01`,
    `openai/${m}`,
    `anthropic/${m}`,
    m.toUpperCase(),
    ` ${m} `,
    `${m}-x`,
  );
}
for (let i = 0; i < 200; i++) models.push(pick(seedModels));
for (let i = 0; i < 60; i++) models.push(`${pick(seedModels)}-20991231`);
for (let i = 0; i < 40; i++) models.push(`vendor/${pick(seedModels)}`);
models.push(
  "",
  "/",
  "a",
  "ab",
  "zz-not-a-model",
  "totally-unknown-model-9000",
  "gpt",
  "claude",
  "*",
  "openrouter/*",
  "日本語モデル",
);

const maxTokens = [undefined, null, 0, 1, 256, 4096, 100_000, 1_000_000] as const;

// Payload specs: large ones are rebuilt by the test so the fixture stays small.
type Spec =
  | { kind: "json"; value: unknown }
  | { kind: "undefined" }
  | { kind: "repeat"; unit: string; count: number };
const specs: Spec[] = [
  { kind: "json", value: "" },
  { kind: "json", value: "hi" },
  { kind: "json", value: { messages: [{ role: "user", content: "hello" }] } },
  { kind: "undefined" },
  { kind: "json", value: null },
  { kind: "repeat", unit: "é", count: 500 },
  { kind: "repeat", unit: "😀", count: 50 },
  { kind: "repeat", unit: "x", count: 400_000 },
  { kind: "repeat", unit: "abc", count: 1 },
  {
    kind: "json",
    value: {
      system: "s",
      messages: Array.from({ length: 50 }, (_, i) => ({ role: "user", content: `m${i}` })),
      tools: [{ name: "t" }],
    },
  },
];
function build(spec: Spec): unknown {
  if (spec.kind === "undefined") return undefined;
  if (spec.kind === "json") return spec.value;
  return { messages: [{ role: "user", content: spec.unit.repeat(spec.count) }] };
}
const intArb = [0, 1, 17, 1000, 123_456, 5_000_000] as const;

type PriceOut = {
  inputPer1M: number;
  outputPer1M: number;
  cachedInputPer1M: number;
  source: string;
};
const strip = (p: PriceOut): PriceOut => ({
  inputPer1M: p.inputPer1M,
  outputPer1M: p.outputPer1M,
  cachedInputPer1M: p.cachedInputPer1M,
  source: p.source,
});

const cases: unknown[] = [];
for (const model of models) {
  for (const provider of [pick(providers), pick(providers), null, "openai", "anthropic"] as const) {
    cases.push({ kind: "price", model, provider, expected: strip(priceForModel(model, provider)) });
  }
}
for (let i = 0; i < 1500; i++) {
  const model = pick(models);
  const provider = pick(providers);
  const payload = Math.floor(rnd() * specs.length);
  const maxOutputTokens = pick(maxTokens);
  const r = worstCaseCostUsd({
    model,
    provider,
    promptPayload: build(specs[payload]!),
    maxOutputTokens: maxOutputTokens as number | undefined,
  });
  cases.push({
    kind: "worst",
    model,
    provider,
    payload,
    maxOutputTokens: maxOutputTokens === undefined ? "undefined" : maxOutputTokens,
    expected: {
      costUsd: r.costUsd,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      price: strip(r.price),
    },
  });
}
for (let i = 0; i < 1500; i++) {
  const model = pick(models);
  const provider = pick(providers);
  const usage: Record<string, number> = { inputTokens: pick(intArb), outputTokens: pick(intArb) };
  if (rnd() < 0.6) usage.cachedInputTokens = pick([...intArb, 9_999_999, -5]);
  if (rnd() < 0.6) usage.cacheWriteTokens = pick([...intArb, -3]);
  const r = actualCostUsd({ model, provider, ...usage } as Parameters<typeof actualCostUsd>[0]);
  cases.push({
    kind: "actual",
    model,
    provider,
    usage,
    expected: { costUsd: r.costUsd, price: strip(r.price) },
  });
}

writeFileSync(
  outPath,
  JSON.stringify({
    capturedAt: seed.revision,
    generatedFrom: "apps/api/services/gateway/gatewayPricing.ts",
    specs,
    cases,
  }),
);
console.log(`wrote ${cases.length} cases (seed ${seed.revision}) to ${outPath.pathname}`);
