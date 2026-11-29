import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { handleAdmin, type AdminDeps } from "../src/admin/router";
import { decryptSecret, parseGatewayKey, verifyGatewaySecret } from "../src/crypto";
import worker from "../src/index";
import type { Cap, CapInput, WorkspaceBudgetRpc } from "../src/types";

const ADMIN_AUTH = `Bearer ${env.ADMIN_TOKEN}`;

class FakeWorkspaceBudget implements WorkspaceBudgetRpc {
  public caps = new Map<string, Cap>();
  private seq = 0;

  async reserve(): Promise<never> {
    throw new Error("not used in admin tests");
  }

  async settle(): Promise<never> {
    throw new Error("not used in admin tests");
  }

  async setCap(input: CapInput): Promise<Cap> {
    const existing = Array.from(this.caps.values()).find(
      (c) => c.scope === input.scope && c.scopeId === input.scopeId,
    );
    const id = existing?.id ?? `cap_${++this.seq}`;
    const cap: Cap = {
      id,
      scope: input.scope,
      scopeId: input.scopeId,
      limitUsd: input.limitUsd,
      warnPct: input.warnPct ?? 80,
      period: new Date().toISOString().slice(0, 7),
      spentUsd: existing?.spentUsd ?? 0,
      alertedPct: existing?.alertedPct ?? 0,
    };
    this.caps.set(id, cap);
    return cap;
  }

  async deleteCap(capId: string): Promise<boolean> {
    return this.caps.delete(capId);
  }

  async listCaps(): Promise<Cap[]> {
    return Array.from(this.caps.values());
  }
}

function makeDeps(): { deps: AdminDeps; budgets: Map<string, FakeWorkspaceBudget> } {
  const budgets = new Map<string, FakeWorkspaceBudget>();
  return {
    budgets,
    deps: {
      budget: (workspaceId: string) => {
        let b = budgets.get(workspaceId);
        if (!b) {
          b = new FakeWorkspaceBudget();
          budgets.set(workspaceId, b);
        }
        return b;
      },
    },
  };
}

const dummyCtx = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
} as unknown as ExecutionContext;

function adminReq(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    rawBody?: BodyInit | null;
    headers?: Record<string, string>;
    auth?: string | null;
  } = {},
): Request {
  const headers = new Headers(init.headers);
  if (init.auth !== null) {
    headers.set("authorization", init.auth ?? ADMIN_AUTH);
  }
  let body: BodyInit | undefined;
  if (init.rawBody !== undefined) {
    body = init.rawBody ?? undefined;
  } else if (init.body !== undefined) {
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    body = JSON.stringify(init.body);
  }
  return new Request(`https://gateway.test${path}`, {
    method: init.method ?? "GET",
    headers,
    body,
  });
}

async function callAdmin(req: Request, deps?: AdminDeps): Promise<Response> {
  return handleAdmin(req, env, dummyCtx, deps);
}

async function jsonOf<T = Record<string, unknown>>(res: Response): Promise<T> {
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()) as T;
}

async function createWorkspace(name = "Acme AI"): Promise<string> {
  const res = await callAdmin(adminReq("/admin/v1/workspaces", { method: "POST", body: { name } }));
  expect(res.status).toBe(201);
  const data = await jsonOf<{ id: string; name: string }>(res);
  return data.id;
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM audit"),
    env.DB.prepare("DELETE FROM provider_credentials"),
    env.DB.prepare("DELETE FROM gateway_keys"),
    env.DB.prepare("DELETE FROM workspaces"),
  ]);
});

describe("admin auth, routing, and body limits", () => {
  it("rejects missing, malformed, and wrong bearer tokens with 401 and no details", async () => {
    const missing = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", auth: null, body: { name: "x" } }),
    );
    expect(missing.status).toBe(401);
    expect(await jsonOf(missing)).toEqual({ error: "unauthorized" });

    const nonBearer = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", auth: "Basic abc", body: { name: "x" } }),
    );
    expect(nonBearer.status).toBe(401);
    expect(await jsonOf(nonBearer)).toEqual({ error: "unauthorized" });

    const emptyBearer = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", auth: "Bearer ", body: { name: "x" } }),
    );
    expect(emptyBearer.status).toBe(401);

    const sameLengthWrong = `${env.ADMIN_TOKEN.slice(0, -1)}${env.ADMIN_TOKEN.endsWith("x") ? "y" : "x"}`;
    const wrong = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        auth: `Bearer ${sameLengthWrong}`,
        body: { name: "x" },
      }),
    );
    expect(wrong.status).toBe(401);
    expect(await jsonOf(wrong)).toEqual({ error: "unauthorized" });

    // Unauthenticated call to unknown route still returns 401
    const unknownUnauth = await callAdmin(adminReq("/admin/v1/unknown", { auth: null }));
    expect(unknownUnauth.status).toBe(401);
  });

  it("routes through src/index.ts and returns 404 for unknown routes and 405 for wrong methods", async () => {
    const viaWorker = await worker.fetch(
      adminReq("/admin/v1/workspaces", { method: "POST", body: { name: "Via Worker" } }),
      env,
      dummyCtx,
    );
    expect(viaWorker.status).toBe(201);

    const unknown = await callAdmin(adminReq("/admin/v1/does-not-exist"));
    expect(unknown.status).toBe(404);

    const wrongMethodCollection = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "GET" }),
    );
    expect(wrongMethodCollection.status).toBe(405);
    expect(wrongMethodCollection.headers.get("allow")).toBe("POST");

    const wrongMethodItem = await callAdmin(
      adminReq("/admin/v1/workspaces/ws_123", { method: "POST", body: {} }),
    );
    expect(wrongMethodItem.status).toBe(405);
    expect(wrongMethodItem.headers.get("allow")).toBe("GET");
  });

  it("rejects non-JSON, non-object JSON, and bodies over 64 KB", async () => {
    const formRes = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        rawBody: "name=test",
      }),
    );
    expect(formRes.status).toBe(400);

    const badJson = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        rawBody: "{not valid json",
      }),
    );
    expect(badJson.status).toBe(400);

    const arrayBody = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        body: ["not", "an", "object"],
      }),
    );
    expect(arrayBody.status).toBe(400);

    const oversized = JSON.stringify({ name: "a".repeat(65 * 1024) });
    const tooLargeRes = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        rawBody: oversized,
      }),
    );
    expect(tooLargeRes.status).toBe(400);
    expect(await jsonOf(tooLargeRes)).toEqual({ error: "body_too_large" });

    // Streamed body without content-length header exceeding 64 KB
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"name":"'));
        controller.enqueue(new Uint8Array(64 * 1024).fill(97));
        controller.enqueue(new TextEncoder().encode('"}'));
        controller.close();
      },
    });
    const streamedTooLarge = await callAdmin(
      adminReq("/admin/v1/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        rawBody: stream,
      }),
    );
    expect(streamedTooLarge.status).toBe(400);
    expect(await jsonOf(streamedTooLarge)).toEqual({ error: "body_too_large" });
  });
});

describe("workspaces, keys, and revocation", () => {
  it("creates and reads workspaces without exposing secrets", async () => {
    const createRes = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", body: { name: "  Alpha Org  " } }),
    );
    expect(createRes.status).toBe(201);
    const created = await jsonOf<{ id: string; name: string }>(createRes);
    expect(created.id).toMatch(/^ws_[0-9A-Za-z]{16}$/);
    expect(created.name).toBe("Alpha Org");

    const badName = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", body: { name: "   " } }),
    );
    expect(badName.status).toBe(400);

    const longName = await callAdmin(
      adminReq("/admin/v1/workspaces", { method: "POST", body: { name: "a".repeat(129) } }),
    );
    expect(longName.status).toBe(400);

    const missingWs = await callAdmin(adminReq("/admin/v1/workspaces/ws_doesnotexist1234"));
    expect(missingWs.status).toBe(404);
  });

  it("creates keys, stores only secret_hash, and revokes idempotently", async () => {
    const wsId = await createWorkspace();

    const missingWsKey = await callAdmin(
      adminReq("/admin/v1/workspaces/ws_missing12345678/keys", {
        method: "POST",
        body: { name: "k1" },
      }),
    );
    expect(missingWsKey.status).toBe(404);

    const badAgent = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/keys`, {
        method: "POST",
        body: { name: "k1", agentId: "   " },
      }),
    );
    expect(badAgent.status).toBe(400);

    const keyRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/keys`, {
        method: "POST",
        body: { name: "ci-runner", agentId: "agent-deploy" },
      }),
    );
    expect(keyRes.status).toBe(201);
    const keyData = await jsonOf<{
      keyId: string;
      rawKey: string;
      name: string;
      agentId: string | null;
    }>(keyRes);
    expect(keyData.name).toBe("ci-runner");
    expect(keyData.agentId).toBe("agent-deploy");

    const parsed = parseGatewayKey(keyData.rawKey);
    expect(parsed).not.toBeNull();
    expect(parsed!.keyId).toBe(keyData.keyId);

    const dbRow = await env.DB.prepare(
      "SELECT id, secret_hash, revoked_at FROM gateway_keys WHERE id = ?",
    )
      .bind(keyData.keyId)
      .first<{ id: string; secret_hash: string; revoked_at: string | null }>();
    expect(dbRow).not.toBeNull();
    expect(await verifyGatewaySecret(parsed!.secret, dbRow!.secret_hash)).toBe(true);
    expect(dbRow!.revoked_at).toBeNull();

    // Workspace GET never leaks secret_hash
    const getWsRes = await callAdmin(adminReq(`/admin/v1/workspaces/${wsId}`));
    expect(getWsRes.status).toBe(200);
    const wsRawText = await getWsRes.text();
    expect(wsRawText).not.toContain(dbRow!.secret_hash);
    expect(wsRawText).not.toContain("secret_hash");
    const wsPayload = JSON.parse(wsRawText) as {
      workspace: { id: string; name: string };
      keys: Array<{ id: string; name: string; agent_id: string | null; revoked_at: string | null }>;
      providers: unknown[];
    };
    expect(wsPayload.keys).toHaveLength(1);
    expect(wsPayload.keys[0]?.id).toBe(keyData.keyId);
    expect(wsPayload.keys[0]?.revoked_at).toBeNull();

    // Revoke is idempotent and preserves first revoked_at
    const revoke1 = await callAdmin(
      adminReq(`/admin/v1/keys/${keyData.keyId}/revoke`, { method: "POST" }),
    );
    expect(revoke1.status).toBe(200);
    const r1 = await jsonOf<{ keyId: string; revokedAt: string }>(revoke1);
    expect(r1.keyId).toBe(keyData.keyId);
    expect(r1.revokedAt).toBeTruthy();

    const revoke2 = await callAdmin(
      adminReq(`/admin/v1/keys/${keyData.keyId}/revoke`, { method: "POST" }),
    );
    expect(revoke2.status).toBe(200);
    const r2 = await jsonOf<{ keyId: string; revokedAt: string }>(revoke2);
    expect(r2.revokedAt).toBe(r1.revokedAt);

    const revokeMissing = await callAdmin(
      adminReq("/admin/v1/keys/nonexistent1/revoke", { method: "POST" }),
    );
    expect(revokeMissing.status).toBe(404);
  });
});

describe("providers, SSRF protection, and webhooks", () => {
  it("encrypts and rotates provider credentials without ever returning secrets", async () => {
    const wsId = await createWorkspace();
    const rawOpenAiKey = "sk-proj-super-secret-openai-value-1";
    const rotatedKey = "sk-proj-rotated-secret-openai-value-2";

    const put1 = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/providers/openai`, {
        method: "PUT",
        body: { apiKey: rawOpenAiKey },
      }),
    );
    expect(put1.status).toBe(200);
    const put1Text = await put1.text();
    expect(put1Text).not.toContain(rawOpenAiKey);
    expect(put1Text).not.toContain("secret_enc");
    const put1Json = JSON.parse(put1Text) as {
      provider: string;
      base_url: string | null;
      created_at: string;
      rotated_at: string | null;
    };
    expect(put1Json.provider).toBe("openai");
    expect(put1Json.base_url).toBeNull();
    expect(put1Json.rotated_at).toBeNull();

    const dbRow1 = await env.DB.prepare(
      "SELECT secret_enc, rotated_at FROM provider_credentials WHERE workspace_id = ? AND provider = 'openai'",
    )
      .bind(wsId)
      .first<{ secret_enc: string; rotated_at: string | null }>();
    expect(dbRow1).not.toBeNull();
    expect(await decryptSecret(dbRow1!.secret_enc, wsId, env.VAULT_KEY)).toBe(rawOpenAiKey);

    // Rotate key
    const put2 = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/providers/openai`, {
        method: "PUT",
        body: { apiKey: rotatedKey },
      }),
    );
    expect(put2.status).toBe(200);
    const put2Text = await put2.text();
    expect(put2Text).not.toContain(rotatedKey);
    expect(put2Text).not.toContain("secret_enc");
    const put2Json = JSON.parse(put2Text) as { rotated_at: string | null };
    expect(put2Json.rotated_at).not.toBeNull();

    const dbRow2 = await env.DB.prepare(
      "SELECT secret_enc FROM provider_credentials WHERE workspace_id = ? AND provider = 'openai'",
    )
      .bind(wsId)
      .first<{ secret_enc: string }>();
    expect(await decryptSecret(dbRow2!.secret_enc, wsId, env.VAULT_KEY)).toBe(rotatedKey);

    // Reject baseUrl for openai and anthropic
    for (const p of ["openai", "anthropic"] as const) {
      const bad = await callAdmin(
        adminReq(`/admin/v1/workspaces/${wsId}/providers/${p}`, {
          method: "PUT",
          body: { apiKey: "sk-1234", baseUrl: "https://llm.example.com/v1" },
        }),
      );
      expect(bad.status).toBe(400);
    }

    // Reject unknown provider
    const badProvider = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/providers/bedrock`, {
        method: "PUT",
        body: { apiKey: "sk-1234" },
      }),
    );
    expect(badProvider.status).toBe(400);

    // openai_compatible succeeds with valid public https URL
    const compatOk = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/providers/openai_compatible`, {
        method: "PUT",
        body: { apiKey: "sk-compat-secret", baseUrl: "https://llm.example.com/v1" },
      }),
    );
    expect(compatOk.status).toBe(200);
    const compatText = await compatOk.text();
    expect(compatText).not.toContain("sk-compat-secret");

    // GET workspace shows configured providers without secret_enc
    const getWs = await callAdmin(adminReq(`/admin/v1/workspaces/${wsId}`));
    const getWsText = await getWs.text();
    expect(getWsText).not.toContain(rawOpenAiKey);
    expect(getWsText).not.toContain(rotatedKey);
    expect(getWsText).not.toContain("sk-compat-secret");
    expect(getWsText).not.toContain("secret_enc");
    expect(getWsText).not.toContain(dbRow2!.secret_enc);
    const parsedWs = JSON.parse(getWsText) as {
      providers: Array<{ provider: string; base_url: string | null }>;
    };
    expect(parsedWs.providers).toHaveLength(2);
  });

  it("rejects SSRF-ish base URLs for openai_compatible", async () => {
    const wsId = await createWorkspace();

    const missingBaseUrl = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/providers/openai_compatible`, {
        method: "PUT",
        body: { apiKey: "sk-compat" },
      }),
    );
    expect(missingBaseUrl.status).toBe(400);

    const blockedUrls = [
      "http://llm.example.com/v1",
      "https://localhost/v1",
      "https://localhost:8443/v1",
      "https://sub.localhost/v1",
      "https://127.0.0.1/v1",
      "https://10.0.0.1/v1",
      "https://10.255.255.254/v1",
      "https://172.16.0.1/v1",
      "https://192.168.1.10/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://[fe80::1]/v1",
      "https://2130706433/v1",
      "https://0x7f000001/v1",
      "https://metadata.google.internal/computeMetadata/v1",
      "https://internal-service/v1",
      "https://service.local/v1",
      "https://user:pass@llm.example.com/v1",
      "https://llm.example.com/v1#fragment",
    ];

    for (const baseUrl of blockedUrls) {
      const res = await callAdmin(
        adminReq(`/admin/v1/workspaces/${wsId}/providers/openai_compatible`, {
          method: "PUT",
          body: { apiKey: "sk-compat", baseUrl },
        }),
      );
      expect(res.status, `expected 400 for ${baseUrl}`).toBe(400);
    }
  });

  it("sets and deletes encrypted workspace webhooks without exposing the secret", async () => {
    const wsId = await createWorkspace();
    const webhookSecret = "whsec-0123456789abcdef0123456789";

    const shortSecret = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/webhook`, {
        method: "PUT",
        body: { url: "https://hooks.example.com/budget", secret: "too-short" },
      }),
    );
    expect(shortSecret.status).toBe(400);

    const longSecret = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/webhook`, {
        method: "PUT",
        body: { url: "https://hooks.example.com/budget", secret: "x".repeat(129) },
      }),
    );
    expect(longSecret.status).toBe(400);

    const missingWsWebhook = await callAdmin(
      adminReq("/admin/v1/workspaces/ws_missing12345678/webhook", {
        method: "PUT",
        body: { url: "https://hooks.example.com/budget", secret: webhookSecret },
      }),
    );
    expect(missingWsWebhook.status).toBe(404);

    const badUrl = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/webhook`, {
        method: "PUT",
        body: { url: "http://hooks.example.com/budget", secret: webhookSecret },
      }),
    );
    expect(badUrl.status).toBe(400);

    const putRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/webhook`, {
        method: "PUT",
        body: { url: "https://hooks.example.com/budget", secret: webhookSecret },
      }),
    );
    expect(putRes.status).toBe(200);
    const putText = await putRes.text();
    expect(putText).not.toContain(webhookSecret);
    expect(putText).not.toContain("webhook_secret_enc");

    const dbRow = await env.DB.prepare(
      "SELECT webhook_url, webhook_secret_enc FROM workspaces WHERE id = ?",
    )
      .bind(wsId)
      .first<{ webhook_url: string | null; webhook_secret_enc: string | null }>();
    expect(dbRow?.webhook_url).toBe("https://hooks.example.com/budget");
    expect(await decryptSecret(dbRow!.webhook_secret_enc!, wsId, env.VAULT_KEY)).toBe(
      webhookSecret,
    );

    const getWs = await callAdmin(adminReq(`/admin/v1/workspaces/${wsId}`));
    const getWsText = await getWs.text();
    expect(getWsText).not.toContain(webhookSecret);
    expect(getWsText).not.toContain("webhook_secret_enc");

    const delRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsId}/webhook`, { method: "DELETE" }),
    );
    expect(delRes.status).toBe(200);
    expect(await jsonOf(delRes)).toEqual({ url: null, configured: false });

    const cleared = await env.DB.prepare(
      "SELECT webhook_url, webhook_secret_enc FROM workspaces WHERE id = ?",
    )
      .bind(wsId)
      .first<{ webhook_url: string | null; webhook_secret_enc: string | null }>();
    expect(cleared).toEqual({ webhook_url: null, webhook_secret_enc: null });
  });
});

describe("caps delegation and validation", () => {
  it("delegates list, set, and delete caps to budget dependency and validates inputs", async () => {
    const wsA = await createWorkspace("Workspace A");
    const wsB = await createWorkspace("Workspace B");
    const { deps } = makeDeps();

    // Create a key in wsA and another in wsB
    const keyARes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/keys`, { method: "POST", body: { name: "key-a" } }),
    );
    const { keyId: keyA } = await jsonOf<{ keyId: string }>(keyARes);

    const keyBRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsB}/keys`, { method: "POST", body: { name: "key-b" } }),
    );
    const { keyId: keyB } = await jsonOf<{ keyId: string }>(keyBRes);

    // Happy path: workspace, agent, key caps
    const wsCapRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps`, {
        method: "PUT",
        body: { scope: "workspace", scopeId: null, limitUsd: 500, warnPct: 75 },
      }),
      deps,
    );
    expect(wsCapRes.status).toBe(200);
    const wsCap = (await jsonOf<{ cap: Cap }>(wsCapRes)).cap;
    expect(wsCap.scope).toBe("workspace");
    expect(wsCap.scopeId).toBeNull();
    expect(wsCap.limitUsd).toBe(500);
    expect(wsCap.warnPct).toBe(75);

    const agentCapRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps`, {
        method: "PUT",
        body: { scope: "agent", scopeId: "planner", limitUsd: 100 },
      }),
      deps,
    );
    expect(agentCapRes.status).toBe(200);

    const keyCapRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps`, {
        method: "PUT",
        body: { scope: "key", scopeId: keyA, limitUsd: 1_000_000, warnPct: 100 },
      }),
      deps,
    );
    expect(keyCapRes.status).toBe(200);

    const minWarnRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps`, {
        method: "PUT",
        body: { scope: "agent", scopeId: "planner", limitUsd: 100, warnPct: 1 },
      }),
      deps,
    );
    expect(minWarnRes.status).toBe(200);

    const missingWsCap = await callAdmin(
      adminReq("/admin/v1/workspaces/ws_missing12345678/caps"),
      deps,
    );
    expect(missingWsCap.status).toBe(404);

    // List caps
    const listRes = await callAdmin(adminReq(`/admin/v1/workspaces/${wsA}/caps`), deps);
    expect(listRes.status).toBe(200);
    const listData = await jsonOf<{ caps: Cap[] }>(listRes);
    expect(listData.caps).toHaveLength(3);

    // Reject key-scope cap for another workspace's key
    const crossWsKeyCap = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps`, {
        method: "PUT",
        body: { scope: "key", scopeId: keyB, limitUsd: 10 },
      }),
      deps,
    );
    expect(crossWsKeyCap.status).toBe(400);
    expect(await jsonOf(crossWsKeyCap)).toEqual({ error: "key_not_in_workspace" });

    // Validation errors
    const invalidBodies = [
      { scope: "workspace", scopeId: "not-null", limitUsd: 10 },
      { scope: "agent", scopeId: null, limitUsd: 10 },
      { scope: "agent", scopeId: "  ", limitUsd: 10 },
      { scope: "key", scopeId: "missingkey12", limitUsd: 10 },
      { scope: "workspace", scopeId: null, limitUsd: 0 },
      { scope: "workspace", scopeId: null, limitUsd: -1 },
      { scope: "workspace", scopeId: null, limitUsd: 1_000_001 },
      { scope: "workspace", scopeId: null, limitUsd: 10, warnPct: 0 },
      { scope: "workspace", scopeId: null, limitUsd: 10, warnPct: 101 },
      { scope: "workspace", scopeId: null, limitUsd: 10, warnPct: 50.5 },
      { scope: "invalid", scopeId: null, limitUsd: 10 },
    ];
    for (const body of invalidBodies) {
      const res = await callAdmin(
        adminReq(`/admin/v1/workspaces/${wsA}/caps`, { method: "PUT", body }),
        deps,
      );
      expect(res.status).toBe(400);
    }

    // Delete cap
    const delRes = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps/${wsCap.id}`, { method: "DELETE" }),
      deps,
    );
    expect(delRes.status).toBe(200);

    const delMissing = await callAdmin(
      adminReq(`/admin/v1/workspaces/${wsA}/caps/${wsCap.id}`, { method: "DELETE" }),
      deps,
    );
    expect(delMissing.status).toBe(404);
  });
});

describe("usage aggregation and parameter binding", () => {
  it("aggregates audit rows for default UTC month, custom range, and quote-containing model names", async () => {
    const wsId = await createWorkspace("Usage Org");
    const otherWs = await createWorkspace("Other Org");

    const now = new Date();
    const inCurrentMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 12, 0, 0),
    ).toISOString();
    const prevMonth = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12, 0, 0),
    ).toISOString();

    const evilModel = "gpt-4o' OR '1'='1";

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        wsId,
        "req_1",
        "key123456789",
        "agent-a",
        "openai",
        "gpt-4o",
        "allowed",
        1.25,
        100,
        50,
        20,
        0,
        inCurrentMonth,
      ),
      env.DB.prepare(
        `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        wsId,
        "req_2",
        "key123456789",
        "agent-a",
        "openai",
        evilModel,
        "allowed",
        0.75,
        40,
        10,
        0,
        0,
        inCurrentMonth,
      ),
      env.DB.prepare(
        `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        wsId,
        "req_3",
        "key123456789",
        null,
        "anthropic",
        "claude-sonnet",
        "blocked",
        0,
        0,
        0,
        0,
        0,
        inCurrentMonth,
      ),
      env.DB.prepare(
        `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        wsId,
        "req_4",
        "key123456789",
        "agent-b",
        "openai",
        "gpt-4o",
        "errored",
        0.1,
        10,
        0,
        0,
        5,
        prevMonth,
      ),
      // Different workspace row inside current month must be excluded
      env.DB.prepare(
        `INSERT INTO audit (workspace_id, request_id, key_id, agent_id, provider, model, decision, actual_usd, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        otherWs,
        "req_5",
        "key999999999",
        "agent-x",
        "openai",
        "gpt-4o",
        "allowed",
        99.0,
        999,
        999,
        0,
        0,
        inCurrentMonth,
      ),
    ]);

    // Default window = current UTC month (excludes prevMonth and otherWs)
    const defaultRes = await callAdmin(adminReq(`/admin/v1/workspaces/${wsId}/usage`));
    expect(defaultRes.status).toBe(200);
    const defaultUsage = await jsonOf<{
      totals: {
        requests: number;
        decisions: { allowed: number; blocked: number; errored: number };
        actualUsd: number;
        tokens: {
          input: number;
          output: number;
          cacheRead: number;
          cacheWrite: number;
          total: number;
        };
      };
      byModel: Array<{ model: string; requests: number; actualUsd: number }>;
      byAgent: Array<{ agentId: string | null; requests: number; actualUsd: number }>;
    }>(defaultRes);

    expect(defaultUsage.totals.requests).toBe(3);
    expect(defaultUsage.totals.decisions).toEqual({ allowed: 2, blocked: 1, errored: 0 });
    expect(defaultUsage.totals.actualUsd).toBeCloseTo(2.0);
    expect(defaultUsage.totals.tokens).toEqual({
      input: 140,
      output: 60,
      cacheRead: 20,
      cacheWrite: 0,
      total: 220,
    });
    expect(defaultUsage.byModel.find((m) => m.model === evilModel)).toMatchObject({
      model: evilModel,
      requests: 1,
      actualUsd: 0.75,
    });
    expect(defaultUsage.byAgent).toHaveLength(2);

    // Explicit window covering both months
    const fromIso = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    ).toISOString();
    const toIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
    const wideRes = await callAdmin(
      adminReq(
        `/admin/v1/workspaces/${wsId}/usage?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      ),
    );
    expect(wideRes.status).toBe(200);
    const wideUsage = await jsonOf<{
      totals: {
        requests: number;
        decisions: { allowed: number; blocked: number; errored: number };
        actualUsd: number;
      };
    }>(wideRes);
    expect(wideUsage.totals.requests).toBe(4);
    expect(wideUsage.totals.decisions).toEqual({ allowed: 2, blocked: 1, errored: 1 });
    expect(wideUsage.totals.actualUsd).toBeCloseTo(2.1);

    const emptyUsageWs = await createWorkspace("Empty Usage");
    const emptyUsageRes = await callAdmin(adminReq(`/admin/v1/workspaces/${emptyUsageWs}/usage`));
    expect(emptyUsageRes.status).toBe(200);
    expect(await jsonOf(emptyUsageRes)).toMatchObject({
      workspaceId: emptyUsageWs,
      totals: {
        requests: 0,
        decisions: { allowed: 0, blocked: 0, errored: 0 },
        actualUsd: 0,
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      byModel: [],
      byAgent: [],
    });

    const missingUsage = await callAdmin(adminReq("/admin/v1/workspaces/ws_missing12345678/usage"));
    expect(missingUsage.status).toBe(404);

    // Bad query parameters
    const badDate = await callAdmin(adminReq(`/admin/v1/workspaces/${wsId}/usage?from=2026-02-31`));
    expect(badDate.status).toBe(400);

    const reversedRange = await callAdmin(
      adminReq(
        `/admin/v1/workspaces/${wsId}/usage?from=2026-11-10T00:00:00Z&to=2026-11-01T00:00:00Z`,
      ),
    );
    expect(reversedRange.status).toBe(400);
  });
});
