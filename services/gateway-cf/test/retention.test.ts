import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { AUDIT_RETENTION_DAYS, runRetention } from "../src/retention";

async function addAudit(ws: string, createdAt: string) {
  await env.DB.prepare(
    "INSERT INTO audit (workspace_id, request_id, key_id, provider, model, decision, created_at) VALUES (?, ?, 'k', 'openai', 'm', 'allowed', ?)",
  )
    .bind(ws, crypto.randomUUID(), createdAt)
    .run();
}

describe("retention", () => {
  it(`deletes audit rows older than ${AUDIT_RETENTION_DAYS} days and keeps newer ones`, async () => {
    const now = Date.parse("2027-06-01T00:00:00.000Z");
    const ws = `ws_ret_${Date.now()}`;
    await addAudit(ws, "2027-02-01T00:00:00.000Z"); // 120 days old
    await addAudit(ws, "2027-03-01T00:00:00.000Z"); // 92 days old
    await addAudit(ws, "2027-03-10T00:00:00.000Z"); // 83 days old
    await addAudit(ws, "2027-05-31T00:00:00.000Z"); // 1 day old
    const r = await runRetention(env, now);
    expect(r.audit).toBeGreaterThanOrEqual(2);
    const left = await env.DB.prepare(
      "SELECT created_at FROM audit WHERE workspace_id = ? ORDER BY created_at",
    )
      .bind(ws)
      .all<{ created_at: string }>();
    expect(left.results.map((x) => x.created_at)).toEqual([
      "2027-03-10T00:00:00.000Z",
      "2027-05-31T00:00:00.000Z",
    ]);
  });
});
