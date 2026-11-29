import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import type {
  Cap,
  CapInput,
  CapScope,
  ReserveInput,
  ReserveResult,
  SettleInput,
  SettleResult,
  ThresholdAlert,
  WorkspaceBudgetRpc,
} from "../types";

/**
 * One Durable Object per workspace. It holds the hard caps and their spend.
 *
 * Atomicity: a Durable Object runs one event at a time. `reserve` and `settle`
 * read and write storage in one synchronous section (no await between the
 * check and the write) inside `transactionSync`, so no other call can see a
 * half-charged state, and a throw rolls everything back.
 *
 * Money: USD is stored as REAL. Every stored sum is rounded to 1e-9 USD and
 * every limit comparison allows 1e-9 USD of slack, so float drift (0.1 + 0.2)
 * can neither refuse a call that fits exactly nor let one past the cap.
 */

const EPS = 1e-9;
/** A reservation that is not settled after this long is charged as reserved. */
const STALE_MS = 15 * 60 * 1000;
const DEFAULT_WARN_PCT = 80;
const BASE_THRESHOLDS = [50, 80, 100];

interface CapRow extends Record<string, SqlStorageValue> {
  id: string;
  scope: string;
  scope_id: string;
  limit_usd: number;
  warn_pct: number;
  created_at: number;
}

interface CounterRow extends Record<string, SqlStorageValue> {
  spent_usd: number;
  alerted_pct: number;
}

interface ReservationRow extends Record<string, SqlStorageValue> {
  id: string;
  period: string;
  amount_usd: number;
}

interface AllocationRow extends Record<string, SqlStorageValue> {
  cap_id: string;
  amount_usd: number;
}

function round9(x: number): number {
  return Math.round(x * 1e9) / 1e9;
}

function checkAmount(name: string, v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new Error(`${name} must be a finite number >= 0`);
  }
  return v;
}

function periodOf(ms: number): string {
  if (!Number.isFinite(ms)) throw new Error("now must be a finite epoch ms");
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) throw new Error("now is not a valid date");
  return d.toISOString().slice(0, 7);
}

/** Highest of 50/80/100/warnPct that `spent` has reached, or 0. */
function thresholdReached(spent: number, limit: number, warnPct: number): number {
  if (!(limit > 0)) return 0;
  const thresholds = new Set([...BASE_THRESHOLDS, warnPct]);
  let reached = 0;
  for (const t of thresholds) {
    if (t > 0 && t <= 100 && spent >= (limit * t) / 100 - EPS && t > reached) reached = t;
  }
  return reached;
}

export class WorkspaceBudget extends DurableObject<Env> implements WorkspaceBudgetRpc {
  /**
   * Per-key call counts for the current minute. In memory: the object handles
   * one request at a time, so the count is exact while it is loaded; if it is
   * evicted the window simply restarts. No storage writes.
   */
  private rate = new Map<string, { minute: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const sql = ctx.storage.sql;
      sql.exec(`CREATE TABLE IF NOT EXISTS caps (
        id TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        scope_id TEXT NOT NULL DEFAULT '',
        limit_usd REAL NOT NULL,
        warn_pct REAL NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (scope, scope_id)
      )`);
      // One row per cap per UTC month. Old months stay so a late settle can
      // adjust its own period.
      sql.exec(`CREATE TABLE IF NOT EXISTS counters (
        cap_id TEXT NOT NULL,
        period TEXT NOT NULL,
        spent_usd REAL NOT NULL,
        alerted_pct REAL NOT NULL DEFAULT 0,
        PRIMARY KEY (cap_id, period)
      )`);
      sql.exec(`CREATE TABLE IF NOT EXISTS reservations (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL,
        key_id TEXT NOT NULL,
        agent_id TEXT,
        period TEXT NOT NULL,
        amount_usd REAL NOT NULL,
        created_at INTEGER NOT NULL
      )`);
      // What each open reservation charged, per cap.
      sql.exec(`CREATE TABLE IF NOT EXISTS reservation_caps (
        reservation_id TEXT NOT NULL,
        cap_id TEXT NOT NULL,
        amount_usd REAL NOT NULL,
        PRIMARY KEY (reservation_id, cap_id)
      )`);
      await this.ensureAlarm();
    });
  }

  private capView(row: CapRow, period: string): Cap {
    const c = this.ctx.storage.sql
      .exec<CounterRow>(
        "SELECT spent_usd, alerted_pct FROM counters WHERE cap_id = ? AND period = ?",
        row.id,
        period,
      )
      .toArray()[0];
    return {
      id: row.id,
      scope: row.scope as CapScope,
      scopeId: row.scope === "workspace" ? null : row.scope_id,
      limitUsd: row.limit_usd,
      warnPct: row.warn_pct,
      period,
      spentUsd: c?.spent_usd ?? 0,
      alertedPct: c?.alerted_pct ?? 0,
    };
  }

  /** Make sure an alarm fires when the oldest open reservation goes stale. */
  private async ensureAlarm(): Promise<void> {
    const oldest = this.ctx.storage.sql
      .exec<{ m: number | null }>("SELECT MIN(created_at) AS m FROM reservations")
      .toArray()[0]?.m;
    if (oldest == null) return;
    const target = oldest + STALE_MS;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > target) await this.ctx.storage.setAlarm(target);
  }

  async reserve(input: ReserveInput): Promise<ReserveResult> {
    const amount = checkAmount("amountUsd", input.amountUsd);
    if (typeof input.requestId !== "string" || typeof input.keyId !== "string") {
      throw new Error("requestId and keyId must be strings");
    }
    const nowMs = input.now ?? Date.now();
    const period = periodOf(nowMs);
    const agentId = input.agentId ? input.agentId : null;
    const sql = this.ctx.storage.sql;

    // Per-key rate limit, checked before any cap or write.
    if (input.ratePerMinute !== undefined && input.ratePerMinute > 0) {
      const minute = Math.floor(nowMs / 60_000);
      const r = this.rate.get(input.keyId);
      const count = r && r.minute === minute ? r.count : 0;
      if (count >= input.ratePerMinute) {
        return {
          allowed: false,
          rateLimited: true,
          reason: `Rate limit: at most ${input.ratePerMinute} calls per minute per RaksHex key`,
          retryAfterSec: Math.max(1, 60 - Math.floor((nowMs % 60_000) / 1000)),
        };
      }
      this.rate.set(input.keyId, { minute, count: count + 1 });
      if (this.rate.size > 10_000) {
        for (const [k, v] of this.rate) if (v.minute !== minute) this.rate.delete(k);
      }
    }

    // Everything from here to the end of transactionSync is synchronous.
    const caps = sql
      .exec<CapRow>(
        `SELECT * FROM caps
         WHERE scope = 'workspace'
            OR (scope = 'agent' AND scope_id = ?)
            OR (scope = 'key' AND scope_id = ?)
         ORDER BY rowid`,
        agentId ?? "\u0000none",
        input.keyId === "" ? "\u0000none" : input.keyId,
      )
      .toArray();

    const next: { cap: CapRow; spent: number }[] = [];
    for (const cap of caps) {
      const counter = sql
        .exec<CounterRow>(
          "SELECT spent_usd, alerted_pct FROM counters WHERE cap_id = ? AND period = ?",
          cap.id,
          period,
        )
        .toArray()[0];
      const spent = counter?.spent_usd ?? 0;
      const after = round9(spent + amount);
      // A zero-cost call is never refused (matches the Postgres gateway).
      if (amount > 0 && after > cap.limit_usd + EPS) {
        const scope = cap.scope as CapScope;
        const who = scope === "workspace" ? "workspace" : `${scope} ${cap.scope_id}`;
        // The cap is in effect reached: spend stops just under the limit, so
        // the 100% threshold would otherwise almost never fire. Claim it once
        // per period, the first time this cap refuses a call.
        const alerts: ThresholdAlert[] = [];
        if ((counter?.alerted_pct ?? 0) < 100) {
          sql.exec(
            `INSERT INTO counters (cap_id, period, spent_usd, alerted_pct) VALUES (?, ?, ?, 100)
             ON CONFLICT (cap_id, period) DO UPDATE SET alerted_pct = 100`,
            cap.id,
            period,
            spent,
          );
          alerts.push({
            capId: cap.id,
            scope,
            scopeId: scope === "workspace" ? null : cap.scope_id,
            thresholdPct: 100,
            spentUsd: spent,
            limitUsd: cap.limit_usd,
            period,
            trigger: "blocked",
          });
        }
        return {
          allowed: false,
          reason: `Budget Lock: ${who} cap of $${cap.limit_usd} would be exceeded ($${spent} spent this month)`,
          capId: cap.id,
          scope,
          alerts,
        };
      }
      next.push({ cap, spent: after });
    }

    const reservationId = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      sql.exec(
        `INSERT INTO reservations (id, request_id, key_id, agent_id, period, amount_usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        reservationId,
        input.requestId,
        input.keyId,
        agentId,
        period,
        amount,
        // Real time, not the `now` hook: expiry is wall-clock, the hook only picks the period.
        Date.now(),
      );
      for (const { cap, spent } of next) {
        sql.exec(
          `INSERT INTO counters (cap_id, period, spent_usd, alerted_pct) VALUES (?, ?, ?, 0)
           ON CONFLICT (cap_id, period) DO UPDATE SET spent_usd = excluded.spent_usd`,
          cap.id,
          period,
          spent,
        );
        sql.exec(
          "INSERT INTO reservation_caps (reservation_id, cap_id, amount_usd) VALUES (?, ?, ?)",
          reservationId,
          cap.id,
          amount,
        );
      }
    });

    await this.ensureAlarm();
    return { allowed: true, reservationId, reservedUsd: amount, period };
  }

  /**
   * Synchronous settle of one reservation. `actualUsd = null` charges the
   * reserved amount (expiry) and emits no alerts, so the next real settle
   * still delivers them.
   */
  private settleSync(reservationId: string, actualUsd: number | null): ThresholdAlert[] {
    const sql = this.ctx.storage.sql;
    const alerts: ThresholdAlert[] = [];
    this.ctx.storage.transactionSync(() => {
      const res = sql
        .exec<ReservationRow>(
          "SELECT id, period, amount_usd FROM reservations WHERE id = ?",
          reservationId,
        )
        .toArray()[0];
      if (!res) return; // unknown or already settled: no-op
      const allocations = sql
        .exec<AllocationRow>(
          "SELECT cap_id, amount_usd FROM reservation_caps WHERE reservation_id = ? ORDER BY rowid",
          reservationId,
        )
        .toArray();
      for (const a of allocations) {
        const cap = sql.exec<CapRow>("SELECT * FROM caps WHERE id = ?", a.cap_id).toArray()[0];
        const counter = sql
          .exec<CounterRow>(
            "SELECT spent_usd, alerted_pct FROM counters WHERE cap_id = ? AND period = ?",
            a.cap_id,
            res.period,
          )
          .toArray()[0];
        if (!cap || !counter) continue; // cap deleted meanwhile
        const delta = actualUsd === null ? 0 : actualUsd - a.amount_usd;
        const spent = Math.max(0, round9(counter.spent_usd + delta));
        let alerted = counter.alerted_pct;
        if (actualUsd !== null) {
          const reached = thresholdReached(spent, cap.limit_usd, cap.warn_pct);
          if (reached > alerted) {
            alerted = reached;
            alerts.push({
              capId: cap.id,
              scope: cap.scope as CapScope,
              scopeId: cap.scope === "workspace" ? null : cap.scope_id,
              thresholdPct: reached,
              spentUsd: spent,
              limitUsd: cap.limit_usd,
              period: res.period,
            });
          }
        }
        sql.exec(
          "UPDATE counters SET spent_usd = ?, alerted_pct = ? WHERE cap_id = ? AND period = ?",
          spent,
          alerted,
          a.cap_id,
          res.period,
        );
      }
      sql.exec("DELETE FROM reservation_caps WHERE reservation_id = ?", reservationId);
      sql.exec("DELETE FROM reservations WHERE id = ?", reservationId);
    });
    return alerts;
  }

  async settle(input: SettleInput): Promise<SettleResult> {
    const actual = checkAmount("actualUsd", input.actualUsd);
    const alerts = this.settleSync(input.reservationId, actual);
    await this.ensureAlarm();
    return { alerts };
  }

  override async alarm(): Promise<void> {
    const cutoff = Date.now() - STALE_MS;
    const stale = this.ctx.storage.sql
      .exec<{ id: string }>("SELECT id FROM reservations WHERE created_at <= ?", cutoff)
      .toArray();
    for (const r of stale) this.settleSync(r.id, null);
    await this.ensureAlarm();
  }

  async setCap(input: CapInput): Promise<Cap> {
    const scope = input.scope;
    if (scope !== "workspace" && scope !== "agent" && scope !== "key") {
      throw new Error("invalid cap scope");
    }
    let scopeId = "";
    if (scope !== "workspace") {
      if (typeof input.scopeId !== "string" || input.scopeId === "") {
        throw new Error(`${scope} cap needs a scopeId`);
      }
      scopeId = input.scopeId;
    }
    const limit = checkAmount("limitUsd", input.limitUsd);
    if (input.warnPct !== undefined) {
      if (!Number.isFinite(input.warnPct) || input.warnPct < 1 || input.warnPct > 100) {
        throw new Error("warnPct must be between 1 and 100");
      }
    }
    const sql = this.ctx.storage.sql;
    const existing = sql
      .exec<CapRow>("SELECT * FROM caps WHERE scope = ? AND scope_id = ?", scope, scopeId)
      .toArray()[0];
    let id: string;
    if (existing) {
      id = existing.id;
      sql.exec(
        "UPDATE caps SET limit_usd = ?, warn_pct = ? WHERE id = ?",
        limit,
        input.warnPct ?? existing.warn_pct,
        id,
      );
    } else {
      id = crypto.randomUUID();
      sql.exec(
        `INSERT INTO caps (id, scope, scope_id, limit_usd, warn_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        scope,
        scopeId,
        limit,
        input.warnPct ?? DEFAULT_WARN_PCT,
        Date.now(),
      );
    }
    const row = sql.exec<CapRow>("SELECT * FROM caps WHERE id = ?", id).one();
    return this.capView(row, periodOf(Date.now()));
  }

  async deleteCap(capId: string): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    let deleted = false;
    this.ctx.storage.transactionSync(() => {
      const found = sql.exec("SELECT 1 FROM caps WHERE id = ?", capId).toArray().length > 0;
      if (!found) return;
      sql.exec("DELETE FROM counters WHERE cap_id = ?", capId);
      sql.exec("DELETE FROM reservation_caps WHERE cap_id = ?", capId);
      sql.exec("DELETE FROM caps WHERE id = ?", capId);
      deleted = true;
    });
    return deleted;
  }

  async listCaps(now?: number): Promise<Cap[]> {
    const period = periodOf(now ?? Date.now());
    return this.ctx.storage.sql
      .exec<CapRow>("SELECT * FROM caps ORDER BY rowid")
      .toArray()
      .map((row) => this.capView(row, period));
  }
}
