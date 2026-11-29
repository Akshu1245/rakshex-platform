/** POST /v1/messages (Anthropic). Pipeline: ./common.ts */
import type { Env } from "../env";
import { handleProxy, type ProxyDeps } from "./common";

export async function handleMessages(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  deps?: Partial<ProxyDeps>,
): Promise<Response> {
  return handleProxy("anthropic", req, env, ctx, deps);
}
