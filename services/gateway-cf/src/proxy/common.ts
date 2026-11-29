/**
 * Shared proxy pipeline for /v1/chat/completions and /v1/messages.
 * Request path: ARCHITECTURE.md. Behaviour ported from
 * apps/api/services/gateway/{openAiProxy,anthropicProxy}.ts.
 */
import type { Env } from "../env";
import { budgetFor } from "../env";
import { authenticate } from "../auth";
import { requestIdFrom, writeAudit, type AuditInput, MAX_MODEL } from "../audit";
import { decryptSecret } from "../crypto";
import { sendThresholdAlerts } from "../webhook";
import * as realPricing from "../pricing";
import type {
  ActualUsage,
  Provider,
  ThresholdAlert,
  WorkspaceBudgetRpc,
  WorstCase,
} from "../types";
import { parsePublicHttpsUrl } from "./hosts";
import {
  anthropicCollector,
  extractAnthropicUsage,
  extractEmbeddingsUsage,
  extractOpenAiUsage,
  extractResponsesUsage,
  openAiCollector,
  responsesCollector,
  type Usage,
} from "./usage";

/**
 * Which API the call is for. kind decides auth headers and error format;
 * route decides path, body checks and usage format.
 */
export type Route = "chat" | "messages" | "responses" | "embeddings";

/**
 * Responses API: input the gateway cannot see when the call continues a
 * stored conversation (previous_response_id / conversation). Reserved on top
 * of the visible input so the cap holds; settled at the real usage.
 */
export const STORED_CONTEXT_ALLOWANCE = 128_000;

/** Responses API tools billed outside token usage: refused (the cap must hold). */
const BILLED_TOOL_RE =
  /^(web_search|file_search|code_interpreter|image_generation|computer_use|mcp)/;

export const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_UPSTREAM_ERROR_CHARS = 8_192;
const UPSTREAM_TIMEOUT_MS = 120_000;
const MAX_AGENT_ID = 128;

/** Everything the handlers touch outside the request. Tests replace these. */
export interface ProxyDeps {
  budget(workspaceId: string): WorkspaceBudgetRpc;
  pricing: {
    worstCaseCostUsd(o: {
      model: string;
      provider: Provider | null;
      promptPayload: unknown;
      maxOutputTokens?: number | null;
      extraInputTokens?: number;
    }): WorstCase;
    actualCostUsd(o: { model: string; provider: Provider | null } & ActualUsage): {
      costUsd: number;
    };
  };
  fetch: typeof fetch;
  now(): number;
}

/**
 * Calls per minute per gateway key, enforced in the workspace Durable Object
 * during reserve. One runaway agent or leaked key must not use up the shared
 * free-plan quota. (Cloudflare's rate-limiting binding was tried first: it did
 * not limit at all in a 200-call live test, so it is not used.)
 */
export const RATE_LIMIT_PER_MINUTE = 60;

export type Kind = "openai" | "anthropic";

const OPENAI_PATH: Record<Route, string> = {
  chat: "/chat/completions",
  responses: "/responses",
  embeddings: "/embeddings",
  messages: "/messages", // unused: Anthropic has its own base URL
};

function defaultDeps(env: Env): ProxyDeps {
  return {
    budget: (workspaceId) => budgetFor(env, workspaceId) as unknown as WorkspaceBudgetRpc,
    pricing: {
      worstCaseCostUsd: realPricing.worstCaseCostUsd,
      actualCostUsd: realPricing.actualCostUsd,
    },
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
  };
}

// ---------------------------------------------------------------- errors

function errorResponse(
  kind: Kind,
  status: number,
  code: string,
  message: string,
  requestId: string,
  openAiType?: string,
): Response {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-request-id": requestId,
  };
  if (kind === "openai") {
    const type = openAiType ?? (status >= 500 ? "api_error" : "invalid_request_error");
    return new Response(JSON.stringify({ error: { message, type, param: null, code } }), {
      status,
      headers,
    });
  }
  const type =
    status === 401
      ? "authentication_error"
      : status === 403
        ? "permission_error"
        : status === 413
          ? "request_too_large"
          : status === 429
            ? "rate_limit_error"
            : status >= 400 && status < 500
              ? "invalid_request_error"
              : "api_error";
  return new Response(JSON.stringify({ type: "error", error: { type, message } }), {
    status,
    headers,
  });
}

// ---------------------------------------------------------------- helpers

async function readBodyLimited(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function agentHeader(headers: Headers): string | null | "invalid" {
  const raw = headers.get("x-rakshex-agent-id")?.trim();
  if (!raw) return null;
  if (raw.length > MAX_AGENT_ID || !/^[A-Za-z0-9._:/@-]+$/.test(raw)) return "invalid";
  return raw;
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

const logErr = (what: string, err: unknown) =>
  console.error(what, err instanceof Error ? err.message : "error");

// ---------------------------------------------------------------- pipeline

interface CredentialRow {
  base_url: string | null;
  secret_enc: string;
}

export async function handleProxy(
  kind: Kind,
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  overrides?: Partial<ProxyDeps>,
  route: Route = kind === "anthropic" ? "messages" : "chat",
): Promise<Response> {
  const deps: ProxyDeps = { ...defaultDeps(env), ...overrides };
  const startedAt = deps.now();
  const requestId = requestIdFrom(req.headers);
  const fail = (status: number, code: string, message: string, openAiType?: string) =>
    errorResponse(kind, status, code, message, requestId, openAiType);

  // The provider comes from the route and a header, so it is known before auth.
  // Passing it lets authenticate fetch the key and the credential in one query.
  // An invalid header is still reported after auth (step 3), as before.
  const providerHeader =
    kind === "openai"
      ? (req.headers.get("x-rakshex-provider") ?? "openai").trim().toLowerCase()
      : "anthropic";
  const knownProvider: Provider | undefined =
    providerHeader === "openai" ||
    providerHeader === "openai_compatible" ||
    providerHeader === "anthropic"
      ? providerHeader
      : undefined;

  // 1. Authenticate.
  let auth;
  try {
    auth = await authenticate(req.headers, env, ctx, knownProvider);
  } catch (err) {
    logErr("gateway auth unavailable", err);
    return fail(503, "gateway_auth_unavailable", "Gateway authentication is unavailable");
  }
  if (!auth) {
    return fail(401, "invalid_api_key", "A valid Rakshex gateway key is required");
  }

  // 2. Body.
  let text: string | null;
  try {
    text = await readBodyLimited(req, MAX_BODY_BYTES);
  } catch {
    return fail(400, "invalid_request", "The request body could not be read");
  }
  if (text === null) {
    return fail(413, "request_too_large", "The request body exceeds 4 MB");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(400, "invalid_json", "The request body is not valid JSON");
  }
  if (!isRecord(parsed)) return fail(400, "invalid_request", "The request body must be an object");
  const body = parsed;
  const model = body.model;
  if (typeof model !== "string" || model.length === 0 || model.length > 256) {
    return fail(400, "invalid_request", "A model name (max 256 characters) is required");
  }
  const messages = body.messages;
  let extraInputTokens = 0;
  if (route === "chat" || route === "messages") {
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 1_000) {
      return fail(400, "invalid_request", "messages must be a non-empty array (max 1000)");
    }
  } else {
    const input = body.input;
    const okInput =
      (typeof input === "string" && input.length > 0) ||
      (Array.isArray(input) &&
        input.length > 0 &&
        input.length <= (route === "embeddings" ? 2_048 : 1_000));
    if (!okInput) {
      return fail(400, "invalid_request", "input must be a non-empty string or array");
    }
  }
  if (route === "responses") {
    // Usage of a background response arrives later, outside this request.
    if (body.background === true) {
      return fail(
        400,
        "unsupported_parameter",
        "background responses are not supported through Budget Lock (usage would arrive after the call)",
      );
    }
    // Hosted tools are billed per call, outside token usage: the cap could not hold.
    if (Array.isArray(body.tools)) {
      for (const t of body.tools) {
        const type = isRecord(t) && typeof t.type === "string" ? t.type : "";
        if (BILLED_TOOL_RE.test(type)) {
          return fail(
            400,
            "unsupported_tool",
            `The ${type} tool is billed outside token usage and is not supported through Budget Lock. Use function tools.`,
          );
        }
      }
    }
    if (body.previous_response_id != null || body.conversation != null) {
      extraInputTokens = STORED_CONTEXT_ALLOWANCE;
    }
  }
  if (route === "embeddings" && body.stream === true) {
    return fail(400, "invalid_request", "embeddings do not stream");
  }
  const stream = body.stream === true;
  // OpenAI `n`: the provider bills every choice, so the output allowance is per choice.
  let choices = 1;
  if (route === "chat" && body.n !== undefined && body.n !== null) {
    if (typeof body.n !== "number" || !Number.isInteger(body.n) || body.n < 1 || body.n > 128) {
      return fail(400, "invalid_request", "n must be an integer from 1 to 128");
    }
    choices = body.n;
  }
  let maxOutput: number | null = null;
  if (kind === "anthropic") {
    const mt = body.max_tokens;
    if (typeof mt !== "number" || !Number.isInteger(mt) || mt <= 0 || mt > 131_072) {
      return fail(400, "invalid_request", "max_tokens must be a positive integer");
    }
    maxOutput = mt;
  } else if (route === "embeddings") {
    maxOutput = 0; // embeddings produce no output tokens
  } else if (route === "responses") {
    const v = body.max_output_tokens;
    if (typeof v === "number" && Number.isInteger(v) && v > 0) maxOutput = v;
  } else {
    for (const field of ["max_completion_tokens", "max_tokens"]) {
      const v = body[field];
      if (typeof v === "number" && Number.isInteger(v) && v > 0) {
        maxOutput = v;
        break;
      }
    }
  }

  // 3. Provider and credential (before reserving, so there is nothing to release).
  let provider: Provider = "anthropic";
  if (kind === "openai") {
    const p = (req.headers.get("x-rakshex-provider") ?? "openai").trim().toLowerCase();
    if (p !== "openai" && p !== "openai_compatible") {
      return fail(
        400,
        "unsupported_provider",
        "Only openai and openai_compatible are supported on this route",
      );
    }
    provider = p;
  }

  // 4. Agent scope.
  const requested = agentHeader(req.headers);
  if (requested === "invalid") {
    return fail(400, "invalid_agent_id", "x-rakshex-agent-id is invalid (max 128 characters)");
  }
  if (auth.boundAgentId && requested && requested !== auth.boundAgentId) {
    return fail(
      403,
      "agent_scope_mismatch",
      "API key is restricted to another agent",
      "policy_error",
    );
  }
  const agentId = auth.boundAgentId ?? requested;

  let apiKey: string;
  let upstreamUrl: string;
  try {
    const cred =
      auth.credential !== undefined
        ? auth.credential
        : await env.DB.prepare(
            "SELECT base_url, secret_enc FROM provider_credentials WHERE workspace_id = ? AND provider = ?",
          )
            .bind(auth.workspaceId, provider)
            .first<CredentialRow>();
    if (!cred) {
      return fail(400, "provider_not_configured", `No ${provider} credential is configured`);
    }
    if (provider === "openai") {
      upstreamUrl = `${trimSlash(env.OPENAI_BASE_URL ?? "https://api.openai.com/v1")}${OPENAI_PATH[route]}`;
    } else if (provider === "anthropic") {
      upstreamUrl = `${trimSlash(env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com")}/v1/messages`;
    } else {
      // Re-validated on every request: the stored value is not trusted.
      const url = cred.base_url ? parsePublicHttpsUrl(cred.base_url) : null;
      if (!url) {
        return fail(
          400,
          "invalid_provider_url",
          "The openai_compatible base URL must be a public https URL",
        );
      }
      url.search = "";
      url.hash = "";
      upstreamUrl = `${trimSlash(url.toString())}${OPENAI_PATH[route]}`;
    }
    apiKey = await decryptSecret(cred.secret_enc, auth.workspaceId, env.VAULT_KEY);
  } catch (err) {
    logErr("provider credential unavailable", err);
    return fail(503, "provider_unavailable", "The provider credential is unavailable");
  }

  // 5. Price the worst case and reserve it. Fail closed.
  // Price direct OpenAI and Anthropic calls at that provider's own list price, so
  // RaksHex spend matches the partner's bill. An openai_compatible host can be any
  // vendor, so it keeps the conservative rule (highest matching price across
  // providers). A model missing from the provider's list still falls back to the
  // highest matching price, so a scoped lookup is never cheaper than the truth.
  // The apps/api reference passes null for the OpenAI route (about 10% high for
  // gpt-4o-mini, Azure's price); see ARCHITECTURE.md "Differences".
  const pricingProvider: Provider | null =
    provider === "anthropic" ? "anthropic" : provider === "openai" ? "openai" : null;
  const budget = deps.budget(auth.workspaceId);
  let reservedUsd: number;
  try {
    const worst = deps.pricing.worstCaseCostUsd({
      model,
      provider: pricingProvider,
      promptPayload:
        route === "messages"
          ? { system: body.system, messages, tools: body.tools }
          : route === "chat"
            ? { messages, tools: body.tools }
            : route === "responses"
              ? { instructions: body.instructions, input: body.input, tools: body.tools }
              : { input: body.input },
      extraInputTokens,
      // Per-choice limit times choices; null means the default allowance (also per choice).
      maxOutputTokens: (maxOutput ?? realPricing.DEFAULT_OUTPUT_ALLOWANCE) * choices,
    });
    if (!Number.isFinite(worst.costUsd) || worst.costUsd < 0) throw new Error("bad estimate");
    reservedUsd = worst.costUsd;
  } catch (err) {
    logErr("pricing unavailable", err);
    return fail(
      503,
      "enforcement_unavailable",
      "Budget enforcement is unavailable; request blocked fail-closed",
      "policy_error",
    );
  }

  const baseAudit = {
    workspaceId: auth.workspaceId,
    requestId,
    keyId: auth.keyId,
    agentId,
    provider,
    model: model.slice(0, MAX_MODEL),
    reservedUsd,
  };
  const audit = (extra: Partial<AuditInput> & Pick<AuditInput, "decision">) =>
    writeAudit(env, { ...baseAudit, latencyMs: deps.now() - startedAt, ...extra }).catch((err) =>
      logErr("audit write failed", err),
    );

  let reservationId: string;
  try {
    const res = await budget.reserve({
      requestId,
      keyId: auth.keyId,
      agentId,
      amountUsd: reservedUsd,
      ratePerMinute: RATE_LIMIT_PER_MINUTE,
    });
    if (!res.allowed && "rateLimited" in res) {
      // No audit write: the point is to spend nothing on a flood.
      const r429 = fail(429, "rakshex_rate_limited", res.reason, "rate_limit_error");
      r429.headers.set("retry-after", String(res.retryAfterSec));
      return r429;
    }
    if (!res.allowed) {
      ctx.waitUntil(audit({ decision: "blocked", reason: res.reason }));
      if (res.alerts?.length) {
        ctx.waitUntil(sendThresholdAlerts(env, auth.workspaceId, res.alerts, deps.fetch));
      }
      return fail(403, "rakshex_budget_blocked", res.reason, "policy_error");
    }
    reservationId = res.reservationId;
  } catch (err) {
    logErr("budget reserve failed", err);
    return fail(
      503,
      "enforcement_unavailable",
      "Budget enforcement is unavailable; request blocked fail-closed",
      "policy_error",
    );
  }

  // Settle once; deliver alerts after. Settle failures are logged: the Durable
  // Object charges an unsettled reservation at its reserved amount on expiry.
  let settled = false;
  const settle = async (actualUsd: number): Promise<ThresholdAlert[]> => {
    if (settled) return [];
    settled = true;
    try {
      const r = await budget.settle({ reservationId, actualUsd });
      return r.alerts ?? [];
    } catch (err) {
      logErr("budget settle failed", err);
      return [];
    }
  };
  const afterSettle = async (alerts: ThresholdAlert[], a: Parameters<typeof audit>[0]) => {
    await audit(a);
    if (alerts.length) await sendThresholdAlerts(env, auth.workspaceId, alerts, deps.fetch);
  };

  // 6. Build and send the upstream request.
  const upstreamBody: Record<string, unknown> = { ...body };
  // Hard ceiling per call: with no output limit from the client, the provider
  // could answer past the reservation and the spend would pass the cap. Send
  // the same allowance the reservation was priced at. OpenAI's current field
  // is max_completion_tokens; other OpenAI-compatible hosts take max_tokens.
  // (Anthropic requires max_tokens, so it is always set.)
  if (route === "chat" && maxOutput === null) {
    const field = provider === "openai" ? "max_completion_tokens" : "max_tokens";
    upstreamBody[field] = realPricing.DEFAULT_OUTPUT_ALLOWANCE;
  }
  if (route === "responses" && maxOutput === null) {
    upstreamBody.max_output_tokens = realPricing.DEFAULT_OUTPUT_ALLOWANCE;
  }
  if (route === "chat" && stream) {
    const existing = isRecord(body.stream_options) ? body.stream_options : {};
    upstreamBody.stream_options = { ...existing, include_usage: true };
  }
  // Fresh header set: client auth and every x-rakshex-* header are dropped.
  const headers = new Headers({
    "content-type": "application/json",
    "user-agent": "Rakshex-Gateway/1.0",
    "x-request-id": requestId,
  });
  if (kind === "openai") {
    headers.set("authorization", `Bearer ${apiKey}`);
  } else {
    headers.set("x-api-key", apiKey);
    headers.set("anthropic-version", req.headers.get("anthropic-version") ?? "2023-06-01");
    const beta = req.headers.get("anthropic-beta");
    if (beta) headers.set("anthropic-beta", beta);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await deps.fetch(upstreamUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(upstreamBody),
      signal: controller.signal,
      // A redirect would bypass the host check and could carry the provider key elsewhere.
      redirect: "manual",
    });
  } catch (err) {
    clearTimeout(timer);
    const timedOut = controller.signal.aborted;
    logErr("upstream request failed", err);
    const alerts = await settle(0);
    ctx.waitUntil(
      afterSettle(alerts, {
        decision: "errored",
        reason: timedOut ? "upstream_timeout" : "upstream_error",
      }),
    );
    return fail(
      502,
      timedOut ? "upstream_timeout" : "upstream_error",
      timedOut ? "The upstream provider timed out" : "The upstream provider request failed",
    );
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    clearTimeout(timer);
    await upstream.body?.cancel().catch(() => undefined);
    const alerts = await settle(0);
    ctx.waitUntil(
      afterSettle(alerts, { decision: "errored", reason: "upstream_redirect_refused" }),
    );
    return fail(
      502,
      "upstream_redirect_refused",
      "The upstream provider returned a redirect, which the gateway does not follow",
    );
  }

  if (!upstream.ok) {
    clearTimeout(timer);
    let errText = "";
    try {
      errText = (await upstream.text()).slice(0, MAX_UPSTREAM_ERROR_CHARS);
    } catch {
      // Pass through an empty body.
    }
    const alerts = await settle(0);
    ctx.waitUntil(
      afterSettle(alerts, { decision: "errored", reason: `upstream_${upstream.status}` }),
    );
    return new Response(errText, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    });
  }

  // 7. Success. Cost: actual usage, or the reserved amount if the provider sent none.
  const costOf = (usage: Usage | undefined): number => {
    if (!usage) return reservedUsd;
    try {
      const c = deps.pricing.actualCostUsd({
        model,
        provider: pricingProvider,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cachedInputTokens: usage.cacheReadTokens || undefined,
        cacheWriteTokens: usage.cacheWriteTokens || undefined,
      }).costUsd;
      return Number.isFinite(c) && c >= 0 ? c : reservedUsd;
    } catch (err) {
      logErr("actual cost failed, settling at reserved", err);
      return reservedUsd;
    }
  };
  const finish = async (usage: Usage | undefined, reason: string | null) => {
    const actualUsd = costOf(usage);
    // Settle FIRST. Audit and alerts follow and can never change the response.
    const alerts = await settle(actualUsd);
    await afterSettle(alerts, {
      decision: "allowed",
      reason,
      actualUsd,
      inputTokens: usage?.inputTokens,
      outputTokens: usage?.outputTokens,
      cacheReadTokens: usage?.cacheReadTokens,
      cacheWriteTokens: usage?.cacheWriteTokens,
    });
  };
  const okHeaders = (contentType: string) => ({
    "content-type": contentType,
    "cache-control": "no-store",
    "x-request-id": requestId,
  });

  if (!stream) {
    let payloadText: string;
    try {
      payloadText = await upstream.text();
    } catch (err) {
      // The provider accepted the call; charge the reservation rather than $0.
      clearTimeout(timer);
      logErr("upstream body read failed", err);
      ctx.waitUntil(finish(undefined, "upstream_body_unreadable"));
      return fail(502, "upstream_error", "The upstream provider response could not be read");
    }
    clearTimeout(timer);
    let usage: Usage | undefined;
    try {
      const payload: unknown = JSON.parse(payloadText);
      usage =
        route === "messages"
          ? extractAnthropicUsage(payload)
          : route === "responses"
            ? extractResponsesUsage(payload)
            : route === "embeddings"
              ? extractEmbeddingsUsage(payload)
              : extractOpenAiUsage(payload);
    } catch {
      usage = undefined;
    }
    // Settle before returning; audit and alerts run in the background.
    const actualUsd = costOf(usage);
    const alerts = await settle(actualUsd);
    ctx.waitUntil(
      afterSettle(alerts, {
        decision: "allowed",
        reason: usage ? null : "no_usage_settled_reserved",
        actualUsd,
        inputTokens: usage?.inputTokens,
        outputTokens: usage?.outputTokens,
        cacheReadTokens: usage?.cacheReadTokens,
        cacheWriteTokens: usage?.cacheWriteTokens,
      }),
    );
    return new Response(payloadText, {
      status: 200,
      headers: okHeaders(upstream.headers.get("content-type") ?? "application/json"),
    });
  }

  // Streaming: bytes pass through unchanged; usage is read from a side copy.
  // The upstream timeout covers only the wait for the first response. A long
  // stream that is still sending must not be cut at 120 s; it ends when the
  // provider finishes or the client disconnects.
  clearTimeout(timer);
  if (!upstream.body) {
    clearTimeout(timer);
    ctx.waitUntil(finish(undefined, "stream_body_missing"));
    return fail(502, "upstream_error", "The upstream provider returned no stream");
  }
  const collector =
    route === "messages"
      ? anthropicCollector()
      : route === "responses"
        ? responsesCollector()
        : openAiCollector();
  const decoder = new TextDecoder();
  const ts = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controllerOut) {
      controllerOut.enqueue(chunk);
      try {
        collector.feed(decoder.decode(chunk, { stream: true }));
      } catch {
        // Usage capture must never break the stream.
      }
    },
    flush() {
      try {
        collector.feed(decoder.decode());
        collector.end();
      } catch {
        // Ignore.
      }
    },
  });
  // pipeTo rejects if the client disconnects (readable side cancelled): either
  // way we settle, at the reserved amount when no usage arrived.
  const pump = upstream.body.pipeTo(ts.writable).then(
    () => true,
    () => false,
  );
  ctx.waitUntil(
    pump.then(async (completed) => {
      clearTimeout(timer);
      if (!completed) {
        try {
          collector.end();
        } catch {
          // Ignore.
        }
      }
      const usage = collector.result();
      await finish(
        usage,
        usage ? null : completed ? "no_usage_settled_reserved" : "stream_aborted_settled_reserved",
      );
    }),
  );
  return new Response(ts.readable, {
    status: 200,
    headers: {
      ...okHeaders(upstream.headers.get("content-type") ?? "text/event-stream"),
      "x-accel-buffering": "no",
    },
  });
}
