import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import {
  decryptSecret,
  encryptSecret,
  generateGatewayKey,
  hmacSha256Hex,
  parseGatewayKey,
  randomBase62,
  sha256Hex,
  timingSafeEqual,
  verifyGatewaySecret,
} from "../src/crypto";

describe("crypto", () => {
  it("generates well-formed gateway keys and verifies only the right secret", async () => {
    const k = await generateGatewayKey();
    expect(k.rawKey).toMatch(/^rkx_[0-9A-Za-z]{12}_[0-9A-Za-z]{32}$/);
    const parsed = parseGatewayKey(k.rawKey)!;
    expect(parsed.keyId).toBe(k.keyId);
    expect(await verifyGatewaySecret(parsed.secret, k.secretHash)).toBe(true);
    expect(await verifyGatewaySecret(parsed.secret.replace(/.$/, "x"), k.secretHash)).toBe(false);
    expect(k.secretHash).toBe(await sha256Hex(parsed.secret));
    expect(k.rawKey).not.toContain(k.secretHash);
  });

  it("rejects malformed keys", () => {
    for (const bad of [
      "",
      "rkx_",
      "sk-abc",
      "rkx_short_x",
      `rkx_${"a".repeat(12)}_${"b".repeat(31)}`,
      `rkx_${"a".repeat(12)}_${"b".repeat(32)}!`,
    ]) {
      expect(parseGatewayKey(bad)).toBeNull();
    }
  });

  it("base62 output is uniform-alphabet and the requested length", () => {
    const s = randomBase62(500);
    expect(s).toHaveLength(500);
    expect(s).toMatch(/^[0-9A-Za-z]+$/);
  });

  it("vault round-trips and binds the ciphertext to the workspace", async () => {
    const ct = await encryptSecret("sk-provider-secret", "ws_a", env.VAULT_KEY);
    expect(ct.startsWith("v1:")).toBe(true);
    expect(ct).not.toContain("sk-provider-secret");
    expect(await decryptSecret(ct, "ws_a", env.VAULT_KEY)).toBe("sk-provider-secret");
    await expect(decryptSecret(ct, "ws_b", env.VAULT_KEY)).rejects.toThrow();
    const ct2 = await encryptSecret("sk-provider-secret", "ws_a", env.VAULT_KEY);
    expect(ct2).not.toBe(ct); // fresh IV each time
  });

  it("rejects a vault key that is not 32 bytes", async () => {
    await expect(encryptSecret("x", "ws", btoa("short"))).rejects.toThrow(/32 bytes/);
  });

  it("timingSafeEqual and HMAC behave", async () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    // RFC 4231 test case 2
    expect(await hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });
});
