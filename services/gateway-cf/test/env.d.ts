import type { Env as WorkerEnv } from "../src/env";

// `env` from "cloudflare:test" is typed as Cloudflare.Env: make it our bindings
// plus the test-only migration list.
declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
