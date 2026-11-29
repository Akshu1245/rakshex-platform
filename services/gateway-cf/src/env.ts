import type { WorkspaceBudgetRpc } from "./types";

/** Worker bindings (see wrangler.jsonc). Owner: coordinator. */
export interface Env {
  DB: D1Database;
  BUDGET: DurableObjectNamespace<WorkspaceBudgetRpc & Rpc.DurableObjectBranded>;
  /** base64 of 32 random bytes (Worker secret). */
  VAULT_KEY: string;
  /** Operator bearer token for /admin/v1 (Worker secret). */
  ADMIN_TOKEN: string;
  /**
   * Optional GitHub token with no scopes. Only raises the rate limit when the
   * gateway fetches GitHub's secret scanning public keys.
   */
  GITHUB_TOKEN?: string;
  /** Upstream base URLs; overridable in tests. */
  OPENAI_BASE_URL?: string;
  ANTHROPIC_BASE_URL?: string;
}

/** Durable Object stub for one workspace's budget. */
export function budgetFor(env: Env, workspaceId: string) {
  return env.BUDGET.get(env.BUDGET.idFromName(`ws:${workspaceId}`));
}
