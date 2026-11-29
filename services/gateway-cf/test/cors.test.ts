import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";

async function call(method: string, path: string, headers: Record<string, string> = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(`https://gw.test${path}`, { method, headers }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

describe("CORS for the rakshex.in console", () => {
  it("answers preflight for rakshex.in on self-serve routes", async () => {
    const r = await call("OPTIONS", "/v1/rakshex/workspace/caps", {
      origin: "https://www.rakshex.in",
      "access-control-request-method": "PUT",
    });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe("https://www.rakshex.in");
    expect(r.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(r.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("refuses preflight from other origins", async () => {
    const r = await call("OPTIONS", "/v1/rakshex/workspace/caps", {
      origin: "https://evil.example",
    });
    expect(r.status).toBe(403);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("adds the origin header to real responses (even 401), only for allowed origins", async () => {
    const ok = await call("GET", "/v1/rakshex/workspace/caps", { origin: "https://rakshex.in" });
    expect(ok.status).toBe(401);
    expect(ok.headers.get("access-control-allow-origin")).toBe("https://rakshex.in");
    const bad = await call("GET", "/v1/rakshex/budget", { origin: "https://evil.example" });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("never adds CORS to the proxy or admin routes", async () => {
    for (const [m, p] of [
      ["OPTIONS", "/v1/chat/completions"],
      ["OPTIONS", "/admin/v1/workspaces"],
      ["POST", "/v1/chat/completions"],
    ] as const) {
      const r = await call(m, p, { origin: "https://www.rakshex.in" });
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
    }
  });
});
