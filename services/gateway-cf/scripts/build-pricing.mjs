// Builds src/pricing/catalog.json from the LiteLLM seed + curated catalog.
// Mirrors packages/pricing-engine/src/litellm.ts (litellmToPricingVersions,
// mergeCatalogs) and the pool filtering in apps/api/services/gateway/gatewayPricing.ts.
// Run: node scripts/build-pricing.mjs   (Node >= 22.18 or 24 for .ts import)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../../../packages/pricing-engine/src/", import.meta.url);
const outPath = fileURLToPath(new URL("../src/pricing/catalog.json", import.meta.url));
const { PRICING_CATALOG } = await import(pathToFileURL(fileURLToPath(new URL("catalog.ts", root))).href);

const raw = JSON.parse(readFileSync(fileURLToPath(new URL("litellm-seed.json", root)), "utf8"));
const capturedAt = raw._meta?.capturedAt ?? "unknown";
delete raw._meta;

const PROVIDER_MAP = {
  openai: "openai", text_completion_openai: "openai", anthropic: "anthropic",
  bedrock: "bedrock", bedrock_converse: "bedrock", vertex_ai: "vertex",
  vertex_ai_anthropic: "vertex", vertex_ai_language_models: "vertex",
  vertex_ai_bbq_models: "vertex", mistral: "mistral", mistral_ai: "mistral",
  groq: "groq", cohere: "cohere", ollama: "ollama", ollama_chat: "ollama",
  deepseek: "deepseek", gemini: "google",
};
function normalizeModelProvider(model) {
  const m = model.toLowerCase();
  if (m.startsWith("gpt") || m.startsWith("o1") || m.startsWith("o3") || m.includes("davinci")) return "openai";
  if (m.startsWith("claude")) return "anthropic";
  if (m.startsWith("gemini")) return "google";
  if (m.startsWith("mistral") || m.startsWith("codestral")) return "mistral";
  if (m.startsWith("command")) return "cohere";
  return "unknown";
}
function mapProvider(p, model) {
  const key = (p ?? "").toLowerCase();
  if (PROVIDER_MAP[key]) return PROVIDER_MAP[key];
  if (key.startsWith("vertex_ai")) return "vertex";
  if (key.startsWith("bedrock")) return "bedrock";
  if (key.startsWith("azure")) return "azure";
  if (key.startsWith("gemini")) return "google";
  if (key) return key;
  return normalizeModelProvider(model);
}
const per1M = (x) => (x == null || !Number.isFinite(x) ? undefined : x * 1_000_000);

const dynamic = [];
for (const [model, e] of Object.entries(raw)) {
  if (!e) continue;
  const mode = e.mode ?? "chat";
  if (mode !== "chat" && mode !== "completion") continue;
  const input = per1M(e.input_cost_per_token);
  const output = per1M(e.output_cost_per_token);
  if (input == null && output == null) continue;
  dynamic.push({
    provider: mapProvider(e.litellm_provider, model), model,
    inputPer1M: input ?? 0, outputPer1M: output ?? 0, cachedInputPer1M: per1M(e.cache_read_input_token_cost),
  });
}

const key = (p) => `${p.provider.toLowerCase()}\n${p.model.toLowerCase()}`;
const curatedKeys = new Set(PRICING_CATALOG.map(key));
const merged = [...PRICING_CATALOG, ...dynamic.filter((p) => !curatedKeys.has(key(p)))];

// The reference keeps only rows current today and drops model "*". Curated rows
// with an effectiveTo in the past (or effectiveFrom in the future) never price.
const today = new Date().toISOString().slice(0, 10);
const current = (v) =>
  (v.effectiveFrom ?? "1970-01-01").slice(0, 10) <= today && (!v.effectiveTo || today < v.effectiveTo);
const pool = merged.filter((v) => (v.effectiveFrom === undefined || current(v)) && v.model.toLowerCase().trim() !== "*");

let ceilIn = 15, ceilOut = 75;
for (const v of pool) {
  if (Number.isFinite(v.inputPer1M)) ceilIn = Math.max(ceilIn, v.inputPer1M);
  if (Number.isFinite(v.outputPer1M)) ceilOut = Math.max(ceilOut, v.outputPer1M);
}

const norm = (s) => s.toLowerCase().trim();
const bareModel = (model) => {
  const m = norm(model);
  const slash = m.lastIndexOf("/");
  return slash >= 0 ? m.slice(slash + 1) : m;
};

const catalog = {
  capturedAt,
  ceiling: { inputPer1M: ceilIn, outputPer1M: ceilOut },
  // [provider, bareModel, inputPer1M, outputPer1M, cachedInputPer1M | null]; order matters
  // (curated first). provider and bareModel are pre-normalised so Workers do no string work
  // at startup: provider lowercased+trimmed; bareModel = text after the last "/" of the
  // lowercased+trimmed model name (the reference's bareModel()).
  rows: pool.map((v) => [norm(v.provider), bareModel(v.model), v.inputPer1M, v.outputPer1M, v.cachedInputPer1M ?? null]),
};
const text = JSON.stringify(catalog);
writeFileSync(outPath, text);
console.log(`catalog.json: ${pool.length} rows, ${text.length} bytes, capturedAt ${capturedAt}, ceiling ${ceilIn}/${ceilOut}`);
