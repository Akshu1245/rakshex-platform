/**
 * Budget Lock pricing for the Worker. Pure port of
 * apps/api/services/gateway/gatewayPricing.ts (the reference); results must be
 * identical. The catalog is built by scripts/build-pricing.mjs from the
 * LiteLLM seed plus the curated catalog (curated rows first).
 *
 * Rules (err toward over-counting):
 *   1. Exact name match (provider-scoped first, then all providers).
 *   2. Fuzzy (substring) matches: take the most expensive candidate.
 *   3. No match: the catalog maximum, never below $15 in / $75 out per 1M.
 */
import type { ActualUsage, Price, Provider, WorstCase } from "../types";
import catalogJson from "./catalog.json";

/** Output allowance assumed when the client sends no output-token limit. */
export const DEFAULT_OUTPUT_ALLOWANCE = 4_096;
/** Anthropic prompt-cache write surcharge relative to the input rate. */
export const CACHE_WRITE_MULTIPLIER = 1.25;

export const PRICING_CAPTURED_AT: string = catalogJson.capturedAt;

interface Row {
  /** Lowercased, trimmed provider. */
  provider: string;
  /** Bare lowercased model name (text after the last "/"). */
  bare: string;
  input: number;
  output: number;
  cached: number;
}

const norm = (s: string): string => s.toLowerCase().trim();
const bareModel = (model: string): string => {
  const m = norm(model);
  const slash = m.lastIndexOf("/");
  return slash >= 0 ? m.slice(slash + 1) : m;
};

/**
 * OpenAI embedding models (list price per 1M input tokens, no output). The
 * catalog build keeps only chat models, so these are curated here; without
 * them an embedding call would be priced at the unknown-model ceiling.
 * Source: OpenAI pricing page (verify on change).
 */
const EMBEDDING_ROWS: [string, string, number, number, number | null][] = [
  ["openai", "text-embedding-3-small", 0.02, 0, null],
  ["openai", "text-embedding-3-large", 0.13, 0, null],
  ["openai", "text-embedding-ada-002", 0.1, 0, null],
];

let rows: Row[] | null = null;
const byProvider = new Map<string, Row[]>();

/** Built on first use, once per isolate. */
function load(): Row[] {
  if (rows) return rows;
  const source = [
    ...(catalogJson.rows as unknown as [string, string, number, number, number | null][]),
    ...EMBEDDING_ROWS,
  ];
  const out: Row[] = new Array(source.length);
  let i = 0;
  for (const r of source) {
    const input = r[2];
    out[i++] = {
      provider: r[0],
      bare: r[1],
      input,
      output: r[3],
      cached: r[4] ?? input,
    };
  }
  for (const row of out) {
    let list = byProvider.get(row.provider);
    if (!list) byProvider.set(row.provider, (list = []));
    list.push(row);
  }
  rows = out;
  return out;
}

function priciest(pool: Row[]): Row {
  return pool.reduce((a, b) =>
    b.output > a.output || (b.output === a.output && b.input > a.input) ? b : a,
  );
}

function toPrice(r: Row, source: Price["source"]): Price {
  return { inputPer1M: r.input, outputPer1M: r.output, cachedInputPer1M: r.cached, source };
}

function lookup(wanted: string, pool: Row[], preferFirstExact: boolean): Price | null {
  let firstExact: Row | null = null;
  let bestExact: Row | null = null;
  for (const v of pool) {
    if (v.bare !== wanted) continue;
    if (!firstExact) firstExact = bestExact = v;
    else if (
      v.output > bestExact!.output ||
      (v.output === bestExact!.output && v.input > bestExact!.input)
    ) {
      bestExact = v;
    }
  }
  if (firstExact) return toPrice(preferFirstExact ? firstExact : bestExact!, "exact");

  let best: Row | null = null;
  for (const v of pool) {
    const pm = v.bare;
    if (pm.length >= 3 && (wanted.includes(pm) || pm.includes(wanted))) {
      if (!best || v.output > best.output || (v.output === best.output && v.input > best.input)) {
        best = v;
      }
    }
  }
  return best ? toPrice(best, "fuzzy_max") : null;
}

export function priceForModel(model: string, provider: Provider | null): Price {
  const all = load();
  const wanted = bareModel(model);
  if (provider != null) {
    const hit = lookup(wanted, byProvider.get(norm(provider)) ?? [], true);
    if (hit) return hit;
  }
  const hit = lookup(wanted, all, false);
  if (hit) return hit;
  const c = catalogJson.ceiling;
  return {
    inputPer1M: c.inputPer1M,
    outputPer1M: c.outputPer1M,
    cachedInputPer1M: c.inputPer1M,
    source: "unknown_ceiling",
  };
}

/**
 * Worst-case cost before the call: estimated input (JSON length / 3, rounded
 * up) plus the full output allowance. Anthropic prices the whole prompt at the
 * cache-write rate because a client can mark any part of it as a cache write.
 */
export function worstCaseCostUsd(o: {
  model: string;
  provider: Provider | null;
  promptPayload: unknown;
  maxOutputTokens?: number | null;
  /** Input the gateway cannot see (e.g. a stored conversation). Added to the estimate. */
  extraInputTokens?: number;
}): WorstCase {
  const price = priceForModel(o.model, o.provider);
  const inputTokens =
    Math.ceil(JSON.stringify(o.promptPayload ?? "").length / 3) +
    Math.max(0, o.extraInputTokens ?? 0);
  const outputTokens = o.maxOutputTokens ?? DEFAULT_OUTPUT_ALLOWANCE;
  const inputRate =
    o.provider != null && norm(o.provider) === "anthropic"
      ? price.inputPer1M * CACHE_WRITE_MULTIPLIER
      : price.inputPer1M;
  const costUsd =
    (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * price.outputPer1M;
  return { costUsd, inputTokens, outputTokens, price };
}

/** Actual cost from provider usage. outputTokens includes reasoning tokens. */
export function actualCostUsd(o: { model: string; provider: Provider | null } & ActualUsage): {
  costUsd: number;
  price: Price;
} {
  const price = priceForModel(o.model, o.provider);
  const cached = Math.min(Math.max(0, o.cachedInputTokens ?? 0), o.inputTokens);
  const fresh = Math.max(0, o.inputTokens - cached);
  const writes = Math.max(0, o.cacheWriteTokens ?? 0);
  const costUsd =
    (fresh / 1_000_000) * price.inputPer1M +
    (cached / 1_000_000) * price.cachedInputPer1M +
    (writes / 1_000_000) * price.inputPer1M * CACHE_WRITE_MULTIPLIER +
    (Math.max(0, o.outputTokens) / 1_000_000) * price.outputPer1M;
  return { costUsd, price };
}
