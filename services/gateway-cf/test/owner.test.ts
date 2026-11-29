import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";

const ADMIN = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };

async function call(method: string, path: string, auth: string | null, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.authorization = auth;
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://gw.test${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
}

const admin = (m: string, p: string, b?: unknown) => call(m, p, ADMIN.authorization, b);

async function partner(name: string) {
  const ws = (await admin("POST", "/admin/v1/workspaces", { name })).json;
  const key = (await admin("POST", `/admin/v1/workspaces/${ws.id}/keys`, { name: "app" })).json;
  const tok = (await admin("POST", `/admin/v1/workspaces/${ws.id}/owner-tokens`, { name: "owner" }))
    .json;
  return {
    wsId: ws.id as string,
    key,
    owner: `Bearer ${tok.rawToken as string}`,
    tokenId: tok.tokenId as string,
  };
}

const W = "/v1/rakshex/workspace";

describe("owner self-serve", () => {
  it("issues an rkxo_ token once and lets the owner manage caps", async () => {
    const p = await partner("owner-a");
    expect(p.owner).toMatch(/^Bearer rkxo_[0-9A-Za-z]{12}_[0-9A-Za-z]{32}$/);

    const put = await call("PUT", `${W}/caps`, p.owner, {
      scope: "workspace",
      scopeId: null,
      limitUsd: 25,
    });
    expect(put.status).toBe(200);
    const list = await call("GET", `${W}/caps`, p.owner);
    expect(list.json.caps.map((c: any) => c.limitUsd)).toEqual([25]);
    const del = await call("DELETE", `${W}/caps/${put.json.cap.id}`, p.owner);
    expect(del.status).toBe(200);

    const ws = await call("GET", W, p.owner);
    expect(ws.json.workspace.id).toBe(p.wsId);
    expect(ws.text).not.toContain("secret");
  });

  it("creates and revokes its own gateway keys, never another workspace's", async () => {
    const a = await partner("owner-b");
    const b = await partner("owner-c");
    const k = await call("POST", `${W}/keys`, a.owner, { name: "new" });
    expect(k.status).toBe(201);
    expect(k.json.rawKey).toMatch(/^rkx_/);

    expect((await call("POST", `${W}/keys/${b.key.keyId}/revoke`, a.owner)).status).toBe(404);
    const bView = await admin("GET", `/admin/v1/workspaces/${b.wsId}`);
    expect(bView.json.keys[0].revoked_at).toBeNull();

    expect((await call("POST", `${W}/keys/${k.json.keyId}/revoke`, a.owner)).status).toBe(200);
  });

  it("cannot cap a key from another workspace", async () => {
    const a = await partner("owner-d");
    const b = await partner("owner-e");
    const r = await call("PUT", `${W}/caps`, a.owner, {
      scope: "key",
      scopeId: b.key.keyId,
      limitUsd: 1,
    });
    expect(r.status).toBe(400);
  });

  it("stores the provider key without ever returning it", async () => {
    const p = await partner("owner-f");
    const r = await call("PUT", `${W}/providers/openai`, p.owner, {
      apiKey: "sk-test-owner-123456",
    });
    expect(r.status).toBeLessThan(300);
    expect(r.text).not.toContain("sk-test-owner-123456");
    expect((await call("GET", W, p.owner)).text).not.toContain("sk-test-owner-123456");
  });

  it("a gateway key, the admin token, a bad or revoked owner token are all refused", async () => {
    const p = await partner("owner-g");
    expect((await call("GET", `${W}/caps`, `Bearer ${p.key.rawKey}`)).status).toBe(401);
    expect((await call("GET", `${W}/caps`, ADMIN.authorization)).status).toBe(401);
    expect((await call("GET", `${W}/caps`, null)).status).toBe(401);
    expect(
      (await call("GET", `${W}/caps`, `Bearer rkxo_${"A".repeat(12)}_${"B".repeat(32)}`)).status,
    ).toBe(401);

    // A gateway key cannot raise a cap: the core Budget Lock guarantee.
    const raise = await call("PUT", `${W}/caps`, `Bearer ${p.key.rawKey}`, {
      scope: "workspace",
      scopeId: null,
      limitUsd: 1_000_000,
    });
    expect(raise.status).toBe(401);

    expect((await admin("POST", `/admin/v1/owner-tokens/${p.tokenId}/revoke`)).status).toBe(200);
    expect((await call("GET", `${W}/caps`, p.owner)).status).toBe(401);
  });

  it("an owner token is not accepted as a gateway key or an admin token", async () => {
    const p = await partner("owner-h");
    const chat = await call("POST", "/v1/chat/completions", p.owner, {
      model: "gpt-4o-mini",
      messages: [],
    });
    expect(chat.status).toBe(401);
    expect((await call("GET", `/admin/v1/workspaces/${p.wsId}`, p.owner)).status).toBe(401);
  });

  it("ignores any workspace id in the URL or body", async () => {
    const a = await partner("owner-i");
    const b = await partner("owner-j");
    expect((await call("GET", `${W}/${b.wsId}`, a.owner)).status).toBe(404);
    await call("PUT", `${W}/caps`, a.owner, {
      scope: "workspace",
      scopeId: null,
      limitUsd: 7,
      workspaceId: b.wsId,
    });
    const bCaps = await admin("GET", `/admin/v1/workspaces/${b.wsId}/caps`);
    expect(bCaps.json.caps).toEqual([]);
  });
});

describe("owner webhook test event", () => {
  it("400 when no webhook is set; otherwise reports delivery (unreachable host: false)", async () => {
    const p = await partner("owner-hook");
    const none = await call("POST", `${W}/webhook/test`, p.owner);
    expect(none.status).toBe(400);
    expect(none.json.error).toBe("webhook_not_configured");
    const set = await call("PUT", `${W}/webhook`, p.owner, {
      url: "https://hooks.example.invalid/x",
      secret: "hook-secret-0123456789",
    });
    expect(set.status).toBe(200);
    const sent = await call("POST", `${W}/webhook/test`, p.owner);
    expect(sent.status).toBe(200);
    expect(typeof sent.json.delivered).toBe("boolean");
    // A gateway key cannot trigger it.
    expect((await call("POST", `${W}/webhook/test`, `Bearer ${p.key.rawKey}`)).status).toBe(401);
  });
});
