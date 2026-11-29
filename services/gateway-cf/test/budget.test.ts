import { describe, expect, it } from "vitest";
import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import type { ReserveResult } from "../src/types";

let n = 0;
function newBudget() {
  return env.BUDGET.get(env.BUDGET.idFromName(`budget-unit-${Date.now()}-${n++}`));
}
type Stub = ReturnType<typeof newBudget>;

const JAN = Date.UTC(2026, 0, 15);
const FEB = Date.UTC(2026, 1, 15);

async function ok(
  stub: Stub,
  amountUsd: number,
  extra: { agentId?: string | null; keyId?: string; now?: number } = {},
) {
  const r: ReserveResult = await stub.reserve({
    requestId: `r-${n++}`,
    keyId: extra.keyId ?? "k1",
    agentId: extra.agentId ?? null,
    amountUsd,
    now: extra.now ?? JAN,
  });
  if (!r.allowed) throw new Error(`expected allowed, got: ${r.reason}`);
  return r;
}

async function spent(stub: Stub, scope: string, scopeId: string | null, now = JAN) {
  const cap = (await stub.listCaps(now)).find((c) => c.scope === scope && c.scopeId === scopeId);
  if (!cap) throw new Error("cap not found");
  return cap.spentUsd;
}

describe("WorkspaceBudget", () => {
  it("allows a reservation when no cap applies", async () => {
    const b = newBudget();
    const r = await ok(b, 5);
    expect(r.reservedUsd).toBe(5);
    expect(r.reservationId).toBeTruthy();
    expect(r.period).toBe("2026-01");
  });

  it("refuses an amount over the limit and charges nothing", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    const r = await b.reserve({
      requestId: "x",
      keyId: "k1",
      agentId: null,
      amountUsd: 10.01,
      now: JAN,
    });
    expect(r.allowed).toBe(false);
    expect(await spent(b, "workspace", null)).toBe(0);
    // Exactly at the limit is allowed; float drift must not refuse it.
    await ok(b, 0.1);
    await ok(b, 0.2);
    await ok(b, 9.7);
    expect(await spent(b, "workspace", null)).toBe(10);
    const over = await b.reserve({
      requestId: "y",
      keyId: "k1",
      agentId: null,
      amountUsd: 0.000001,
      now: JAN,
    });
    expect(over.allowed).toBe(false);
  });

  it("is all-or-nothing across workspace, agent and key caps", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 100 });
    await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 100 });
    const key = await b.setCap({ scope: "key", scopeId: "k1", limitUsd: 5 });
    const r = await b.reserve({
      requestId: "x",
      keyId: "k1",
      agentId: "a1",
      amountUsd: 6,
      now: JAN,
    });
    expect(r).toMatchObject({ allowed: false, capId: key.id, scope: "key" });
    for (const c of await b.listCaps(JAN)) expect(c.spentUsd).toBe(0);
    await ok(b, 4, { agentId: "a1", keyId: "k1" });
    expect(await spent(b, "workspace", null)).toBe(4);
    expect(await spent(b, "agent", "a1")).toBe(4);
    expect(await spent(b, "key", "k1")).toBe(4);
  });

  it("never skips the workspace cap when agent and key caps exist", async () => {
    const b = newBudget();
    const ws = await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 3 });
    await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 1000 });
    await b.setCap({ scope: "key", scopeId: "k1", limitUsd: 1000 });
    const r = await b.reserve({
      requestId: "x",
      keyId: "k1",
      agentId: "a1",
      amountUsd: 4,
      now: JAN,
    });
    expect(r).toMatchObject({ allowed: false, capId: ws.id, scope: "workspace" });
  });

  it("applies agent and key caps only to their own traffic", async () => {
    const b = newBudget();
    await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 1 });
    await b.setCap({ scope: "key", scopeId: "k1", limitUsd: 1 });
    await ok(b, 50, { agentId: "a2", keyId: "k2" });
    await ok(b, 50, { agentId: null, keyId: "k2" });
    expect(await spent(b, "agent", "a1")).toBe(0);
    expect(await spent(b, "key", "k1")).toBe(0);
  });

  it("rolls over on the UTC month boundary", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    await ok(b, 10, { now: JAN });
    const blocked = await b.reserve({
      requestId: "x",
      keyId: "k1",
      agentId: null,
      amountUsd: 1,
      now: JAN,
    });
    expect(blocked.allowed).toBe(false);
    const r = await ok(b, 4, { now: FEB });
    expect(r.period).toBe("2026-02");
    expect(await spent(b, "workspace", null, FEB)).toBe(4);
    expect(await spent(b, "workspace", null, JAN)).toBe(10); // history kept
    // Last millisecond of January is still January.
    const edge = await ok(b, 0, { now: Date.UTC(2026, 1, 1) - 1 });
    expect(edge.period).toBe("2026-01");
  });

  it("settles a late reservation against its own period only", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 100 });
    const old = await ok(b, 10, { now: JAN });
    await ok(b, 7, { now: FEB });
    await b.settle({ reservationId: old.reservationId, actualUsd: 2 });
    expect(await spent(b, "workspace", null, JAN)).toBe(2);
    expect(await spent(b, "workspace", null, FEB)).toBe(7);
  });

  it("lowers spend on a refund and charges an overshoot", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    const a = await ok(b, 6);
    await b.settle({ reservationId: a.reservationId, actualUsd: 1 });
    expect(await spent(b, "workspace", null)).toBe(1);
    const c = await ok(b, 9);
    await b.settle({ reservationId: c.reservationId, actualUsd: 14 });
    expect(await spent(b, "workspace", null)).toBe(15); // past the cap by overshoot
    const blocked = await b.reserve({
      requestId: "x",
      keyId: "k1",
      agentId: null,
      amountUsd: 0.01,
      now: JAN,
    });
    expect(blocked.allowed).toBe(false);
  });

  it("settle is idempotent and ignores unknown reservations", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    const a = await ok(b, 5);
    await b.settle({ reservationId: a.reservationId, actualUsd: 3 });
    const again = await b.settle({ reservationId: a.reservationId, actualUsd: 0 });
    expect(again.alerts).toEqual([]);
    expect((await b.settle({ reservationId: "nope", actualUsd: 9 })).alerts).toEqual([]);
    expect(await spent(b, "workspace", null)).toBe(3);
  });

  it("rejects NaN, negative and infinite amounts", async () => {
    // Call the instance directly: errors thrown across the RPC boundary are
    // also reported by workerd as unhandled rejections and fail the run.
    const b = newBudget();
    await runInDurableObject(b, async (inst) => {
      for (const bad of [NaN, -1, Infinity, -Infinity]) {
        await expect(
          inst.reserve({ requestId: "x", keyId: "k", agentId: null, amountUsd: bad }),
        ).rejects.toThrow();
        await expect(inst.settle({ reservationId: "x", actualUsd: bad })).rejects.toThrow();
        await expect(
          inst.setCap({ scope: "workspace", scopeId: null, limitUsd: bad }),
        ).rejects.toThrow();
      }
    });
  });

  it("emits each threshold alert once per cap per period", async () => {
    const b = newBudget();
    const cap = await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 100, warnPct: 90 });
    const step = async (amt: number, now = JAN) => {
      const r = await ok(b, amt, { now });
      return (await b.settle({ reservationId: r.reservationId, actualUsd: amt })).alerts;
    };
    expect(await step(40)).toEqual([]);
    const a50 = await step(10);
    expect(a50.map((a) => a.thresholdPct)).toEqual([50]);
    expect(a50[0]).toMatchObject({
      capId: cap.id,
      scope: "workspace",
      scopeId: null,
      period: "2026-01",
      limitUsd: 100,
      spentUsd: 50,
    });
    expect(await step(5)).toEqual([]); // 55: nothing new
    expect((await step(25)).map((a) => a.thresholdPct)).toEqual([80]); // 80
    expect((await step(10)).map((a) => a.thresholdPct)).toEqual([90]); // warnPct
    expect((await step(10)).map((a) => a.thresholdPct)).toEqual([100]);
    expect(await step(0)).toEqual([]);
    // A jump crossing several thresholds reports only the highest.
    expect((await step(95, FEB)).map((a) => a.thresholdPct)).toEqual([90]);
    expect((await step(5, FEB)).map((a) => a.thresholdPct)).toEqual([100]);
  });

  it("reports an alert only for the cap that crossed", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 100 });
    await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 10 });
    const r = await ok(b, 6, { agentId: "a1" });
    const { alerts } = await b.settle({ reservationId: r.reservationId, actualUsd: 6 });
    expect(alerts.map((a) => [a.scope, a.thresholdPct])).toEqual([["agent", 50]]);
  });

  it("alarm charges a stale reservation at its reserved amount", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 100 });
    const now = Date.now();
    const stale = await ok(b, 8, { now });
    const fresh = await ok(b, 3, { now });
    // Age one reservation past the 15 minute limit.
    await runInDurableObject(b, (_inst, state) => {
      state.storage.sql.exec(
        "UPDATE reservations SET created_at = ? WHERE id = ?",
        now - 16 * 60 * 1000,
        stale.reservationId,
      );
    });
    expect(await runDurableObjectAlarm(b)).toBe(true);
    expect(await spent(b, "workspace", null, now)).toBe(11);
    // The stale reservation is already settled at 8: a refund attempt is a no-op.
    const noop = await b.settle({ reservationId: stale.reservationId, actualUsd: 0 });
    expect(noop.alerts).toEqual([]);
    expect(await spent(b, "workspace", null, now)).toBe(11);
    // The fresh reservation stays open and refundable.
    await b.settle({ reservationId: fresh.reservationId, actualUsd: 0 });
    expect(await spent(b, "workspace", null, now)).toBe(8);
  });

  it("keeps an alarm scheduled while reservations are open", async () => {
    const b = newBudget();
    await ok(b, 1, { now: Date.now() });
    expect(await runDurableObjectAlarm(b)).toBe(true);
  });

  it("setCap upserts by scope and keeps current spend", async () => {
    const b = newBudget();
    const first = await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 10, warnPct: 70 });
    const now = Date.now();
    await b.reserve({ requestId: "x", keyId: "k", agentId: "a1", amountUsd: 4, now });
    const second = await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 20 });
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ limitUsd: 20, warnPct: 70, spentUsd: 4 });
    expect(await b.listCaps(now)).toHaveLength(1);
    await runInDurableObject(b, async (inst) => {
      await expect(inst.setCap({ scope: "key", scopeId: null, limitUsd: 1 })).rejects.toThrow();
      await expect(
        inst.setCap({ scope: "workspace", scopeId: null, limitUsd: 1, warnPct: 0 }),
      ).rejects.toThrow();
    });
  });

  it("deleteCap removes a cap and settle then skips it", async () => {
    const b = newBudget();
    const ws = await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    const ag = await b.setCap({ scope: "agent", scopeId: "a1", limitUsd: 10 });
    const r = await ok(b, 5, { agentId: "a1" });
    expect(await b.deleteCap(ag.id)).toBe(true);
    expect(await b.deleteCap(ag.id)).toBe(false);
    await b.settle({ reservationId: r.reservationId, actualUsd: 1 });
    const caps = await b.listCaps(JAN);
    expect(caps.map((c) => c.id)).toEqual([ws.id]);
    expect(caps[0]!.spentUsd).toBe(1);
  });

  it("listCaps shows the current period, 0 if none", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    await ok(b, 3, { now: JAN });
    const feb = await b.listCaps(FEB);
    expect(feb[0]).toMatchObject({ period: "2026-02", spentUsd: 0, alertedPct: 0 });
    const jan = await b.listCaps(JAN);
    expect(jan[0]).toMatchObject({ period: "2026-01", spentUsd: 3 });
  });

  it("concurrent reserves never pass the cap", async () => {
    const b = newBudget();
    await b.setCap({ scope: "workspace", scopeId: null, limitUsd: 10 });
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        b.reserve({ requestId: `c${i}`, keyId: "k1", agentId: null, amountUsd: 1, now: JAN }),
      ),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
    expect(await spent(b, "workspace", null)).toBe(10);
  });
});
