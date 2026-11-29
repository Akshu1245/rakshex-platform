/** POST /v1/embeddings (OpenAI and OpenAI-compatible). Pipeline: ./common.ts */
import type { Env } from "../env";
import { handleProxy, type ProxyDeps } from "./common";

export async function handleEmbeddings(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  deps?: Partial<ProxyDeps>,
): Promise<Response> {
  return handleProxy("openai", req, env, ctx, deps, "embeddings");
}
