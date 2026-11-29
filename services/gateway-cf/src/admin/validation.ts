import type { CapInput, CapScope, Provider } from "../types";
import { AdminHttpError } from "./http";
import { isBlockedHost } from "../proxy/hosts";

const VALID_PROVIDERS = new Set<Provider>(["openai", "anthropic", "openai_compatible"]);
const VALID_CAP_SCOPES = new Set<CapScope>(["workspace", "agent", "key"]);

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function requireNonEmptyString(
  value: unknown,
  code: string,
  maxLength: number,
  options: { trim?: boolean; minLength?: number } = {},
): string {
  if (typeof value !== "string") {
    throw new AdminHttpError(400, code);
  }
  const normalized = options.trim === false ? value : value.trim();
  const minLength = options.minLength ?? 1;
  if (
    normalized.length < minLength ||
    normalized.length > maxLength ||
    hasControlChars(normalized)
  ) {
    throw new AdminHttpError(400, code);
  }
  return normalized;
}

/**
 * Validates that a URL uses HTTPS and targets a public domain name
 * (blocking localhost, IP literals, private/link-local/metadata hosts).
 */
export function validatePublicHttpsUrl(raw: unknown, code: string): string {
  const trimmed = requireNonEmptyString(raw, code, 2048);

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AdminHttpError(400, code);
  }

  if (parsed.protocol !== "https:") {
    throw new AdminHttpError(400, code);
  }
  if (parsed.username !== "" || parsed.password !== "" || parsed.hash !== "") {
    throw new AdminHttpError(400, code);
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new AdminHttpError(400, code);
  }

  return parsed.toString();
}

export function validatePathParam(raw: string, code: string, maxLength = 128): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new AdminHttpError(400, code);
  }
  if (decoded.length === 0 || decoded.length > maxLength || hasControlChars(decoded)) {
    throw new AdminHttpError(400, code);
  }
  return decoded;
}

export function parseProviderParam(raw: string): Provider {
  const provider = validatePathParam(raw, "invalid_provider", 32) as Provider;
  if (!VALID_PROVIDERS.has(provider)) {
    throw new AdminHttpError(400, "invalid_provider");
  }
  return provider;
}

export function parseCreateWorkspaceBody(body: Record<string, unknown>): { name: string } {
  return {
    name: requireNonEmptyString(body.name, "invalid_name", 128),
  };
}

export function parseCreateKeyBody(body: Record<string, unknown>): {
  name: string;
  agentId: string | null;
} {
  const name = requireNonEmptyString(body.name, "invalid_name", 128);

  let agentId: string | null = null;
  if (body.agentId !== undefined && body.agentId !== null) {
    agentId = requireNonEmptyString(body.agentId, "invalid_agent_id", 128);
  }

  return { name, agentId };
}

export function parsePutProviderBody(
  provider: Provider,
  body: Record<string, unknown>,
): { apiKey: string; baseUrl: string | null } {
  const apiKey = requireNonEmptyString(body.apiKey, "invalid_api_key", 2048);

  if (provider === "openai_compatible") {
    const baseUrl = validatePublicHttpsUrl(body.baseUrl, "invalid_base_url");
    return { apiKey, baseUrl };
  }

  if (body.baseUrl !== undefined && body.baseUrl !== null) {
    throw new AdminHttpError(400, "base_url_not_allowed");
  }

  return { apiKey, baseUrl: null };
}

export function parsePutWebhookBody(body: Record<string, unknown>): {
  url: string;
  secret: string;
} {
  const url = validatePublicHttpsUrl(body.url, "invalid_webhook_url");
  const secret = requireNonEmptyString(body.secret, "invalid_webhook_secret", 128, {
    trim: false,
    minLength: 16,
  });
  return { url, secret };
}

export function parsePutCapBody(body: Record<string, unknown>): CapInput {
  if (typeof body.scope !== "string" || !VALID_CAP_SCOPES.has(body.scope as CapScope)) {
    throw new AdminHttpError(400, "invalid_scope");
  }
  const scope = body.scope as CapScope;

  let scopeId: string | null;
  if (scope === "workspace") {
    if (body.scopeId !== undefined && body.scopeId !== null) {
      throw new AdminHttpError(400, "invalid_scope_id");
    }
    scopeId = null;
  } else {
    scopeId = requireNonEmptyString(body.scopeId, "invalid_scope_id", 128);
  }

  if (
    typeof body.limitUsd !== "number" ||
    !Number.isFinite(body.limitUsd) ||
    body.limitUsd <= 0 ||
    body.limitUsd > 1_000_000
  ) {
    throw new AdminHttpError(400, "invalid_limit_usd");
  }

  let warnPct: number | undefined;
  if (body.warnPct !== undefined) {
    if (
      typeof body.warnPct !== "number" ||
      !Number.isInteger(body.warnPct) ||
      body.warnPct < 1 ||
      body.warnPct > 100
    ) {
      throw new AdminHttpError(400, "invalid_warn_pct");
    }
    warnPct = body.warnPct;
  }

  return {
    scope,
    scopeId,
    limitUsd: body.limitUsd,
    ...(warnPct !== undefined ? { warnPct } : {}),
  };
}

function parseIsoTimestamp(raw: string): number {
  if (!ISO_DATE_RE.test(raw)) {
    throw new AdminHttpError(400, "invalid_date_range");
  }
  // Reject calendar rollovers such as 2026-02-31 that Date.parse accepts silently.
  const parts = raw.slice(0, 10).split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (year === undefined || month === undefined || day === undefined) {
    throw new AdminHttpError(400, "invalid_date_range");
  }
  const cal = new Date(Date.UTC(year, month - 1, day));
  if (
    cal.getUTCFullYear() !== year ||
    cal.getUTCMonth() + 1 !== month ||
    cal.getUTCDate() !== day
  ) {
    throw new AdminHttpError(400, "invalid_date_range");
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    throw new AdminHttpError(400, "invalid_date_range");
  }
  return ms;
}

export function parseUsageWindow(url: URL, now: Date = new Date()): { from: string; to: string } {
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");

  const defaultFromMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0);
  const defaultToMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0);

  const fromMs = fromParam !== null ? parseIsoTimestamp(fromParam) : defaultFromMs;
  const toMs = toParam !== null ? parseIsoTimestamp(toParam) : defaultToMs;

  if (fromMs > toMs) {
    throw new AdminHttpError(400, "invalid_date_range");
  }

  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
  };
}
