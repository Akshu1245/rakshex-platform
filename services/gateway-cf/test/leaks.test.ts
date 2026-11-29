import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hmacSha256Hex, sha256Hex } from "../src/crypto";
import worker from "../src/index";
import {
  SNAPSHOT_KEYS,
  defaultLeakDeps,
  derToP1363,
  handleGithubLeaks,
  type GithubPublicKey,
  type LeakDeps,
  type LeakFeedback,
} from "../src/leaks/github";
import signedFixture from "./fixtures/github_leak_signed.json";

const ADMIN = { authorization: `Bearer ${env.ADMIN_TOKEN}`, "content-type": "application/json" };
const HOOK_SECRET = "leak-hook-secret-0123456789";

async function admin(method: string, path: string, body?: unknown) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://gw.test${path}`, {
      method,
      headers: ADMIN,
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  expect(res.status, `${method} ${path}`).toBeLessThan(300);
  return res.json<any>();
}

async function setup(withHook = true) {
  const ws = await admin("POST", "/admin/v1/workspaces", { name: "leak-test" });
  const key = await admin("POST", `/admin/v1/workspaces/${ws.id}/keys`, { name: "ci-key" });
  if (withHook) {
    await admin("PUT", `/admin/v1/workspaces/${ws.id}/webhook`, {
      url: "https://hooks.example.com/rakshex",
      secret: HOOK_SECRET,
    });
  }
  return { wsId: ws.id as string, keyId: key.keyId as string, rawKey: key.rawKey as string };
}

// --- A stand-in for GitHub: an ECDSA P-256 key pair, signatures in DER. ---

function p1363ToDer(sig: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.subarray(i);
    if ((v[0] ?? 0) & 0x80) v = Uint8Array.of(0, ...v);
    return Uint8Array.of(0x02, v.length, ...v);
  };
  const r = int(sig.subarray(0, 32));
  const s = int(sig.subarray(32));
  return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

async function fakeGithub() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const spki = new Uint8Array(
    (await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer,
  );
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64(spki)}\n-----END PUBLIC KEY-----\n`;
  const keys: GithubPublicKey[] = [{ key_identifier: "gh-key-1", key: pem, is_current: true }];
  const fetchCalls: boolean[] = [];
  const hooks: { body: string; signature: string | null }[] = [];
  const deps: LeakDeps = {
    fetchKeys: async (force) => {
      fetchCalls.push(force);
      return keys;
    },
    fetchImpl: (async (_url: string, init: RequestInit) => {
      hooks.push({
        body: String(init.body),
        signature: new Headers(init.headers).get("x-rakshex-signature"),
      });
      return new Response("ok");
    }) as typeof fetch,
  };
  const sign = async (body: string) =>
    b64(
      p1363ToDer(
        new Uint8Array(
          await crypto.subtle.sign(
            { name: "ECDSA", hash: "SHA-256" },
            pair.privateKey,
            new TextEncoder().encode(body),
          ),
        ),
      ),
    );
  return { deps, sign, fetchCalls, hooks };
}

async function report(
  deps: LeakDeps,
  body: string,
  headers: Record<string, string>,
): Promise<{ status: number; json: any; text: string }> {
  const ctx = createExecutionContext();
  const res = await handleGithubLeaks(
    new Request("https://gw.test/leaks/github", { method: "POST", headers, body }),
    env,
    ctx,
    deps,
  );
  await waitOnExecutionContext(ctx);
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}

async function chatStatus(rawKey: string): Promise<number> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request("https://gw.test/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${rawKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [] }),
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res.status;
}

const item = (token: string) => ({
  token,
  type: "rakshex_gateway_key",
  url: "https://github.com/someone/app/blob/main/.env",
  source: "content",
});

describe("GitHub leak reports", () => {
  it("revokes a leaked key, records it, alerts the workspace, and never echoes the token", async () => {
    const gh = await fakeGithub();
    const { wsId, keyId, rawKey } = await setup();
    expect(await chatStatus(rawKey)).not.toBe(401);

    const body = JSON.stringify([item(rawKey)]);
    const r = await report(gh.deps, body, {
      "github-public-key-identifier": "gh-key-1",
      "github-public-key-signature": await gh.sign(body),
    });

    expect(r.status).toBe(200);
    expect(r.json).toEqual<LeakFeedback[]>([
      {
        token_hash: await sha256Hex(rawKey),
        token_type: "rakshex_gateway_key",
        label: "true_positive",
      },
    ]);
    expect(r.text).not.toContain(rawKey);
    expect(await chatStatus(rawKey)).toBe(401);

    const leaks = await admin("GET", `/admin/v1/workspaces/${wsId}/leaks`);
    expect(leaks.leaks).toHaveLength(1);
    expect(leaks.leaks[0]).toMatchObject({
      keyId,
      reporter: "github",
      source: "content",
      url: "https://github.com/someone/app/blob/main/.env",
      revokedByThisReport: true,
    });
    expect(JSON.stringify(leaks)).not.toContain(rawKey);

    expect(gh.hooks).toHaveLength(1);
    const hook = gh.hooks[0]!;
    expect(hook.signature).toBe(`sha256=${await hmacSha256Hex(HOOK_SECRET, hook.body)}`);
    const event = JSON.parse(hook.body);
    expect(event.type).toBe("key.leaked");
    expect(event.workspaceId).toBe(wsId);
    expect(event.data.keys[0]).toMatchObject({ keyId, keyName: "ci-key", revoked: true });
    expect(hook.body).not.toContain(rawKey);
  });

  it("a repeat report is still a true positive and keeps the first revocation", async () => {
    const gh = await fakeGithub();
    const { wsId, rawKey } = await setup(false);
    const body = JSON.stringify([item(rawKey)]);
    const headers = async () => ({
      "github-public-key-identifier": "gh-key-1",
      "github-public-key-signature": await gh.sign(body),
    });
    await report(gh.deps, body, await headers());
    const before = await admin("GET", `/admin/v1/workspaces/${wsId}`);
    const r = await report(gh.deps, body, await headers());
    expect(r.json[0].label).toBe("true_positive");
    const after = await admin("GET", `/admin/v1/workspaces/${wsId}`);
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    const leaks = await admin("GET", `/admin/v1/workspaces/${wsId}/leaks`);
    expect(leaks.leaks.map((l: any) => l.revokedByThisReport)).toEqual([false, true]);
  });

  it("labels look-alikes and wrong secrets false_positive and revokes nothing", async () => {
    const gh = await fakeGithub();
    const { wsId, keyId, rawKey } = await setup(false);
    const wrongSecret = `rkx_${keyId}_${"Z".repeat(32)}`;
    const unknownId = `rkx_${"Q".repeat(12)}_${"Z".repeat(32)}`;
    const body = JSON.stringify([item(wrongSecret), item(unknownId), item("sk-not-ours")]);
    const r = await report(gh.deps, body, {
      "github-public-key-identifier": "gh-key-1",
      "github-public-key-signature": await gh.sign(body),
    });
    expect(r.status).toBe(200);
    expect(r.json.map((f: LeakFeedback) => f.label)).toEqual([
      "false_positive",
      "false_positive",
      "false_positive",
    ]);
    expect(await chatStatus(rawKey)).not.toBe(401);
    expect((await admin("GET", `/admin/v1/workspaces/${wsId}/leaks`)).leaks).toHaveLength(0);
    expect(gh.hooks).toHaveLength(0);
  });

  it("handles many keys from many workspaces in one report", async () => {
    const gh = await fakeGithub();
    const made = [];
    for (let i = 0; i < 25; i++) made.push(await setup(false));
    const body = JSON.stringify(made.map((m) => item(m.rawKey)));
    const r = await report(gh.deps, body, {
      "github-public-key-identifier": "gh-key-1",
      "github-public-key-signature": await gh.sign(body),
    });
    expect(r.status).toBe(200);
    expect(r.json.every((f: LeakFeedback) => f.label === "true_positive")).toBe(true);
    for (const m of made) expect(await chatStatus(m.rawKey)).toBe(401);
  });

  it("rejects a tampered body, a bad signature and missing headers without revoking", async () => {
    const gh = await fakeGithub();
    const { rawKey } = await setup(false);
    const body = JSON.stringify([item(rawKey)]);
    const goodSig = await gh.sign(body);
    const tampered = JSON.stringify([item(rawKey), item(rawKey)]);

    const cases: [string, Record<string, string>][] = [
      [
        tampered,
        { "github-public-key-identifier": "gh-key-1", "github-public-key-signature": goodSig },
      ],
      [body, { "github-public-key-identifier": "gh-key-1", "github-public-key-signature": "AAAA" }],
      [body, { "github-public-key-identifier": "gh-key-1", "github-public-key-signature": "%%%" }],
      [body, { "github-public-key-signature": goodSig }],
      [body, { "github-public-key-identifier": "gh-key-1" }],
    ];
    for (const [b, h] of cases) {
      const r = await report(gh.deps, b, h);
      expect(r.status).toBe(401);
    }
    expect(await chatStatus(rawKey)).not.toBe(401);
  });

  it("refetches GitHub's keys once for an unknown key identifier, then rejects", async () => {
    const gh = await fakeGithub();
    const body = "[]";
    const r = await report(gh.deps, body, {
      "github-public-key-identifier": "rotated-key",
      "github-public-key-signature": await gh.sign(body),
    });
    expect(r.status).toBe(401);
    expect(gh.fetchCalls).toEqual([false, true]);
  });

  it("fails closed with 503 when GitHub's keys cannot be fetched", async () => {
    const gh = await fakeGithub();
    const body = "[]";
    const r = await report(
      { ...gh.deps, fetchKeys: async () => Promise.reject(new Error("down")) },
      body,
      {
        "github-public-key-identifier": "gh-key-1",
        "github-public-key-signature": await gh.sign(body),
      },
    );
    expect(r.status).toBe(503);
  });

  it("rejects a signed body that is not a JSON array of tokens", async () => {
    const gh = await fakeGithub();
    for (const body of ['{"token":"x"}', "not json", '[{"token":5}]']) {
      const r = await report(gh.deps, body, {
        "github-public-key-identifier": "gh-key-1",
        "github-public-key-signature": await gh.sign(body),
      });
      expect(r.status).toBe(400);
    }
  });

  it("verifies a DER signature made by an independent implementation (Node crypto)", async () => {
    const deps: LeakDeps = {
      fetchKeys: async () => [
        { key_identifier: signedFixture.keyIdentifier, key: signedFixture.publicKeyPem },
      ],
    };
    const r = await report(deps, signedFixture.body, {
      "github-public-key-identifier": signedFixture.keyIdentifier,
      "github-public-key-signature": signedFixture.signatureB64,
    });
    expect(r.status).toBe(200);
    expect(r.json[0].label).toBe("false_positive"); // the fixture token is not a real key

    const r2 = await report(deps, `${signedFixture.body} `, {
      "github-public-key-identifier": signedFixture.keyIdentifier,
      "github-public-key-signature": signedFixture.signatureB64,
    });
    expect(r2.status).toBe(401);
  });

  it("is routed at POST /leaks/github and refuses other methods", async () => {
    const ctx = createExecutionContext();
    const get = await worker.fetch(new Request("https://gw.test/leaks/github"), env, ctx);
    expect(get.status).toBe(405);
    const post = await worker.fetch(
      new Request("https://gw.test/leaks/github", { method: "POST", body: "[]" }),
      env,
      ctx,
    );
    expect(post.status).toBe(401);
    await waitOnExecutionContext(ctx);
  });
});

describe("GitHub key source", () => {
  it("falls back to the bundled snapshot when GitHub refuses the fetch", async () => {
    const deps = defaultLeakDeps(
      env,
      (async () => new Response("", { status: 403 })) as typeof fetch,
    );
    const keys = await deps.fetchKeys(true);
    expect(keys).toBe(SNAPSHOT_KEYS);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(k.key).toContain("BEGIN PUBLIC KEY");
      // Every snapshot key must import as an ECDSA P-256 key.
      const der = Uint8Array.from(
        atob(k.key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")),
        (c) => c.charCodeAt(0),
      );
      await expect(
        crypto.subtle.importKey("spki", der, { name: "ECDSA", namedCurve: "P-256" }, false, [
          "verify",
        ]),
      ).resolves.toBeDefined();
    }
  });

  it("uses the live keys and sends GITHUB_TOKEN when set", async () => {
    let auth: string | null = null;
    const live = [{ key_identifier: "live-1", key: "pem" }];
    const deps = defaultLeakDeps({ ...env, GITHUB_TOKEN: "tok" }, (async (
      _u: string,
      init: RequestInit,
    ) => {
      auth = new Headers(init.headers).get("authorization");
      return Response.json({ public_keys: live });
    }) as typeof fetch);
    expect(await deps.fetchKeys(true)).toEqual(live);
    expect(auth).toBe("Bearer tok");
  });
});

describe("derToP1363", () => {
  it("round-trips any r and s, including leading zeros and high bits", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 32, maxLength: 32 }),
        fc.uint8Array({ minLength: 32, maxLength: 32 }),
        (r, s) => {
          const raw = Uint8Array.of(...r, ...s);
          expect(derToP1363(p1363ToDer(raw))).toEqual(raw);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("rejects malformed DER", () => {
    for (const bad of [
      [],
      [0x31, 0x00],
      [0x30, 0x05, 0x02, 0x01, 0x01],
      [0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01, 0x00],
      [0x30, 0x82, 0x00, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01],
    ]) {
      expect(derToP1363(Uint8Array.from(bad))).toBeNull();
    }
  });
});
