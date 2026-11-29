/**
 * gateway-cf entry: routing only. Owner: coordinator.
 * Behaviour lives in the owning modules (see ARCHITECTURE.md).
 */
import type { Env } from "./env";
import { handleChatCompletions } from "./proxy/openai";
import { handleMessages } from "./proxy/anthropic";
import { handleResponses } from "./proxy/responses";
import { handleEmbeddings } from "./proxy/embeddings";
import { handleAdmin } from "./admin/router";
import { handleGithubLeaks } from "./leaks/github";
import { handleSelfServeBudget } from "./selfserve";
import { isConsolePath, preflight, withCors } from "./cors";
import { runRetention } from "./retention";
import { handleOwner } from "./owner/router";

export { WorkspaceBudget } from "./budget/WorkspaceBudget";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/health" && request.method === "GET") return json(200, { ok: true });

    // Browser console on rakshex.in: CORS on the self-serve routes only.
    if (isConsolePath(pathname)) {
      if (request.method === "OPTIONS") return preflight(request);
      const res =
        pathname === "/v1/rakshex/budget"
          ? request.method === "GET"
            ? await handleSelfServeBudget(request, env, ctx)
            : json(405, { error: { message: "method not allowed" } })
          : await handleOwner(request, env, ctx);
      return withCors(request, res);
    }

    if (pathname === "/v1/chat/completions") {
      if (request.method !== "POST") return json(405, { error: { message: "method not allowed" } });
      return handleChatCompletions(request, env, ctx);
    }

    if (pathname === "/v1/responses" || pathname === "/v1/embeddings") {
      if (request.method !== "POST") return json(405, { error: { message: "method not allowed" } });
      return pathname === "/v1/responses"
        ? handleResponses(request, env, ctx)
        : handleEmbeddings(request, env, ctx);
    }

    if (pathname === "/v1/messages") {
      if (request.method !== "POST")
        return json(405, { type: "error", error: { message: "method not allowed" } });
      return handleMessages(request, env, ctx);
    }

    // GitHub secret scanning partner program: leaked gateway keys.
    if (pathname === "/leaks/github") {
      if (request.method !== "POST") return json(405, { error: { message: "method not allowed" } });
      return handleGithubLeaks(request, env, ctx);
    }

    if (pathname.startsWith("/admin/v1/")) return handleAdmin(request, env, ctx);

    return json(404, { error: { message: "not found" } });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runRetention(env));
  },
} satisfies ExportedHandler<Env>;
