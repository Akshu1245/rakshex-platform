/** POST /v1/chat/completions (OpenAI and OpenAI-compatible). Pipeline: ./common.ts */
import type { Env } from "../env";
import { handleProxy, type ProxyDeps } from "./common";

export async function handleChatCompletions(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  deps?: Partial<ProxyDeps>,
): Promise<Response> {
  return handleProxy("openai", req, env, ctx, deps);
}
