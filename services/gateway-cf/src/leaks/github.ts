/**
 * GitHub secret scanning partner endpoint: POST /leaks/github.
 *
 * GitHub finds a string that matches our gateway key pattern in a public repo,
 * gist, npm package or similar, and posts it here. We:
 *   1. verify GitHub's ECDSA P-256 / SHA-256 signature over the RAW body;
 *   2. for each token that is a real gateway key: revoke it at once, record
 *      the leak (never the token) and send a `key.leaked` webhook;
 *   3. answer with feedback labels keyed by SHA-256 of the token, never the token.
 *
 * Only a GitHub-signed request can revoke a key, and only a valid key.
 * The provider credential stays in the vault, so a leaked gateway key never
 * exposes the customer's OpenAI or Anthropic key.
 */
import type { Env } from "../env";
import { parseGatewayKey, sha256Hex, verifyGatewaySecret } from "../crypto";
import { sendWorkspaceEvent } from "../webhook";
import snapshot from "./github_keys_snapshot.json";

export const GITHUB_KEYS_URL = "https://api.github.com/meta/public_keys/secret_scanning";
export const MAX_BODY_BYTES = 1024 * 1024;
export const MAX_ITEMS = 1000;
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEY_ID_HEADER = "github-public-key-identifier";
const SIG_HEADER = "github-public-key-signature";

export interface GithubPublicKey {
  key_identifier: string;
  key: string;
  is_current?: boolean;
}

export interface LeakDeps {
  /** Returns GitHub's secret scanning public keys. `force` skips the cache. */
  fetchKeys: (force: boolean) => Promise<GithubPublicKey[]>;
  fetchImpl?: typeof fetch;
}

interface LeakItem {
  token: string;
  type: string;
  url: string;
  source: string;
}

export interface LeakFeedback {
  token_hash: string;
  token_type: string;
  label: "true_positive" | "false_positive";
}

let cachedKeys: { at: number; keys: GithubPublicKey[] } | null = null;

/**
 * GitHub's public keys as fetched on `snapshot.fetchedAt`. Used when the live
 * fetch fails: GitHub answers 403 to anonymous requests from Cloudflare's
 * shared egress IPs (seen live on 2026-11-29). These are public keys, so a
 * snapshot is safe; it only goes stale when GitHub rotates. Set GITHUB_TOKEN
 * so live fetches succeed and pick up a rotation.
 */
export const SNAPSHOT_KEYS: GithubPublicKey[] = snapshot.public_keys;

/** Default key source: GitHub's meta API, cached per isolate for an hour. */
export function defaultLeakDeps(env: Env, fetchImpl: typeof fetch = fetch): LeakDeps {
  return {
    async fetchKeys(force) {
      if (!force && cachedKeys && Date.now() - cachedKeys.at < KEYS_TTL_MS) return cachedKeys.keys;
      const headers: Record<string, string> = {
        accept: "application/vnd.github+json",
        "user-agent": "Rakshex-Gateway/1.0",
      };
      if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
      try {
        const res = await fetchImpl(GITHUB_KEYS_URL, {
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`github keys ${res.status}`);
        const body = (await res.json()) as { public_keys?: GithubPublicKey[] };
        const keys = Array.isArray(body.public_keys) ? body.public_keys : [];
        if (keys.length === 0) throw new Error("github keys: empty list");
        cachedKeys = { at: Date.now(), keys };
        return keys;
      } catch (err) {
        console.error(
          "leak report: live key fetch failed, using snapshot",
          err instanceof Error ? err.message : "error",
        );
        return SNAPSHOT_KEYS;
      }
    },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function b64decode(text: string): Uint8Array | null {
  try {
    const bin = atob(text.trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function pemToDer(pem: string): Uint8Array | null {
  const body = pem
    .replace(/-----BEGIN PUBLIC KEY-----/, "")
    .replace(/-----END PUBLIC KEY-----/, "")
    .replace(/\s+/g, "");
  return body ? b64decode(body) : null;
}

/**
 * DER ECDSA signature (SEQUENCE { INTEGER r, INTEGER s }) to the 64-byte
 * r||s form Web Crypto expects. Returns null for anything malformed.
 */
export function derToP1363(der: Uint8Array): Uint8Array | null {
  let i = 0;
  const readLen = (): number | null => {
    const first = der[i++];
    if (first === undefined) return null;
    if (first < 0x80) return first;
    if (first !== 0x81) return null; // a P-256 signature never needs more
    const n = der[i++];
    return n === undefined ? null : n;
  };
  if (der[i++] !== 0x30) return null;
  const seqLen = readLen();
  if (seqLen === null || i + seqLen !== der.length) return null;
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    if (der[i++] !== 0x02) return null;
    const len = readLen();
    if (len === null || len < 1 || i + len > der.length) return null;
    let int = der.subarray(i, i + len);
    i += len;
    while (int.length > 1 && int[0] === 0) int = int.subarray(1);
    if (int.length > 32) return null;
    out.set(int, part * 32 + (32 - int.length));
  }
  return i === der.length ? out : null;
}

async function verifySignature(
  raw: Uint8Array,
  keyId: string,
  sigB64: string,
  deps: LeakDeps,
): Promise<boolean> {
  const der = b64decode(sigB64);
  const sig = der && derToP1363(der);
  if (!sig) return false;
  let keys = await deps.fetchKeys(false);
  let key = keys.find((k) => k.key_identifier === keyId);
  if (!key) {
    // GitHub may have rotated its keys since we cached them.
    keys = await deps.fetchKeys(true);
    key = keys.find((k) => k.key_identifier === keyId);
  }
  const spki = key && pemToDer(key.key);
  if (!spki) return false;
  try {
    const pub = await crypto.subtle.importKey(
      "spki",
      spki,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig, raw);
  } catch {
    return false;
  }
}

function parseItems(text: string): LeakItem[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data.length > MAX_ITEMS) return null;
  const items: LeakItem[] = [];
  for (const d of data) {
    if (!d || typeof d !== "object") return null;
    const o = d as Record<string, unknown>;
    if (typeof o.token !== "string" || o.token.length > 512) return null;
    items.push({
      token: o.token,
      type: typeof o.type === "string" ? o.type.slice(0, 64) : "",
      url: typeof o.url === "string" ? o.url.slice(0, 2048) : "",
      source: typeof o.source === "string" && o.source ? o.source.slice(0, 32) : "unknown",
    });
  }
  return items;
}

interface KeyRow {
  id: string;
  workspace_id: string;
  secret_hash: string;
  name: string;
  revoked_at: string | null;
}

// D1 allows at most 100 bound parameters per statement.
const IDS_PER_SELECT = 90;
const ROWS_PER_INSERT = 18; // 5 parameters per row

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/**
 * Classify every item, then revoke and record all real keys in a few
 * statements. The D1 free plan allows 50 queries per request, so the query
 * count must not grow with the number of leaked keys.
 */
async function processItems(
  items: LeakItem[],
  env: Env,
  ctx: ExecutionContext,
  deps: LeakDeps,
): Promise<LeakFeedback[]> {
  const parsed = items.map((it) => parseGatewayKey(it.token));
  const ids = [...new Set(parsed.flatMap((p) => (p ? [p.keyId] : [])))];
  const rows = new Map<string, KeyRow>();
  for (const part of chunks(ids, IDS_PER_SELECT)) {
    const res = await env.DB.prepare(
      `SELECT id, workspace_id, secret_hash, name, revoked_at FROM gateway_keys
        WHERE id IN (${part.map(() => "?").join(", ")})`,
    )
      .bind(...part)
      .all<KeyRow>();
    for (const r of res.results) rows.set(r.id, r);
  }

  const hits: { item: LeakItem; row: KeyRow }[] = [];
  const labels: LeakFeedback["label"][] = [];
  for (let i = 0; i < items.length; i++) {
    const p = parsed[i];
    const item = items[i] as LeakItem;
    const row = p ? rows.get(p.keyId) : undefined;
    const real = !!p && !!row && (await verifyGatewaySecret(p.secret, row.secret_hash));
    labels.push(real ? "true_positive" : "false_positive");
    if (real && row) hits.push({ item, row });
  }

  if (hits.length > 0) {
    // Revoke first. A key that was already revoked keeps its first time.
    const now = new Date().toISOString();
    const hitIds = [...new Set(hits.map((h) => h.row.id))];
    const revokedNow = new Set<string>();
    for (const part of chunks(hitIds, IDS_PER_SELECT)) {
      const res = await env.DB.prepare(
        `UPDATE gateway_keys SET revoked_at = ?
          WHERE id IN (${part.map(() => "?").join(", ")}) AND revoked_at IS NULL
          RETURNING id`,
      )
        .bind(now, ...part)
        .all<{ id: string }>();
      for (const r of res.results) revokedNow.add(r.id);
    }

    const counted = new Set<string>();
    const leakRows = hits.map(({ item, row }) => {
      // Only the first report of a key in this request revoked it.
      const now1 = revokedNow.has(row.id) && !counted.has(row.id) ? 1 : 0;
      counted.add(row.id);
      return { item, row, revokedNow: now1 };
    });
    for (const part of chunks(leakRows, ROWS_PER_INSERT)) {
      await env.DB.prepare(
        `INSERT INTO key_leaks (key_id, workspace_id, reporter, source, url, revoked_now)
         VALUES ${part.map(() => "(?, ?, 'github', ?, ?, ?)").join(", ")}`,
      )
        .bind(
          ...part.flatMap((l) => [
            l.row.id,
            l.row.workspace_id,
            l.item.source,
            l.item.url || null,
            l.revokedNow,
          ]),
        )
        .run();
    }

    // One webhook per workspace, listing its leaked keys.
    const byWorkspace = new Map<string, Record<string, unknown>[]>();
    for (const l of leakRows) {
      const list = byWorkspace.get(l.row.workspace_id) ?? [];
      list.push({
        keyId: l.row.id,
        keyName: l.row.name,
        reporter: "github",
        source: l.item.source,
        url: l.item.url || null,
        revoked: true,
        revokedAt: revokedNow.has(l.row.id) ? now : l.row.revoked_at,
      });
      byWorkspace.set(l.row.workspace_id, list);
    }
    for (const [workspaceId, keys] of byWorkspace) {
      ctx.waitUntil(sendWorkspaceEvent(env, workspaceId, "key.leaked", { keys }, deps.fetchImpl));
    }
  }

  return Promise.all(
    items.map(async (item, i) => ({
      token_hash: await sha256Hex(item.token),
      token_type: item.type,
      label: labels[i] as LeakFeedback["label"],
    })),
  );
}

export async function handleGithubLeaks(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  deps: LeakDeps = defaultLeakDeps(env),
): Promise<Response> {
  const keyId = request.headers.get(KEY_ID_HEADER);
  const sig = request.headers.get(SIG_HEADER);
  if (!keyId || !sig) return json(401, { error: "missing_signature" });

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json(413, { error: "body_too_large" });
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > MAX_BODY_BYTES) return json(413, { error: "body_too_large" });

  let ok: boolean;
  try {
    ok = await verifySignature(raw, keyId, sig, deps);
  } catch (err) {
    // GitHub's keys are unreachable: fail closed, GitHub retries.
    console.error("leak report: key fetch failed", err instanceof Error ? err.message : "error");
    return json(503, { error: "verification_unavailable" });
  }
  if (!ok) return json(401, { error: "invalid_signature" });

  const items = parseItems(new TextDecoder().decode(raw));
  if (!items) return json(400, { error: "invalid_body" });

  const out = await processItems(items, env, ctx, deps);
  const hits = out.filter((f) => f.label === "true_positive").length;
  console.log(`leak report: ${items.length} item(s), ${hits} real gateway key(s)`);
  return json(200, out);
}
