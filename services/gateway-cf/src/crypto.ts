/**
 * Crypto helpers for gateway-cf (Web Crypto only). Owner: coordinator.
 *
 * - Gateway keys: rkx_<keyId 12>_<secret 32>, base62. D1 stores SHA-256(secret)
 *   hex. Keys are random, so a fast hash is correct (no password hashing).
 * - Vault: AES-256-GCM. Ciphertext "v1:<iv b64>:<ct b64>", AAD = workspace id,
 *   so a ciphertext copied to another workspace fails to decrypt.
 * - Webhooks: HMAC-SHA256 hex.
 */

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const KEY_RE = /^rkx_([0-9A-Za-z]{12})_([0-9A-Za-z]{32})$/;
const enc = new TextEncoder();

/** Uniform base62 string (rejection sampling, no modulo bias). */
export function randomBase62(length: number): string {
  let out = "";
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < 248) out += BASE62[b % 62]; // 248 = 4 * 62
      if (out.length === length) break;
    }
  }
  return out;
}

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

/** Constant-time comparison of two strings (length leak only). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export interface NewGatewayKey {
  keyId: string;
  /** Full key, shown once to the operator. Never stored. */
  rawKey: string;
  secretHash: string;
}

export async function generateGatewayKey(): Promise<NewGatewayKey> {
  const keyId = randomBase62(12);
  const secret = randomBase62(32);
  return { keyId, rawKey: `rkx_${keyId}_${secret}`, secretHash: await sha256Hex(secret) };
}

/** Split a presented key. Returns null for anything malformed. */
export function parseGatewayKey(raw: string): { keyId: string; secret: string } | null {
  const m = KEY_RE.exec(raw.trim());
  return m && m[1] && m[2] ? { keyId: m[1], secret: m[2] } : null;
}

const OWNER_RE = /^rkxo_([0-9A-Za-z]{12})_([0-9A-Za-z]{32})$/;

/** Workspace owner token: rkxo_<id 12>_<secret 32>. Same storage as gateway keys. */
export async function generateOwnerToken(): Promise<NewGatewayKey> {
  const keyId = randomBase62(12);
  const secret = randomBase62(32);
  return { keyId, rawKey: `rkxo_${keyId}_${secret}`, secretHash: await sha256Hex(secret) };
}

export function parseOwnerToken(raw: string): { keyId: string; secret: string } | null {
  const m = OWNER_RE.exec(raw.trim());
  return m && m[1] && m[2] ? { keyId: m[1], secret: m[2] } : null;
}

export async function verifyGatewaySecret(secret: string, storedHash: string): Promise<boolean> {
  return timingSafeEqual(await sha256Hex(secret), storedHash);
}

function b64encode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64decode(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function vaultKey(vaultKeyB64: string): Promise<CryptoKey> {
  let k = keyCache.get(vaultKeyB64);
  if (!k) {
    const raw = b64decode(vaultKeyB64);
    if (raw.length !== 32) throw new Error("VAULT_KEY must be base64 of exactly 32 bytes");
    k = crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    keyCache.set(vaultKeyB64, k);
  }
  return k;
}

export async function encryptSecret(
  plaintext: string,
  workspaceId: string,
  vaultKeyB64: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(workspaceId) },
    await vaultKey(vaultKeyB64),
    enc.encode(plaintext),
  );
  return `v1:${b64encode(iv)}:${b64encode(new Uint8Array(ct))}`;
}

export async function decryptSecret(
  ciphertext: string,
  workspaceId: string,
  vaultKeyB64: string,
): Promise<string> {
  const [version, ivB64, ctB64] = ciphertext.split(":");
  if (version !== "v1" || !ivB64 || !ctB64) throw new Error("unsupported ciphertext");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(ivB64), additionalData: enc.encode(workspaceId) },
    await vaultKey(vaultKeyB64),
    b64decode(ctB64),
  );
  return new TextDecoder().decode(pt);
}

export async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
}
