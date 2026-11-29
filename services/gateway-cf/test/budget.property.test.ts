import { describe, it } from "vitest";
import { env } from "cloudflare:test";
import fc from "fast-check";
import type { Cap, CapScope, ThresholdAlert } from "../src/types";

// Fixed seed: a failure prints this seed and the shrunk counterexample.
const SEED = 20261129;
const EPS = 1e-9;
const round9 = (x: number) => Math.round(x * 1e9) / 1e9;

type Op =
  | { t: "setCap"; scope: CapScope; id: number; limitCents: number; warn: number }
  | { t: "deleteCap"; scope: CapScope; id: number }
  | { t: "reserve"; agent: number; key: number; cents: number }
  | { t: "settle"; pick: number; factor: number }
  | { t: "month" };

const scopeArb = fc.constantFrom<CapScope>("workspace", "agent", "key");
const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      t: fc.constant("setCap" as const),
      scope: scopeArb,
      id: fc.integer({ min: 0, max: 1 }),
      limitCents: fc.integer({ min: 0, max: 3000 }),
      warn: fc.integer({ min: 1, max: 100 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      t: fc.constant("deleteCap" as const),
      scope: scopeArb,
      id: fc.integer({ min: 0, max: 1 }),
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({
      t: fc.constant("reserve" as const),
      agent: fc.integer({ min: 0, max: 2 }),
      key: fc.integer({ min: 0, max: 1 }),
      cents: fc.integer({ min: 0, max: 800 }),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      t: fc.constant("settle" as const),
      pick: fc.nat(1000),
      factor: fc.constantFrom(0, 0.25, 0.5, 1, 1.5, 3),
    }),
  },
  { weight: 2, arbitrary: fc.constant({ t: "month" as const }) },
);

interface MCap {
  id: string;
  scope: CapScope;
  scopeId: string | null;
  limit: number;
  warn: number;
  spent: Map<string, number>;
  alerted: Map<string, number>;
}
interface MRes {
  id: string;
  period: string;
  amount: number;
  caps: string[];
}

const periodOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);

function reached(spent: number, limit: number, warn: number): number {
  if (!(limit > 0)) return 0;
  let r = 0;
  for (const t of [50, 80, 100, warn]) {
    if (t > 0 && t <= 100 && spent >= (limit * t) / 100 - EPS && t > r) r = t;
  }
  return r;
}

let run = 0;

describe("WorkspaceBudget property", () => {
  it("matches an in-memory model over random operation sequences", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 40 }), async (ops) => {
        const stub = env.BUDGET.get(env.BUDGET.idFromName(`budget-prop-${Date.now()}-${run++}`));
        let month = 0;
        const clock = () => Date.UTC(2026, month, 15);
        const caps: MCap[] = [];
        const open: MRes[] = [];
        let rid = 0;

        const check = async (label: string) => {
          const real = await stub.listCaps(clock());
          const period = periodOf(clock());
          if (real.length !== caps.length) {
            throw new Error(`${label}: cap count ${real.length} != ${caps.length}`);
          }
          caps.forEach((m, i) => {
            const r = real[i] as Cap;
            const want = m.spent.get(period) ?? 0;
            if (
              r.id !== m.id ||
              Math.abs(r.spentUsd - want) > EPS ||
              r.limitUsd !== m.limit ||
              r.period !== period ||
              r.alertedPct !== (m.alerted.get(period) ?? 0)
            ) {
              throw new Error(
                `${label}: cap ${i} real=${JSON.stringify(r)} model=${JSON.stringify({ ...m, spent: want })}`,
              );
            }
          });
        };

        for (const op of ops) {
          if (op.t === "month") {
            month += 1;
          } else if (op.t === "setCap") {
            const scopeId = op.scope === "workspace" ? null : `${op.scope}${op.id}`;
            const limit = op.limitCents / 100;
            const got = await stub.setCap({
              scope: op.scope,
              scopeId,
              limitUsd: limit,
              warnPct: op.warn,
            });
            const existing = caps.find((c) => c.scope === op.scope && c.scopeId === scopeId);
            if (existing) {
              existing.limit = limit;
              existing.warn = op.warn;
              if (existing.id !== got.id) throw new Error("upsert changed the cap id");
            } else {
              caps.push({
                id: got.id,
                scope: op.scope,
                scopeId,
                limit,
                warn: op.warn,
                spent: new Map(),
                alerted: new Map(),
              });
            }
          } else if (op.t === "deleteCap") {
            const scopeId = op.scope === "workspace" ? null : `${op.scope}${op.id}`;
            const idx = caps.findIndex((c) => c.scope === op.scope && c.scopeId === scopeId);
            const deleted = await stub.deleteCap(idx >= 0 ? caps[idx]!.id : "missing");
            if (deleted !== idx >= 0) throw new Error("deleteCap result mismatch");
            if (idx >= 0) {
              const [gone] = caps.splice(idx, 1);
              for (const r of open) r.caps = r.caps.filter((c) => c !== gone!.id);
            }
          } else if (op.t === "reserve") {
            const agentId = op.agent === 0 ? null : `agent${op.agent - 1}`;
            const keyId = `key${op.key}`;
            const amount = op.cents / 100;
            const period = periodOf(clock());
            const app = caps.filter(
              (c) =>
                c.scope === "workspace" ||
                (c.scope === "agent" && c.scopeId === agentId) ||
                (c.scope === "key" && c.scopeId === keyId),
            );
            const before = caps.map((c) => c.spent.get(period) ?? 0);
            const refusing =
              amount > 0
                ? app.find((c) => round9((c.spent.get(period) ?? 0) + amount) > c.limit + EPS)
                : undefined;
            const res = await stub.reserve({
              requestId: `q${rid++}`,
              keyId,
              agentId,
              amountUsd: amount,
              now: clock(),
            });
            if (res.allowed === !!refusing) {
              throw new Error(`reserve decision mismatch (model refuses=${!!refusing})`);
            }
            if (res.allowed) {
              for (const c of app) c.spent.set(period, round9((c.spent.get(period) ?? 0) + amount));
              open.push({ id: res.reservationId, period, amount, caps: app.map((c) => c.id) });
              // Reserve never pushes a cap past its limit (unless it was already over).
              caps.forEach((c, i) => {
                const s = c.spent.get(period) ?? 0;
                if (s > Math.max(before[i]!, c.limit) + EPS)
                  throw new Error("reserve exceeded a cap");
              });
            } else {
              // The model never sets a rate, so a rate-limited answer is a bug.
              if ("rateLimited" in res) throw new Error("unexpected rate limit");
              if (res.capId !== refusing!.id) throw new Error("wrong refusing cap");
              caps.forEach((c, i) => {
                if ((c.spent.get(period) ?? 0) !== before[i])
                  throw new Error("denied reserve changed state");
              });
              // A refusal claims the 100% alert for that cap, once per period.
              const r = refusing!;
              const firstBlock = (r.alerted.get(period) ?? 0) < 100;
              const sent = (res.alerts ?? []).map(
                (x) => `${x.capId}:${x.thresholdPct}:${x.trigger}`,
              );
              const want = firstBlock ? [`${r.id}:100:blocked`] : [];
              if (JSON.stringify(sent) !== JSON.stringify(want))
                throw new Error(`block alerts ${JSON.stringify(sent)} != ${JSON.stringify(want)}`);
              if (firstBlock) r.alerted.set(period, 100);
            }
          } else {
            if (open.length === 0) continue;
            const [r] = open.splice(op.pick % open.length, 1);
            const actual = round9(r!.amount * op.factor);
            const want: ThresholdAlert[] = [];
            for (const id of r!.caps) {
              const c = caps.find((x) => x.id === id)!;
              const prev = c.spent.get(r!.period) ?? 0;
              const s = Math.max(0, round9(prev + (actual - r!.amount)));
              c.spent.set(r!.period, s);
              if (actual >= r!.amount && s < prev - EPS)
                throw new Error("spend decreased without a refund");
              const hit = reached(s, c.limit, c.warn);
              if (hit > (c.alerted.get(r!.period) ?? 0)) {
                c.alerted.set(r!.period, hit);
                want.push({
                  capId: c.id,
                  scope: c.scope,
                  scopeId: c.scopeId,
                  thresholdPct: hit,
                  spentUsd: s,
                  limitUsd: c.limit,
                  period: r!.period,
                });
              }
            }
            const got = await stub.settle({ reservationId: r!.id, actualUsd: actual });
            if (JSON.stringify(got.alerts) !== JSON.stringify(want)) {
              throw new Error(`alerts ${JSON.stringify(got.alerts)} != ${JSON.stringify(want)}`);
            }
            const again = await stub.settle({ reservationId: r!.id, actualUsd: 0 });
            if (again.alerts.length !== 0) throw new Error("second settle was not a no-op");
          }
          await check(op.t);
        }
      }),
      { seed: SEED, numRuns: 50 },
    );
  }, 300_000);
});
