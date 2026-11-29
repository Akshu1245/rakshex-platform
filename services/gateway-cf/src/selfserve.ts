/**
 * Partner self-serve, read only: GET /v1/rakshex/budget.
 *
 * Authenticated with the partner's own gateway key (no admin token). Returns
 * the caps that apply to calls made with that key: the workspace cap, the cap
 * on this key, and the cap on the agent the key is bound to. Other keys' and
 * agents' caps are not shown. Changing caps stays an operator action.
 */
import { authenticate } from "./auth";
import { budgetFor, type Env } from "./env";
import type { Cap } from "./types";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function view(c: Cap) {
  return {
    scope: c.scope,
    scopeId: c.scopeId,
    limitUsd: c.limitUsd,
    spentUsd: c.spentUsd,
    remainingUsd: Math.max(0, c.limitUsd - c.spentUsd),
    usedPct: c.limitUsd > 0 ? Math.min(100, (c.spentUsd / c.limitUsd) * 100) : 100,
    period: c.period,
  };
}

/** First instant of the next UTC month, when monthly caps reset. */
function nextReset(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

export async function handleSelfServeBudget(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const auth = await authenticate(request.headers, env, ctx);
  if (!auth) {
    return json(401, { error: { message: "invalid RaksHex key", code: "rakshex_invalid_key" } });
  }
  const caps = await budgetFor(env, auth.workspaceId).listCaps();
  const applies = caps.filter(
    (c) =>
      c.scope === "workspace" ||
      (c.scope === "key" && c.scopeId === auth.keyId) ||
      (c.scope === "agent" && auth.boundAgentId !== null && c.scopeId === auth.boundAgentId),
  );
  return json(200, {
    workspaceId: auth.workspaceId,
    keyId: auth.keyId,
    agentId: auth.boundAgentId,
    resetsAt: nextReset(new Date()),
    caps: applies.map(view),
    note: "Spend includes open reservations. Only calls through the RaksHex gateway are counted.",
  });
}
