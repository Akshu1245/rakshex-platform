import type { Env } from "../env";
import { timingSafeEqual } from "../crypto";

export const MAX_BODY_BYTES = 64 * 1024;

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
} as const;

export class AdminHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly headers?: Record<string, string>,
  ) {
    super(code);
    this.name = "AdminHttpError";
  }
}

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

export function errorResponse(
  status: number,
  code: string,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse(status, { error: code }, extraHeaders);
}

/** Constant-time bearer authentication against env.ADMIN_TOKEN. */
export function isAuthorizedAdmin(request: Request, env: Env): boolean {
  const expected = env.ADMIN_TOKEN;
  if (typeof expected !== "string" || expected.length === 0) return false;

  const auth = request.headers.get("authorization");
  if (!auth) return false;

  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match || !match[1]) return false;

  return timingSafeEqual(match[1], expected);
}

function isAllowedContentType(contentTypeHeader: string | null): boolean {
  if (!contentTypeHeader) return true;
  const mediaType = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mediaType) return true;
  return (
    mediaType === "application/json" || mediaType.endsWith("+json") || mediaType === "text/plain"
  );
}

async function readBodyLimited(request: Request, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new AdminHttpError(400, "body_too_large");
    }
  }

  if (!request.body) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new AdminHttpError(400, "body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/** Reads and parses a JSON object body up to 64 KB. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  if (!isAllowedContentType(request.headers.get("content-type"))) {
    throw new AdminHttpError(400, "invalid_content_type");
  }

  const bytes = await readBodyLimited(request, MAX_BODY_BYTES);
  if (bytes.byteLength === 0) {
    throw new AdminHttpError(400, "invalid_json");
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    throw new AdminHttpError(400, "invalid_json");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AdminHttpError(400, "invalid_json_object");
  }

  return parsed as Record<string, unknown>;
}
