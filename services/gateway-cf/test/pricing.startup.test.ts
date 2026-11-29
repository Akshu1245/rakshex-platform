import { expect, it } from "vitest";

// workerd's clock is coarse (advances only on I/O), so this only bounds gross
// regressions. Real timing: see the Node measurement in the pricing report.
// Reports catalog import + first lookup time inside workerd (see console output).
// The bound is loose on purpose: it guards against an accidental O(n^2) regression.
it("catalog import and first price lookup are fast", async () => {
  const t0 = performance.now();
  const mod = await import("../src/pricing");
  const t1 = performance.now();
  mod.priceForModel("claude-sonnet-4-5-20250929", "anthropic");
  const t2 = performance.now();
  mod.priceForModel("zz-unknown", null);
  const t3 = performance.now();
  console.log(
    `PRICING_TIMING import=${(t1 - t0).toFixed(2)}ms first=${(t2 - t1).toFixed(2)}ms warm_unknown=${(t3 - t2).toFixed(2)}ms`,
  );
  expect(t3 - t0).toBeLessThan(500);
});
