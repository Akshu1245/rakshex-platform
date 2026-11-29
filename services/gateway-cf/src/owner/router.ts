/**
 * Partner self-serve: /v1/rakshex/workspace/*, authenticated with a workspace
 * OWNER token (`Authorization: Bearer rkxo_...`), never a gateway key.
 *
 * Every route is pinned to the token's own workspace; the workspace id is
 * never read from the URL or body. The handlers are the admin handlers, so
 * validation and behaviour are identical to the operator API.
 *
 * Why a separate token: a gateway key is held by agents and apps. If it could
 * change caps, an agent (or whoever leaked its key) could raise its own cap,
 * and Budget Lock would mean nothing.
 */
import { budgetFor, type Env } from "../env";
import { parseOwnerToken, sha256Hex, verifyGatewaySecret } from "../crypto";
import {
  handleCreateKey,
  handleDeleteCap,
  handleDeleteWebhook,
  handleGetUsage,
  handleGetWorkspace,
  handleListCaps,
  handleListLeaks,
  handlePutCap,
  handlePutProvider,
  handlePutWebhook,
  type AdminDeps,
} from "../admin/handlers";
import { AdminHttpError, errorResponse, jsonResponse } from "../admin/http";
import { sendWorkspaceEvent } from "../webhook";
import { parseProviderParam, validatePathParam } from "../admin/validation";

export const OWNER_PREFIX = "/v1/rakshex/workspace";

// Verified against when the token id is unknown, so lookup misses cost the same.
const DUMMY_HASH = await sha256Hex("rakshex-dummy-owner-secret");

interface OwnerRow {
  id: string;
  workspace_id: string;
  secret_hash: string;
  revoked_at: string | null;
}

/** Returns the owner's workspace id, or null for any invalid token. */
export async function authenticateOwner(
  headers: Headers,
  env: Env,
  ctx: ExecutionContext,
): Promise<string | null> {
  const authz = headers.get("authorization") ?? "";
  if (!/^bearer\s/i.test(authz)) return null;
  const parsed = parseOwnerToken(authz.slice(7));
  if (!parsed) return null;
  const row = await env.DB.prepare(
    "SELECT id, workspace_id, secret_hash, revoked_at FROM owner_tokens WHERE id = ?",
  )
    .bind(parsed.keyId)
    .first<OwnerRow>();
  const ok = await verifyGatewaySecret(parsed.secret, row?.secret_hash ?? DUMMY_HASH);
  if (!row || !ok || row.revoked_at) return null;
  ctx.waitUntil(
    env.DB.prepare("UPDATE owner_tokens SET last_used_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), row.id)
      .run()
      .then(
        () => undefined,
        () => undefined,
      ),
  );
  return row.workspace_id;
}

/** Revoke a gateway key, only if it belongs to this workspace. */
async function revokeOwnKey(workspaceId: string, keyId: string, env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    `UPDATE gateway_keys SET revoked_at = COALESCE(revoked_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      WHERE id = ? AND workspace_id = ? RETURNING id, revoked_at`,
  )
    .bind(keyId, workspaceId)
    .first<{ id: string; revoked_at: string }>();
  if (!row) throw new AdminHttpError(404, "key_not_found");
  return jsonResponse(200, { keyId: row.id, revokedAt: row.revoked_at });
}

type Handler = (
  ws: string,
  m: RegExpExecArray,
  req: Request,
  url: URL,
  env: Env,
  deps: AdminDeps,
) => Promise<Response>;

const ROUTES: { pattern: RegExp; methods: Record<string, Handler> }[] = [
  { pattern: /^$/, methods: { GET: (ws, _m, _r, _u, env) => handleGetWorkspace(ws, env) } },
  {
    pattern: /^\/caps$/,
    methods: {
      GET: (ws, _m, _r, _u, env, deps) => handleListCaps(ws, env, deps),
      PUT: (ws, _m, req, _u, env, deps) => handlePutCap(ws, req, env, deps),
    },
  },
  {
    pattern: /^\/caps\/([^/]+)$/,
    methods: {
      DELETE: (ws, m, _r, _u, env, deps) =>
        handleDeleteCap(ws, validatePathParam(m[1] ?? "", "invalid_cap_id"), env, deps),
    },
  },
  {
    pattern: /^\/keys$/,
    methods: { POST: (ws, _m, req, _u, env) => handleCreateKey(ws, req, env) },
  },
  {
    pattern: /^\/keys\/([^/]+)\/revoke$/,
    methods: {
      POST: (ws, m, _r, _u, env) =>
        revokeOwnKey(ws, validatePathParam(m[1] ?? "", "invalid_key_id"), env),
    },
  },
  {
    pattern: /^\/providers\/([^/]+)$/,
    methods: {
      PUT: (ws, m, req, _u, env) => handlePutProvider(ws, parseProviderParam(m[1] ?? ""), req, env),
    },
  },
  {
    pattern: /^\/webhook$/,
    methods: {
      PUT: (ws, _m, req, _u, env) => handlePutWebhook(ws, req, env),
      DELETE: (ws, _m, _r, _u, env) => handleDeleteWebhook(ws, env),
    },
  },
  {
    // Send one signed test event so the owner can check delivery and signature.
    pattern: /^\/webhook\/test$/,
    methods: {
      POST: async (ws, _m, _r, _u, env) => {
        const row = await env.DB.prepare("SELECT webhook_url FROM workspaces WHERE id = ?")
          .bind(ws)
          .first<{ webhook_url: string | null }>();
        if (!row?.webhook_url) throw new AdminHttpError(400, "webhook_not_configured");
        const delivered = await sendWorkspaceEvent(env, ws, "webhook.test", {
          message: "Test event from RaksHex. Verify x-rakshex-signature with your secret.",
        });
        return jsonResponse(200, { delivered: delivered === 1 });
      },
    },
  },
  {
    pattern: /^\/usage$/,
    methods: { GET: (ws, _m, _r, url, env) => handleGetUsage(ws, url, env) },
  },
  { pattern: /^\/leaks$/, methods: { GET: (ws, _m, _r, _u, env) => handleListLeaks(ws, env) } },
];

export async function handleOwner(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  deps?: AdminDeps,
): Promise<Response> {
  let workspaceId: string | null;
  try {
    workspaceId = await authenticateOwner(request.headers, env, ctx);
  } catch {
    return errorResponse(500, "internal_error");
  }
  if (!workspaceId) return errorResponse(401, "unauthorized");
  const ws = workspaceId;
  const d: AdminDeps = deps ?? { budget: (id) => budgetFor(env, id) };

  const url = new URL(request.url);
  const rest = url.pathname.slice(OWNER_PREFIX.length);
  const method = request.method.toUpperCase();
  try {
    for (const route of ROUTES) {
      const match = route.pattern.exec(rest);
      if (!match) continue;
      const handler = route.methods[method];
      if (!handler) {
        return errorResponse(405, "method_not_allowed", {
          allow: Object.keys(route.methods).join(", "),
        });
      }
      return await handler(ws, match, request, url, env, d);
    }
    return errorResponse(404, "not_found");
  } catch (err) {
    if (err instanceof AdminHttpError) return errorResponse(err.status, err.code, err.headers);
    return errorResponse(500, "internal_error");
  }
}
