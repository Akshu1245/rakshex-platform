import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import { handleChatCompletions } from "../src/proxy/openai";
import { handleMessages } from "../src/proxy/anthropic";
import { generateGatewayKey } from "../src/crypto";
import {
  PROVIDER_KEY,
  RESERVED_USD,
  auditRows,
  chatBody,
  fakeBudget,
  fakeCtx,
  fakeFetch,
  fakePricing,
  jsonResponse,
  msgBody,
  post,
  seed,
  testEnv,
} from "./proxy-helpers";

const openAiOk = {
  id: "c1",
  choices: [{ message: { role: "assistant", content: "yo" } }],
  usage: {
    prompt_tokens: 1000,
    completion_tokens: 500,
    prompt_tokens_details: { cached_tokens: 200 },
  },
};
const anthropicOk = {
  id: "m1",
  type: "message",
  content: [{ type: "text", text: "yo" }],
  usage: {
    input_tokens: 100,
    output_tokens: 50,
    cache_read_input_tokens: 30,
    cache_creation_input_tokens: 20,
  },
};

function setup(
  upstream: Parameters<typeof fakeFetch>[0],
  budgetOpts?: Parameters<typeof fakeBudget>[0],
) {
  const budget = fakeBudget(budgetOpts);
  const pricing = fakePricing();
  const f = fakeFetch(upstream);
  const c = fakeCtx();
  const deps = { budget: () => budget, pricing, fetch: f.fn, now: () => Date.now() };
  return { budget, pricing, f, c, deps };
}

const noUpstream = () => {
  throw new Error("upstream must not be called");
};

describe("auth", () => {
  it("rejects missing, malformed, unknown, wrong-secret and revoked keys without calling upstream", async () => {
    const s = await seed();
    const revoked = await seed({ revoked: true });
    const other = await generateGatewayKey();
    const wrongSecret = s.rawKey.slice(0, -1) + (s.rawKey.endsWith("a") ? "b" : "a");
    for (const key of [null, "sk-nope", other.rawKey, wrongSecret, revoked.rawKey]) {
      for (const route of ["openai", "anthropic"] as const) {
        const t = setup(noUpstream);
        const res =
          route === "openai"
            ? await handleChatCompletions(
                post("/v1/chat/completions", key, chatBody),
                testEnv(),
                t.c.ctx,
                t.deps,
              )
            : await handleMessages(post("/v1/messages", key, msgBody), testEnv(), t.c.ctx, t.deps);
        expect(res.status).toBe(401);
        const j = (await res.json()) as any;
        if (route === "openai") expect(j.error.code).toBe("invalid_api_key");
        else expect(j).toMatchObject({ type: "error", error: { type: "authentication_error" } });
        expect(t.f.calls).toHaveLength(0);
        expect(t.budget.reserves).toHaveLength(0);
      }
    }
  });

  it("accepts x-api-key on both routes and records last_used_at", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(anthropicOk));
    const res = await handleMessages(
      post("/v1/messages", null, msgBody, { "x-api-key": s.rawKey }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    await t.c.flush();
    const row = await env.DB.prepare("SELECT last_used_at FROM gateway_keys WHERE id = ?")
      .bind(s.keyId)
      .first<{ last_used_at: string | null }>();
    expect(row?.last_used_at).toBeTruthy();

    const t2 = setup(() => jsonResponse(openAiOk));
    const res2 = await handleChatCompletions(
      post("/v1/chat/completions", null, chatBody, { "x-api-key": s.rawKey }),
      testEnv(),
      t2.c.ctx,
      t2.deps,
    );
    expect(res2.status).toBe(200);
  });
});

describe("request validation", () => {
  it("413 over 4 MB, 400 on bad JSON and missing model, with no upstream call", async () => {
    const s = await seed();
    const t = setup(noUpstream);
    const big = await handleChatCompletions(
      post(
        "/v1/chat/completions",
        s.rawKey,
        JSON.stringify({ ...chatBody, pad: "x".repeat(4 * 1024 * 1024 + 10) }),
      ),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(big.status).toBe(413);
    const bad = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, "{nope"),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(bad.status).toBe(400);
    const noModel = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, { messages: chatBody.messages }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(noModel.status).toBe(400);
    const aNoModel = await handleMessages(
      post("/v1/messages", s.rawKey, { max_tokens: 5, messages: msgBody.messages }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(aNoModel.status).toBe(400);
    expect(((await aNoModel.json()) as any).type).toBe("error");
    expect(t.f.calls).toHaveLength(0);
    expect(t.budget.reserves).toHaveLength(0);
  });

  it("400 provider_not_configured when no credential exists, and for unsupported provider", async () => {
    const s = await seed({ providers: [] });
    const t = setup(noUpstream);
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe("provider_not_configured");
    const s2 = await seed();
    const res2 = await handleChatCompletions(
      post("/v1/chat/completions", s2.rawKey, chatBody, { "x-rakshex-provider": "anthropic" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res2.status).toBe(400);
    expect(t.budget.reserves).toHaveLength(0);
  });
});

describe("agent scope", () => {
  it("bound key: mismatching agent header is 403, matching or absent uses the bound agent", async () => {
    const s = await seed({ agentId: "agent-a" });
    const t = setup(() => jsonResponse(openAiOk));
    const bad = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, { "x-rakshex-agent-id": "agent-b" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(bad.status).toBe(403);
    expect(((await bad.json()) as any).error.code).toBe("agent_scope_mismatch");
    expect(t.f.calls).toHaveLength(0);
    const badA = await handleMessages(
      post("/v1/messages", s.rawKey, msgBody, { "x-rakshex-agent-id": "agent-b" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(badA.status).toBe(403);
    expect(((await badA.json()) as any).error.type).toBe("permission_error");

    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, { "x-rakshex-agent-id": "agent-a" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(t.budget.reserves.map((r) => r.agentId)).toEqual(["agent-a", "agent-a"]);
  });

  it("unbound key takes the header; over-long or odd ids are 400", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(openAiOk));
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, { "x-rakshex-agent-id": "worker-7" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(t.budget.reserves[0]?.agentId).toBe("worker-7");
    const long = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, { "x-rakshex-agent-id": "a".repeat(129) }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(long.status).toBe(400);
  });
});

describe("budget refusal", () => {
  it("403 with the exact shape on both routes, audit blocked, no upstream call", async () => {
    const s = await seed();
    const t = setup(noUpstream, { refuse: "Workspace budget exhausted" });
    const o = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(o.status).toBe(403);
    expect(await o.json()).toEqual({
      error: {
        message: "Workspace budget exhausted",
        type: "policy_error",
        param: null,
        code: "rakshex_budget_blocked",
      },
    });
    const a = await handleMessages(
      post("/v1/messages", s.rawKey, msgBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(a.status).toBe(403);
    expect(await a.json()).toEqual({
      type: "error",
      error: { type: "permission_error", message: "Workspace budget exhausted" },
    });
    await t.c.flush();
    expect(t.f.calls).toHaveLength(0);
    expect(t.budget.settles).toHaveLength(0);
    const rows = await auditRows(s.workspaceId);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.decision === "blocked" && r.reserved_usd === RESERVED_USD)).toBe(
      true,
    );
  });

  it("fails closed with 503 when the budget cannot be reached", async () => {
    const s = await seed();
    const t = setup(noUpstream);
    t.deps.budget = () => ({
      ...fakeBudget(),
      reserve: async () => {
        throw new Error("DO down");
      },
    });
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(503);
    expect(t.f.calls).toHaveLength(0);
  });
});

describe("success (non-streaming)", () => {
  it("OpenAI: settles actual cost BEFORE the audit row exists, then audits", async () => {
    const s = await seed();
    let auditAtSettle = -1;
    const t = setup(() => jsonResponse(openAiOk), {
      onSettle: async () => {
        auditAtSettle = (await auditRows(s.workspaceId)).length;
      },
    });
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, { "x-request-id": "req-1" }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(openAiOk);
    expect(res.headers.get("x-request-id")).toBe("req-1");
    await t.c.flush();
    expect(auditAtSettle).toBe(0);
    expect(t.budget.settles).toEqual([
      { reservationId: "res1", actualUsd: (1000 + 500 + 200) / 1e6 },
    ]);
    expect(t.pricing.calls[0]).toMatchObject({
      inputTokens: 1000,
      outputTokens: 500,
      cachedInputTokens: 200,
    });
    const rows = await auditRows(s.workspaceId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      decision: "allowed",
      provider: "openai",
      input_tokens: 1000,
      output_tokens: 500,
      cache_read_tokens: 200,
      request_id: "req-1",
      key_id: s.keyId,
    });
    expect(t.f.calls[0]?.url).toBe("https://up.test/v1/chat/completions");
  });

  it("Anthropic: cache read and write tokens are priced and recorded", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(anthropicOk));
    const res = await handleMessages(
      post("/v1/messages", s.rawKey, msgBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    await t.c.flush();
    expect(t.pricing.calls[0]).toMatchObject({
      provider: "anthropic",
      inputTokens: 130, // input + cache read
      outputTokens: 50,
      cachedInputTokens: 30,
      cacheWriteTokens: 20,
    });
    const rows = await auditRows(s.workspaceId);
    expect(rows[0]).toMatchObject({
      input_tokens: 130,
      cache_read_tokens: 30,
      cache_write_tokens: 20,
    });
    expect(t.f.calls[0]?.url).toBe("https://anthropic-up.test/v1/messages");
  });

  it("no usage from the provider settles the reserved amount", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse({ id: "x", choices: [] }));
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    await t.c.flush();
    expect(t.budget.settles[0]?.actualUsd).toBe(RESERVED_USD);
    expect(t.pricing.calls).toHaveLength(0);
  });

  it("an audit failure never changes the response, and settle still happened", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(openAiOk));
    const broken = {
      ...testEnv(),
      DB: new Proxy(env.DB, {
        get(target, prop) {
          if (prop === "prepare") {
            return (sql: string) => {
              if (sql.startsWith("INSERT INTO audit")) throw new Error("audit down");
              return target.prepare(sql);
            };
          }
          const v = (target as any)[prop];
          return typeof v === "function" ? v.bind(target) : v;
        },
      }),
    };
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      broken,
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    await t.c.flush();
    expect(t.budget.settles).toHaveLength(1);
  });

  it("clamps request id to 64 and model to 96 in the audit row", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(openAiOk));
    const res = await handleChatCompletions(
      post(
        "/v1/chat/completions",
        s.rawKey,
        { ...chatBody, model: "m".repeat(200) },
        { "x-request-id": "r".repeat(100) },
      ),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(200);
    await t.c.flush();
    const row = (await auditRows(s.workspaceId))[0]!;
    expect((row.request_id as string).length).toBe(64);
    expect((row.model as string).length).toBe(96);
    // A fresh UUID is used when the client sends none.
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    await t.c.flush();
    expect((await auditRows(s.workspaceId))[1]?.request_id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("upstream failures", () => {
  it("redirect: settle 0, audit errored upstream_redirect_refused, 502 (both shapes)", async () => {
    const s = await seed();
    const t = setup(
      () => new Response(null, { status: 302, headers: { location: "https://evil.test" } }),
    );
    const o = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(o.status).toBe(502);
    expect(((await o.json()) as any).error.code).toBe("upstream_redirect_refused");
    const a = await handleMessages(
      post("/v1/messages", s.rawKey, msgBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(a.status).toBe(502);
    expect(await a.json()).toMatchObject({ type: "error", error: { type: "api_error" } });
    await t.c.flush();
    expect(t.budget.settles.map((x) => x.actualUsd)).toEqual([0, 0]);
    expect(t.f.calls[0]?.init.redirect).toBe("manual");
    const rows = await auditRows(s.workspaceId);
    expect(rows.map((r) => [r.decision, r.reason])).toEqual([
      ["errored", "upstream_redirect_refused"],
      ["errored", "upstream_redirect_refused"],
    ]);
  });

  it("upstream 500 is passed through with its body; settle 0", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse({ error: { message: "boom" } }, 500));
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { message: "boom" } });
    await t.c.flush();
    expect(t.budget.settles[0]?.actualUsd).toBe(0);
    expect((await auditRows(s.workspaceId))[0]).toMatchObject({
      decision: "errored",
      reason: "upstream_500",
    });
  });

  it("network error: settle 0 and 502", async () => {
    const s = await seed();
    const t = setup(() => {
      throw new TypeError("network down");
    });
    const res = await handleMessages(
      post("/v1/messages", s.rawKey, msgBody),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    expect(res.status).toBe(502);
    await t.c.flush();
    expect(t.budget.settles[0]?.actualUsd).toBe(0);
  });
});

describe("forwarding", () => {
  it("OpenAI: strips client and RaksHex headers, sets the provider key", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(openAiOk));
    await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, {
        "x-rakshex-agent-id": "a1",
        "x-rakshex-provider": "openai",
        cookie: "session=1",
      }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    const h = t.f.calls[0]!.headers;
    expect(h.get("authorization")).toBe(`Bearer ${PROVIDER_KEY}`);
    expect([...h.keys()].filter((k) => k.startsWith("x-rakshex"))).toEqual([]);
    expect(h.get("cookie")).toBeNull();
    expect(t.f.calls[0]!.body).not.toContain(s.rawKey);
  });

  it("Anthropic: x-api-key is the provider key; version and beta are passed on", async () => {
    const s = await seed();
    const t = setup(() => jsonResponse(anthropicOk));
    await handleMessages(
      post("/v1/messages", null, msgBody, {
        "x-api-key": s.rawKey,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "prompt-caching-2024-07-31",
        "x-rakshex-agent-id": "a1",
      }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    const h = t.f.calls[0]!.headers;
    expect(h.get("x-api-key")).toBe(PROVIDER_KEY);
    expect(h.get("authorization")).toBeNull();
    expect(h.get("anthropic-version")).toBe("2023-06-01");
    expect(h.get("anthropic-beta")).toBe("prompt-caching-2024-07-31");
    expect([...h.keys()].filter((k) => k.startsWith("x-rakshex"))).toEqual([]);
  });
});

describe("openai_compatible base URL is validated at request time", () => {
  const call = async (baseUrl: string | null) => {
    const s = await seed({ providers: [{ provider: "openai_compatible", baseUrl }] });
    const t = setup(() => jsonResponse(openAiOk));
    const res = await handleChatCompletions(
      post("/v1/chat/completions", s.rawKey, chatBody, {
        "x-rakshex-provider": "openai_compatible",
      }),
      testEnv(),
      t.c.ctx,
      t.deps,
    );
    return { res, t };
  };

  it("uses base_url + /chat/completions for a public https host", async () => {
    const { res, t } = await call("https://llm.example.com/v1/");
    expect(res.status).toBe(200);
    expect(t.f.calls[0]?.url).toBe("https://llm.example.com/v1/chat/completions");
    await t.c.flush();
    expect(t.f.calls[0]?.headers.get("authorization")).toBe(`Bearer ${PROVIDER_KEY}`);
  });

  it.each([
    "http://llm.example.com/v1",
    "https://localhost/v1",
    "https://127.0.0.1/v1",
    "https://10.0.0.5/v1",
    "https://2130706433/v1",
    "https://[::1]/v1",
    "https://intranet/v1",
    "https://svc.internal/v1",
    "https://user:pw@llm.example.com/v1",
    "not a url",
    "",
  ])("refuses %j before reserving or calling upstream", async (url) => {
    const { res, t } = await call(url || null);
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe("invalid_provider_url");
    expect(t.f.calls).toHaveLength(0);
    expect(t.budget.reserves).toHaveLength(0);
  });
});

describe("secrets never leak", () => {
  it("provider key and gateway secret appear in no response or audit row", async () => {
    const s = await seed();
    const secret = s.rawKey.split("_")[2]!;
    const seen: string[] = [];
    for (const [status, resp] of [
      [200, () => jsonResponse(openAiOk)],
      [500, () => jsonResponse({ error: { message: "x" } }, 500)],
      [302, () => new Response(null, { status: 302 })],
    ] as const) {
      const t = setup(resp);
      const res = await handleChatCompletions(
        post("/v1/chat/completions", s.rawKey, chatBody),
        testEnv(),
        t.c.ctx,
        t.deps,
      );
      expect(res.status).toBe(status === 302 ? 502 : status);
      seen.push(await res.text(), JSON.stringify([...res.headers]));
      await t.c.flush();
    }
    const refused = setup(noUpstream, { refuse: "no" });
    seen.push(
      await (
        await handleMessages(
          post("/v1/messages", s.rawKey, msgBody),
          testEnv(),
          refused.c.ctx,
          refused.deps,
        )
      ).text(),
    );
    await refused.c.flush();
    seen.push(JSON.stringify(await auditRows(s.workspaceId)));
    for (const text of seen) {
      expect(text).not.toContain(PROVIDER_KEY);
      expect(text).not.toContain(secret);
      expect(text).not.toContain(env.VAULT_KEY);
    }
  });
});
