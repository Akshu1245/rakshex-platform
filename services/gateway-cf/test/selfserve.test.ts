import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";

const ADMIN = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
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
  return { status: res.status, json: await res.json<any>() };
}

describe("GET /v1/rakshex/budget", () => {
  it("shows only the caps that apply to the calling key", async () => {
    const ws = (await call("POST", "/admin/v1/workspaces", ADMIN, { name: "self-serve" })).json;
    const mine = (
      await call("POST", `/admin/v1/workspaces/${ws.id}/keys`, ADMIN, {
        name: "a",
        agentId: "bot-1",
      })
    ).json;
    const other = (await call("POST", `/admin/v1/workspaces/${ws.id}/keys`, ADMIN, { name: "b" }))
      .json;
    const cap = (b: unknown) => call("PUT", `/admin/v1/workspaces/${ws.id}/caps`, ADMIN, b);
    await cap({ scope: "workspace", scopeId: null, limitUsd: 100 });
    await cap({ scope: "key", scopeId: mine.keyId, limitUsd: 10 });
    await cap({ scope: "key", scopeId: other.keyId, limitUsd: 20 });
    await cap({ scope: "agent", scopeId: "bot-1", limitUsd: 30 });
    await cap({ scope: "agent", scopeId: "bot-2", limitUsd: 40 });

    const r = await call("GET", "/v1/rakshex/budget", { authorization: `Bearer ${mine.rawKey}` });
    expect(r.status).toBe(200);
    expect(r.json.keyId).toBe(mine.keyId);
    expect(r.json.caps.map((c: any) => c.limitUsd).sort((a: number, b: number) => a - b)).toEqual([
      10, 30, 100,
    ]);
    expect(r.json.caps[0]).toMatchObject({ spentUsd: 0, usedPct: 0 });
    expect(r.json.resetsAt).toMatch(/^\d{4}-\d{2}-01T00:00:00.000Z$/);
  });

  it("refuses a missing or revoked key", async () => {
    expect((await call("GET", "/v1/rakshex/budget", {})).status).toBe(401);
    const ws = (await call("POST", "/admin/v1/workspaces", ADMIN, { name: "x" })).json;
    const k = (await call("POST", `/admin/v1/workspaces/${ws.id}/keys`, ADMIN, { name: "k" })).json;
    await call("POST", `/admin/v1/keys/${k.keyId}/revoke`, ADMIN);
    expect(
      (await call("GET", "/v1/rakshex/budget", { authorization: `Bearer ${k.rawKey}` })).status,
    ).toBe(401);
  });
});
