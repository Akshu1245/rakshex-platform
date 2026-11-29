/** Audit rows in D1 (bound parameters only). Clamps match the table CHECKs. */
import type { Env } from "./env";

export const MAX_REQUEST_ID = 64;
export const MAX_MODEL = 96;

export interface AuditInput {
  workspaceId: string;
  requestId: string;
  keyId: string;
  agentId: string | null;
  provider: string;
  model: string;
  decision: "allowed" | "blocked" | "errored";
  reason?: string | null;
  reservedUsd?: number;
  actualUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  latencyMs?: number;
}

/** Request id from the client header (clamped) or a fresh UUID. */
export function requestIdFrom(headers: Headers): string {
  const raw = headers.get("x-request-id")?.trim();
  return raw ? raw.slice(0, MAX_REQUEST_ID) : crypto.randomUUID();
}

const int = (n: number | undefined) =>
  n !== undefined && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
const usd = (n: number | undefined) => (n !== undefined && Number.isFinite(n) ? Math.max(0, n) : 0);

export async function writeAudit(env: Env, a: AuditInput): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, reason,
       reserved_usd, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, latency_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      a.workspaceId,
      a.requestId.slice(0, MAX_REQUEST_ID),
      a.keyId,
      a.agentId,
      a.provider,
      a.model.slice(0, MAX_MODEL),
      a.decision,
      a.reason ? a.reason.slice(0, 500) : null,
      usd(a.reservedUsd),
      usd(a.actualUsd),
      int(a.inputTokens),
      int(a.outputTokens),
      int(a.cacheReadTokens),
      int(a.cacheWriteTokens),
      int(a.latencyMs),
    )
    .run();
}
