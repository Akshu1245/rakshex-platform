import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd (Miniflare) with real D1 and Durable Object
// bindings. Secrets below are throwaway test values.
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // base64 of 32 bytes "test-vault-key-test-vault-key-12"
            VAULT_KEY: "dGVzdC12YXVsdC1rZXktdGVzdC12YXVsdC1rZXktMTI=",
            ADMIN_TOKEN: "test-admin-token-0123456789abcdef",
          },
        },
      }),
    ],
    test: {
      // scripts/*.test.mjs are node:test files run with `node --test`.
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
