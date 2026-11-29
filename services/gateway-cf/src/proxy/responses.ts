/** POST /v1/responses (OpenAI Responses API). Pipeline: ./common.ts */
import type { Env } from "../env";
import { handleProxy, type ProxyDeps } from "./common";

export async function handleResponses(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  deps?: Partial<ProxyDeps>,
): Promise<Response> {
  return handleProxy("openai", req, env, ctx, deps, "responses");
}
