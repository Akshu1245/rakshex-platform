import { encryptSecret, generateGatewayKey, generateOwnerToken, randomBase62 } from "../crypto";
import type { Env } from "../env";
import type { Provider, WorkspaceBudgetRpc } from "../types";
import { AdminHttpError, jsonResponse, readJsonObject } from "./http";
import {
  parseCreateKeyBody,
  parseCreateWorkspaceBody,
  parsePutCapBody,
  parsePutProviderBody,
  parsePutWebhookBody,
  parseUsageWindow,
} from "./validation";

export interface AdminDeps {
  budget: (workspaceId: string) => WorkspaceBudgetRpc;
}

interface UsageAggregateRow {
  requests: number;
  allowed_count: number;
  blocked_count: number;
  errored_count: number;
  actual_usd: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
}

interface UsageByModelRow extends UsageAggregateRow {
  model: string;
}

interface UsageByAgentRow extends UsageAggregateRow {
  agent_id: string | null;
}

async function requireWorkspaceExists(env: Env, workspaceId: string): Promise<void> {
  const row = await env.DB.prepare("SELECT id FROM workspaces WHERE id = ?")
    .bind(workspaceId)
    .first<{ id: string }>();
  if (!row) {
    throw new AdminHttpError(404, "workspace_not_found");
  }
}

function formatUsageMetrics(row: UsageAggregateRow | undefined) {
  const input = Number(row?.input_tokens ?? 0);
  const output = Number(row?.output_tokens ?? 0);
  const cacheRead = Number(row?.cache_read_tokens ?? 0);
  const cacheWrite = Number(row?.cache_write_tokens ?? 0);
  return {
    requests: Number(row?.requests ?? 0),
    decisions: {
      allowed: Number(row?.allowed_count ?? 0),
      blocked: Number(row?.blocked_count ?? 0),
      errored: Number(row?.errored_count ?? 0),
    },
    actualUsd: Number(row?.actual_usd ?? 0),
    tokens: {
      input,
      output,
      cacheRead,
      cacheWrite,
      total: input + output + cacheRead + cacheWrite,
    },
  };
}

export async function handleCreateWorkspace(request: Request, env: Env): Promise<Response> {
  const { name } = parseCreateWorkspaceBody(await readJsonObject(request));
  const id = `ws_${randomBase62(16)}`;

  await env.DB.prepare("INSERT INTO workspaces (id, name) VALUES (?, ?)").bind(id, name).run();

  return jsonResponse(201, { id, name });
}

export async function handleGetWorkspace(workspaceId: string, env: Env): Promise<Response> {
  const [wsResult, keysResult, providersResult] = await env.DB.batch([
    env.DB.prepare("SELECT id, name, webhook_url, created_at FROM workspaces WHERE id = ?").bind(
      workspaceId,
    ),
    env.DB.prepare(
      "SELECT id, name, agent_id, created_at, revoked_at, last_used_at FROM gateway_keys WHERE workspace_id = ? ORDER BY created_at ASC, id ASC",
    ).bind(workspaceId),
    env.DB.prepare(
      "SELECT provider, base_url, created_at, rotated_at FROM provider_credentials WHERE workspace_id = ? ORDER BY provider ASC",
    ).bind(workspaceId),
  ]);

  const workspace = wsResult?.results[0];
  if (!workspace) {
    throw new AdminHttpError(404, "workspace_not_found");
  }

  return jsonResponse(200, {
    workspace,
    keys: keysResult?.results ?? [],
    providers: providersResult?.results ?? [],
  });
}

export async function handleCreateKey(
  workspaceId: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const { name, agentId } = parseCreateKeyBody(await readJsonObject(request));
  await requireWorkspaceExists(env, workspaceId);

  const { keyId, rawKey, secretHash } = await generateGatewayKey();
  await env.DB.prepare(
    "INSERT INTO gateway_keys (id, workspace_id, secret_hash, name, agent_id) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(keyId, workspaceId, secretHash, name, agentId)
    .run();

  return jsonResponse(201, { keyId, rawKey, name, agentId });
}

export async function handleRevokeKey(keyId: string, env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    "UPDATE gateway_keys SET revoked_at = COALESCE(revoked_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ? RETURNING id, revoked_at",
  )
    .bind(keyId)
    .first<{ id: string; revoked_at: string }>();

  if (!row) {
    throw new AdminHttpError(404, "key_not_found");
  }

  return jsonResponse(200, { keyId: row.id, revokedAt: row.revoked_at });
}

export async function handlePutProvider(
  workspaceId: string,
  provider: Provider,
  request: Request,
  env: Env,
): Promise<Response> {
  const { apiKey, baseUrl } = parsePutProviderBody(provider, await readJsonObject(request));
  await requireWorkspaceExists(env, workspaceId);

  const secretEnc = await encryptSecret(apiKey, workspaceId, env.VAULT_KEY);
  const row = await env.DB.prepare(
    `INSERT INTO provider_credentials (workspace_id, provider, base_url, secret_enc)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(workspace_id, provider) DO UPDATE SET
       base_url = excluded.base_url,
       secret_enc = excluded.secret_enc,
       rotated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     RETURNING provider, base_url, created_at, rotated_at`,
  )
    .bind(workspaceId, provider, baseUrl, secretEnc)
    .first<{
      provider: Provider;
      base_url: string | null;
      created_at: string;
      rotated_at: string | null;
    }>();

  return jsonResponse(200, row);
}

export async function handlePutWebhook(
  workspaceId: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const { url, secret } = parsePutWebhookBody(await readJsonObject(request));
  await requireWorkspaceExists(env, workspaceId);

  const secretEnc = await encryptSecret(secret, workspaceId, env.VAULT_KEY);
  await env.DB.prepare("UPDATE workspaces SET webhook_url = ?, webhook_secret_enc = ? WHERE id = ?")
    .bind(url, secretEnc, workspaceId)
    .run();

  return jsonResponse(200, { url, configured: true });
}

export async function handleDeleteWebhook(workspaceId: string, env: Env): Promise<Response> {
  await requireWorkspaceExists(env, workspaceId);

  await env.DB.prepare(
    "UPDATE workspaces SET webhook_url = NULL, webhook_secret_enc = NULL WHERE id = ?",
  )
    .bind(workspaceId)
    .run();

  return jsonResponse(200, { url: null, configured: false });
}

export async function handleListCaps(
  workspaceId: string,
  env: Env,
  deps: AdminDeps,
): Promise<Response> {
  await requireWorkspaceExists(env, workspaceId);
  const caps = await deps.budget(workspaceId).listCaps();
  return jsonResponse(200, { caps });
}

export async function handlePutCap(
  workspaceId: string,
  request: Request,
  env: Env,
  deps: AdminDeps,
): Promise<Response> {
  const capInput = parsePutCapBody(await readJsonObject(request));
  await requireWorkspaceExists(env, workspaceId);

  if (capInput.scope === "key") {
    const keyRow = await env.DB.prepare(
      "SELECT id FROM gateway_keys WHERE id = ? AND workspace_id = ?",
    )
      .bind(capInput.scopeId, workspaceId)
      .first<{ id: string }>();
    if (!keyRow) {
      throw new AdminHttpError(400, "key_not_in_workspace");
    }
  }

  const cap = await deps.budget(workspaceId).setCap(capInput);
  return jsonResponse(200, { cap });
}

export async function handleDeleteCap(
  workspaceId: string,
  capId: string,
  env: Env,
  deps: AdminDeps,
): Promise<Response> {
  await requireWorkspaceExists(env, workspaceId);
  const deleted = await deps.budget(workspaceId).deleteCap(capId);
  if (!deleted) {
    throw new AdminHttpError(404, "cap_not_found");
  }
  return jsonResponse(200, { deleted: true, capId });
}

const AUDIT_AGGREGATE_COLS = `
  COUNT(*) AS requests,
  COALESCE(SUM(CASE WHEN decision = 'allowed' THEN 1 ELSE 0 END), 0) AS allowed_count,
  COALESCE(SUM(CASE WHEN decision = 'blocked' THEN 1 ELSE 0 END), 0) AS blocked_count,
  COALESCE(SUM(CASE WHEN decision = 'errored' THEN 1 ELSE 0 END), 0) AS errored_count,
  COALESCE(SUM(actual_usd), 0) AS actual_usd,
  COALESCE(SUM(input_tokens), 0) AS input_tokens,
  COALESCE(SUM(output_tokens), 0) AS output_tokens,
  COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
  COALESCE(SUM(cache_write_tokens), 0) AS cache_write_tokens
`;

export async function handleGetUsage(workspaceId: string, url: URL, env: Env): Promise<Response> {
  const window = parseUsageWindow(url);
  await requireWorkspaceExists(env, workspaceId);

  const [totalsResult, byModelResult, byAgentResult] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${AUDIT_AGGREGATE_COLS}
       FROM audit
       WHERE workspace_id = ? AND created_at >= ? AND created_at < ?`,
    ).bind(workspaceId, window.from, window.to),
    env.DB.prepare(
      `SELECT model, ${AUDIT_AGGREGATE_COLS}
       FROM audit
       WHERE workspace_id = ? AND created_at >= ? AND created_at < ?
       GROUP BY model
       ORDER BY actual_usd DESC, requests DESC, model ASC`,
    ).bind(workspaceId, window.from, window.to),
    env.DB.prepare(
      `SELECT agent_id, ${AUDIT_AGGREGATE_COLS}
       FROM audit
       WHERE workspace_id = ? AND created_at >= ? AND created_at < ?
       GROUP BY agent_id
       ORDER BY actual_usd DESC, requests DESC, agent_id ASC`,
    ).bind(workspaceId, window.from, window.to),
  ]);

  const totalsRow = totalsResult?.results[0] as UsageAggregateRow | undefined;
  const modelRows = (byModelResult?.results ?? []) as UsageByModelRow[];
  const agentRows = (byAgentResult?.results ?? []) as UsageByAgentRow[];

  return jsonResponse(200, {
    workspaceId,
    window,
    totals: formatUsageMetrics(totalsRow),
    byModel: modelRows.map((row) => ({
      model: row.model,
      ...formatUsageMetrics(row),
    })),
    byAgent: agentRows.map((row) => ({
      agentId: row.agent_id,
      ...formatUsageMetrics(row),
    })),
  });
}

interface LeakRow {
  id: number;
  key_id: string;
  reporter: string;
  source: string;
  url: string | null;
  revoked_now: number;
  created_at: string;
}

/** Leaked-key reports for a workspace, newest first (last 200). */
export async function handleListLeaks(workspaceId: string, env: Env): Promise<Response> {
  await requireWorkspaceExists(env, workspaceId);
  const res = await env.DB.prepare(
    `SELECT id, key_id, reporter, source, url, revoked_now, created_at FROM key_leaks
      WHERE workspace_id = ? ORDER BY id DESC LIMIT 200`,
  )
    .bind(workspaceId)
    .all<LeakRow>();
  return jsonResponse(200, {
    leaks: res.results.map((r) => ({
      id: r.id,
      keyId: r.key_id,
      reporter: r.reporter,
      source: r.source,
      url: r.url,
      revokedByThisReport: r.revoked_now === 1,
      reportedAt: r.created_at,
    })),
  });
}

/** Issue a workspace owner token (rkxo_...). Shown once; only its hash is stored. */
export async function handleCreateOwnerToken(
  workspaceId: string,
  request: Request,
  env: Env,
): Promise<Response> {
  const { name } = parseCreateKeyBody(await readJsonObject(request));
  await requireWorkspaceExists(env, workspaceId);
  const { keyId, rawKey, secretHash } = await generateOwnerToken();
  await env.DB.prepare(
    "INSERT INTO owner_tokens (id, workspace_id, secret_hash, name) VALUES (?, ?, ?, ?)",
  )
    .bind(keyId, workspaceId, secretHash, name)
    .run();
  return jsonResponse(201, { tokenId: keyId, rawToken: rawKey, name });
}

export async function handleRevokeOwnerToken(tokenId: string, env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    "UPDATE owner_tokens SET revoked_at = COALESCE(revoked_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ? RETURNING id, revoked_at",
  )
    .bind(tokenId)
    .first<{ id: string; revoked_at: string }>();
  if (!row) throw new AdminHttpError(404, "token_not_found");
  return jsonResponse(200, { tokenId: row.id, revokedAt: row.revoked_at });
}
