/**
 * Workspace webhooks (budget.threshold, key.leaked). https only, no redirects, 10 s timeout, body
 * signed with HMAC-SHA256 using the workspace's webhook secret.
 */
import type { Env } from "./env";
import { decryptSecret, hmacSha256Hex } from "./crypto";
import { parsePublicHttpsUrl } from "./proxy/hosts";
import type { ThresholdAlert } from "./types";

const WEBHOOK_TIMEOUT_MS = 10_000;

interface WorkspaceHook {
  webhook_url: string | null;
  webhook_secret_enc: string | null;
}

/** Deliver one budget.threshold event per alert. Returns the number delivered (2xx). Never throws. */
export async function sendThresholdAlerts(
  env: Env,
  workspaceId: string,
  alerts: ThresholdAlert[],
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  if (alerts.length === 0) return 0;
  return deliver(
    env,
    workspaceId,
    alerts.map((data) => ({ type: "budget.threshold", data })),
    fetchImpl,
  );
}

/** Deliver one event of any type. Returns 1 if delivered (2xx), else 0. Never throws. */
export function sendWorkspaceEvent(
  env: Env,
  workspaceId: string,
  type: string,
  data: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  return deliver(env, workspaceId, [{ type, data }], fetchImpl);
}

async function deliver(
  env: Env,
  workspaceId: string,
  events: { type: string; data: unknown }[],
  fetchImpl: typeof fetch,
): Promise<number> {
  let delivered = 0;
  try {
    const ws = await env.DB.prepare(
      "SELECT webhook_url, webhook_secret_enc FROM workspaces WHERE id = ?",
    )
      .bind(workspaceId)
      .first<WorkspaceHook>();
    if (!ws?.webhook_url) return 0;
    const url = parsePublicHttpsUrl(ws.webhook_url);
    if (!url) {
      console.error("webhook skipped: url is not public https", workspaceId);
      return 0;
    }
    if (!ws.webhook_secret_enc) {
      console.error("webhook skipped: no secret configured", workspaceId);
      return 0;
    }
    const secret = await decryptSecret(ws.webhook_secret_enc, workspaceId, env.VAULT_KEY);

    for (const event of events) {
      try {
        const body = JSON.stringify({
          type: event.type,
          workspaceId,
          createdAt: new Date().toISOString(),
          data: event.data,
        });
        const signature = await hmacSha256Hex(secret, body);
        const res = await fetchImpl(url.toString(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": "Rakshex-Gateway/1.0",
            "x-rakshex-signature": `sha256=${signature}`,
          },
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        });
        if (res.status >= 200 && res.status < 300) delivered++;
        else console.error("webhook delivery failed, status", res.status);
      } catch (err) {
        console.error("webhook delivery failed", err instanceof Error ? err.name : "error");
      }
    }
  } catch (err) {
    console.error("webhook setup failed", err instanceof Error ? err.name : "error");
  }
  return delivered;
}
