/** Shared fixtures for the proxy tests: seeded D1, fake budget, pricing, fetch and ctx. */
import { env } from "cloudflare:test";
import type { Env } from "../src/env";
import { encryptSecret, generateGatewayKey } from "../src/crypto";
import type { ProxyDeps } from "../src/proxy/common";
import type {
  ReserveInput,
  ReserveResult,
  SettleInput,
  SettleResult,
  ThresholdAlert,
  WorkspaceBudgetRpc,
} from "../src/types";

export const PROVIDER_KEY = "sk-provider-SECRET-do-not-leak";

export const testEnv = (extra: Partial<Env> = {}): Env => ({
  DB: env.DB,
  BUDGET: env.BUDGET,
  VAULT_KEY: env.VAULT_KEY,
  ADMIN_TOKEN: env.ADMIN_TOKEN,
  OPENAI_BASE_URL: "https://up.test/v1",
  ANTHROPIC_BASE_URL: "https://anthropic-up.test",
  ...extra,
});

export interface Seeded {
  workspaceId: string;
  keyId: string;
  rawKey: string;
}

let counter = 0;

export async function seed(
  opts: {
    agentId?: string | null;
    revoked?: boolean;
    providers?: Array<{ provider: string; baseUrl?: string | null }>;
    webhook?: { url: string; secret: string };
  } = {},
): Promise<Seeded> {
  const workspaceId = `ws_${Date.now()}_${counter++}`;
  const key = await generateGatewayKey();
  await env.DB.prepare(
    "INSERT INTO workspaces (id, name, webhook_url, webhook_secret_enc) VALUES (?,?,?,?)",
  )
    .bind(
      workspaceId,
      "test",
      opts.webhook?.url ?? null,
      opts.webhook ? await encryptSecret(opts.webhook.secret, workspaceId, env.VAULT_KEY) : null,
    )
    .run();
  await env.DB.prepare(
    "INSERT INTO gateway_keys (id, workspace_id, secret_hash, name, agent_id, revoked_at) VALUES (?,?,?,?,?,?)",
  )
    .bind(
      key.keyId,
      workspaceId,
      key.secretHash,
      "k",
      opts.agentId ?? null,
      opts.revoked ? "2026-01-01T00:00:00Z" : null,
    )
    .run();
  const providers = opts.providers ?? [{ provider: "openai" }, { provider: "anthropic" }];
  for (const p of providers) {
    await env.DB.prepare(
      "INSERT INTO provider_credentials (workspace_id, provider, base_url, secret_enc) VALUES (?,?,?,?)",
    )
      .bind(
        workspaceId,
        p.provider,
        p.baseUrl ?? null,
        await encryptSecret(PROVIDER_KEY, workspaceId, env.VAULT_KEY),
      )
      .run();
  }
  return { workspaceId, keyId: key.keyId, rawKey: key.rawKey };
}

export interface FakeBudget extends WorkspaceBudgetRpc {
  events: string[];
  reserves: ReserveInput[];
  settles: SettleInput[];
}

export function fakeBudget(
  opts: {
    refuse?: string;
    /** Alerts returned with a refusal (the one-time 100% "blocked" alert). */
    blockAlerts?: ThresholdAlert[];
    alerts?: ThresholdAlert[];
    onSettle?: () => Promise<void>;
  } = {},
): FakeBudget {
  const b: FakeBudget = {
    events: [],
    reserves: [],
    settles: [],
    async reserve(input): Promise<ReserveResult> {
      b.events.push("reserve");
      b.reserves.push(input);
      if (opts.refuse) {
        return {
          allowed: false,
          reason: opts.refuse,
          capId: "cap1",
          scope: "workspace",
          ...(opts.blockAlerts ? { alerts: opts.blockAlerts } : {}),
        };
      }
      return {
        allowed: true,
        reservationId: "res1",
        reservedUsd: input.amountUsd,
        period: "2026-11",
      };
    },
    async settle(input): Promise<SettleResult> {
      b.events.push("settle");
      b.settles.push(input);
      await opts.onSettle?.();
      return { alerts: opts.alerts ?? [] };
    },
    async setCap() {
      throw new Error("unused");
    },
    async deleteCap() {
      return false;
    },
    async listCaps() {
      return [];
    },
  };
  return b;
}

export const RESERVED_USD = 0.5;

export function fakePricing(): ProxyDeps["pricing"] & {
  calls: Array<Record<string, unknown>>;
  worstCalls: Array<Record<string, unknown>>;
} {
  const calls: Array<Record<string, unknown>> = [];
  const worstCalls: Array<Record<string, unknown>> = [];
  return {
    calls,
    worstCalls,
    worstCaseCostUsd(o) {
      worstCalls.push(o as unknown as Record<string, unknown>);
      return {
        costUsd: RESERVED_USD,
        inputTokens: 10,
        outputTokens: 10,
        price: { inputPer1M: 1, outputPer1M: 1, cachedInputPer1M: 1, source: "exact" },
      };
    },
    actualCostUsd(o) {
      calls.push(o as unknown as Record<string, unknown>);
      // $1 per 1M tokens of any kind: easy to assert.
      const t =
        o.inputTokens + o.outputTokens + (o.cachedInputTokens ?? 0) + (o.cacheWriteTokens ?? 0);
      return { costUsd: t / 1_000_000 };
    },
  };
}

export interface UpstreamCall {
  url: string;
  headers: Headers;
  body: string;
  init: RequestInit;
}

export function fakeFetch(handler: (call: UpstreamCall) => Response | Promise<Response>) {
  const calls: UpstreamCall[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: UpstreamCall = {
      url: typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : "",
      init: init ?? {},
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fn, calls };
}

export function fakeCtx() {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p.catch(() => undefined));
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return {
    ctx,
    /** Wait for every waitUntil promise, including ones added while waiting. */
    async flush() {
      let seen = 0;
      while (seen < pending.length) {
        seen = pending.length;
        await Promise.all(pending);
      }
    },
  };
}

export function sse(...events: Array<string | object>): string {
  return events
    .map((e) => (typeof e === "string" ? `data: ${e}\n\n` : `data: ${JSON.stringify(e)}\n\n`))
    .join("");
}

export function sseResponse(text: string, chunkSize = 17): Response {
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize));
      c.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
}

export function post(
  path: string,
  rawKey: string | null,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  const h: Record<string, string> = { "content-type": "application/json", ...headers };
  if (rawKey && !("x-api-key" in h) && !("authorization" in h))
    h.authorization = `Bearer ${rawKey}`;
  return new Request(`https://gw.test${path}`, {
    method: "POST",
    headers: h,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export async function auditRows(workspaceId: string) {
  const r = await env.DB.prepare("SELECT * FROM audit WHERE workspace_id = ? ORDER BY id")
    .bind(workspaceId)
    .all<Record<string, unknown>>();
  return r.results;
}

export const chatBody = {
  model: "gpt-4o",
  messages: [{ role: "user", content: "hi" }],
  max_tokens: 50,
};
export const msgBody = {
  model: "claude-sonnet-4-5",
  max_tokens: 50,
  messages: [{ role: "user", content: "hi" }],
};

export const jsonResponse = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
