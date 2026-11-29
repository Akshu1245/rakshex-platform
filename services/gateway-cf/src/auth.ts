/**
 * Gateway key authentication. Accepts `Authorization: Bearer rkx_...` and
 * `x-api-key: rkx_...` (Anthropic clients). Unknown, malformed and revoked
 * keys all return null, so callers cannot tell them apart.
 */
import type { Env } from "./env";
import { parseGatewayKey, sha256Hex, verifyGatewaySecret } from "./crypto";
import type { AuthContext, GatewayKeyRow, Provider } from "./types";

export function extractKey(headers: Headers): string | null {
  const authz = headers.get("authorization");
  if (authz && /^bearer\s/i.test(authz)) {
    const token = authz.slice(7).trim();
    if (token) return token;
  }
  const apiKey = headers.get("x-api-key")?.trim();
  return apiKey || null;
}

// Verified against when the key id is unknown, so lookup misses cost the same.
const DUMMY_HASH = await sha256Hex("rakshex-dummy-secret");

export interface StoredCredential {
  base_url: string | null;
  secret_enc: string;
}

export interface AuthResult extends AuthContext {
  /**
   * Present only when `authenticate` was given a provider: that workspace's
   * stored credential for it, or null if none is configured. Fetched in the
   * same D1 query as the key, so the request path pays one database round trip
   * instead of two (measured: ~165 ms each from India).
   */
  credential?: StoredCredential | null;
}

type KeyWithCredentialRow = GatewayKeyRow & {
  cred_base_url: string | null;
  cred_secret_enc: string | null;
};

/** Returns the auth context, or null for any invalid key. Throws only on D1 failure. */
export async function authenticate(
  headers: Headers,
  env: Env,
  ctx: ExecutionContext,
  provider?: Provider,
): Promise<AuthResult | null> {
  const raw = extractKey(headers);
  if (!raw) return null;
  const parsed = parseGatewayKey(raw);
  if (!parsed) return null;

  const row = provider
    ? await env.DB.prepare(
        `SELECT k.id, k.workspace_id, k.secret_hash, k.name, k.agent_id, k.revoked_at,
                c.base_url AS cred_base_url, c.secret_enc AS cred_secret_enc
           FROM gateway_keys k
           LEFT JOIN provider_credentials c ON c.workspace_id = k.workspace_id AND c.provider = ?
          WHERE k.id = ?`,
      )
        .bind(provider, parsed.keyId)
        .first<KeyWithCredentialRow>()
    : await env.DB.prepare(
        "SELECT id, workspace_id, secret_hash, name, agent_id, revoked_at FROM gateway_keys WHERE id = ?",
      )
        .bind(parsed.keyId)
        .first<KeyWithCredentialRow>();

  const ok = await verifyGatewaySecret(parsed.secret, row?.secret_hash ?? DUMMY_HASH);
  if (!row || !ok || row.revoked_at) return null;

  // Best effort: never delays or fails the request.
  ctx.waitUntil(
    env.DB.prepare("UPDATE gateway_keys SET last_used_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), row.id)
      .run()
      .then(
        () => undefined,
        (err: unknown) =>
          console.error("last_used_at update failed", err instanceof Error ? err.message : "error"),
      ),
  );

  const result: AuthResult = {
    workspaceId: row.workspace_id,
    keyId: row.id,
    boundAgentId: row.agent_id,
  };
  if (provider) {
    result.credential = row.cred_secret_enc
      ? { base_url: row.cred_base_url, secret_enc: row.cred_secret_enc }
      : null;
  }
  return result;
}
