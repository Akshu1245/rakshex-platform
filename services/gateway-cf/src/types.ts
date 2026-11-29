/**
 * Shared contracts between gateway-cf modules. Owner: coordinator.
 * Change only by agreement: every module codes against these types.
 */

export type Provider = "openai" | "anthropic" | "openai_compatible";

export type CapScope = "workspace" | "agent" | "key";

/** One hard cap held by a workspace's Durable Object. */
export interface Cap {
  id: string;
  scope: CapScope;
  /** agent id or gateway key id; null for the workspace scope. */
  scopeId: string | null;
  limitUsd: number;
  /** Extra alert threshold in percent (1-100), on top of 50/80/100. */
  warnPct: number;
  /** "YYYY-MM" (UTC) of the current period. */
  period: string;
  /** Settled spend plus open reservations in the current period. */
  spentUsd: number;
  /** Highest threshold already alerted in the current period (0 = none). */
  alertedPct: number;
}

export interface ReserveInput {
  requestId: string;
  keyId: string;
  agentId: string | null;
  amountUsd: number;
  /** Calls per minute allowed for this key; omitted means no limit. */
  ratePerMinute?: number;
  /** Test hook: epoch ms. Production omits it. */
  now?: number;
}

export type ReserveResult =
  | { allowed: true; reservationId: string; reservedUsd: number; period: string }
  | {
      allowed: false;
      reason: string;
      capId: string;
      scope: CapScope;
      /** One-time 100% alert, claimed the first time this cap blocks a call in a period. */
      alerts?: ThresholdAlert[];
    }
  | { allowed: false; rateLimited: true; reason: string; retryAfterSec: number };

export interface SettleInput {
  reservationId: string;
  actualUsd: number;
  now?: number;
}

export interface ThresholdAlert {
  capId: string;
  scope: CapScope;
  scopeId: string | null;
  thresholdPct: number;
  spentUsd: number;
  limitUsd: number;
  period: string;
  /** "blocked": sent because a call was refused at this cap, not because spend reached it. */
  trigger?: "spend" | "blocked";
}

export interface SettleResult {
  /** Alerts to deliver (each threshold at most once per cap per period). */
  alerts: ThresholdAlert[];
}

export interface CapInput {
  scope: CapScope;
  scopeId: string | null;
  limitUsd: number;
  warnPct?: number;
}

/** RPC surface of the WorkspaceBudget Durable Object. */
export interface WorkspaceBudgetRpc {
  reserve(input: ReserveInput): Promise<ReserveResult>;
  settle(input: SettleInput): Promise<SettleResult>;
  setCap(input: CapInput): Promise<Cap>;
  deleteCap(capId: string): Promise<boolean>;
  listCaps(now?: number): Promise<Cap[]>;
}

export interface Price {
  inputPer1M: number;
  outputPer1M: number;
  cachedInputPer1M: number;
  source: "exact" | "fuzzy_max" | "unknown_ceiling";
}

export interface WorstCase {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  price: Price;
}

export interface ActualUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
}

/** Row shapes in D1 (see migrations/0001_init.sql). */
export interface GatewayKeyRow {
  id: string;
  workspace_id: string;
  secret_hash: string;
  name: string;
  agent_id: string | null;
  revoked_at: string | null;
}

export interface AuthContext {
  workspaceId: string;
  keyId: string;
  /** Agent the key is bound to, if any. */
  boundAgentId: string | null;
}
