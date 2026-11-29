/**
 * Data retention. Runs daily (wrangler.jsonc triggers.crons).
 * - audit rows (token counts, cost, model, decision): kept 90 days
 * - key_leaks rows: kept 365 days
 * Prompts and replies are never stored, so there is nothing else to purge.
 * Deletes in bounded batches so one run never holds D1 for long.
 */
import type { Env } from "./env";

export const AUDIT_RETENTION_DAYS = 90;
export const LEAK_RETENTION_DAYS = 365;
const BATCH = 5_000;
const MAX_BATCHES = 20;

function cutoff(nowMs: number, days: number): string {
  return new Date(nowMs - days * 86_400_000).toISOString();
}

async function purge(env: Env, table: "audit" | "key_leaks", before: string): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await env.DB.prepare(
      `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE created_at < ? LIMIT ${BATCH})`,
    )
      .bind(before)
      .run();
    const n = r.meta.changes ?? 0;
    total += n;
    if (n < BATCH) break;
  }
  return total;
}

export async function runRetention(
  env: Env,
  nowMs = Date.now(),
): Promise<{ audit: number; keyLeaks: number }> {
  const audit = await purge(env, "audit", cutoff(nowMs, AUDIT_RETENTION_DAYS));
  const keyLeaks = await purge(env, "key_leaks", cutoff(nowMs, LEAK_RETENTION_DAYS));
  console.log(`retention: deleted ${audit} audit rows, ${keyLeaks} leak rows`);
  return { audit, keyLeaks };
}
