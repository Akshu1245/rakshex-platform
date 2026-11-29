import { describe, expect, it } from "vitest";
import fixture from "./fixtures/pricing_parity.json";
import catalog from "../src/pricing/catalog.json";
import { actualCostUsd, priceForModel, worstCaseCostUsd } from "../src/pricing";
import type { Provider } from "../src/types";

interface PriceOut {
  inputPer1M: number;
  outputPer1M: number;
  cachedInputPer1M: number;
  source: string;
}
type Spec =
  | { kind: "json"; value: unknown }
  | { kind: "undefined" }
  | { kind: "repeat"; unit: string; count: number };
type Case = {
  kind: "price" | "worst" | "actual";
  model: string;
  provider: string | null;
  payload?: number;
  maxOutputTokens?: number | null | "undefined";
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  expected: any;
};
const cases = fixture.cases as unknown as Case[];
const specs = fixture.specs as unknown as Spec[];

function build(spec: Spec): unknown {
  if (spec.kind === "undefined") return undefined;
  if (spec.kind === "json") return spec.value;
  return { messages: [{ role: "user", content: spec.unit.repeat(spec.count) }] };
}

function close(actual: number, expected: number, label: string): void {
  const tol = 1e-12 * Math.max(Math.abs(expected), Number.MIN_VALUE);
  if (!(Math.abs(actual - expected) <= tol)) {
    throw new Error(`${label}: got ${actual}, expected ${expected}`);
  }
}
function samePrice(a: PriceOut, e: PriceOut, label: string): void {
  if (a.source !== e.source)
    throw new Error(`${label} source: got ${a.source}, expected ${e.source}`);
  close(a.inputPer1M, e.inputPer1M, `${label} input`);
  close(a.outputPer1M, e.outputPer1M, `${label} output`);
  close(a.cachedInputPer1M, e.cachedInputPer1M, `${label} cached`);
}

describe("pricing parity with the TypeScript reference", () => {
  it("fixture is large and from the same seed as the bundled catalog", () => {
    expect(cases.length).toBeGreaterThan(5000);
    expect(fixture.capturedAt).toBe(catalog.capturedAt);
    for (const kind of ["price", "worst", "actual"] as const) {
      expect(cases.some((c) => c.kind === kind)).toBe(true);
    }
    const sources = new Set(cases.filter((c) => c.kind === "price").map((c) => c.expected.source));
    expect([...sources].sort()).toEqual(["exact", "fuzzy_max", "unknown_ceiling"]);
  });

  for (const kind of ["price", "worst", "actual"] as const) {
    it(`every ${kind} case matches`, () => {
      let n = 0;
      for (const c of cases) {
        if (c.kind !== kind) continue;
        const label = `${kind} ${JSON.stringify(c.model)} / ${c.provider}`;
        const provider = c.provider as Provider | null;
        if (kind === "price") {
          samePrice(priceForModel(c.model, provider), c.expected, label);
        } else if (kind === "worst") {
          const r = worstCaseCostUsd({
            model: c.model,
            provider,
            promptPayload: build(specs[c.payload!]!),
            maxOutputTokens: c.maxOutputTokens === "undefined" ? undefined : c.maxOutputTokens,
          });
          expect(r.inputTokens, `${label} inputTokens`).toBe(c.expected.inputTokens);
          expect(r.outputTokens, `${label} outputTokens`).toBe(c.expected.outputTokens);
          close(r.costUsd, c.expected.costUsd, `${label} cost`);
          samePrice(r.price, c.expected.price, label);
        } else {
          const r = actualCostUsd({ model: c.model, provider, ...c.usage! });
          close(r.costUsd, c.expected.costUsd, `${label} cost`);
          samePrice(r.price, c.expected.price, label);
        }
        n++;
      }
      expect(n).toBeGreaterThan(1000);
    });
  }
});
