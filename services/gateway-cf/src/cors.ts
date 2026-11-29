/**
 * CORS for the browser console on rakshex.in. Applies only to the self-serve
 * routes (/v1/rakshex/budget and /v1/rakshex/workspace/*). Auth is a bearer
 * token, never a cookie, so no credentials mode is used.
 *
 * The proxy routes (/v1/chat/completions, /v1/messages) and the admin API get
 * no CORS: a gateway key or admin token must never be used from a web page.
 */

export const CONSOLE_ORIGINS = new Set([
  "https://www.rakshex.in",
  "https://rakshex.in",
  "http://localhost:3000",
  "http://localhost:3001",
]);

export function isConsolePath(pathname: string): boolean {
  return (
    pathname === "/v1/rakshex/budget" ||
    pathname === "/v1/rakshex/workspace" ||
    pathname.startsWith("/v1/rakshex/workspace/")
  );
}

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  return origin && CONSOLE_ORIGINS.has(origin) ? origin : null;
}

/** Answer a CORS preflight. 204 for an allowed origin, 403 otherwise. */
export function preflight(request: Request): Response {
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, PUT, POST, DELETE",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "600",
      vary: "Origin",
    },
  });
}

/** Add CORS headers to a response for an allowed origin. */
export function withCors(request: Request, res: Response): Response {
  const origin = allowedOrigin(request);
  if (!origin) return res;
  const out = new Response(res.body, res);
  out.headers.set("access-control-allow-origin", origin);
  out.headers.append("vary", "Origin");
  return out;
}
