# gateway-cf: Budget Lock gateway

The code running at `https://rakshex-gateway.rakshex.workers.dev` (Cloudflare
Workers free plan: one Worker, one Durable Object per workspace, one D1 database).
Design and invariants: [ARCHITECTURE.md](ARCHITECTURE.md). Partner setup:
[docs/BETA_PARTNER_ONBOARDING.md](../../docs/BETA_PARTNER_ONBOARDING.md).

Copied unchanged from branch `rakshex/market-ready-integration` at commit
`e79604d`, which is the deployed version `50a79d66`. This folder is a standalone
npm project; it does not use the monorepo's packages.

```bash
npm ci
npx tsc --noEmit        # typecheck
npx vitest run          # 92 tests inside workerd (D1 + Durable Objects)
node --test scripts/create-partner.test.mjs
npx wrangler deploy     # needs a Cloudflare login and the VAULT_KEY / ADMIN_TOKEN secrets
```

Two maintenance scripts read files that live only on the integration branch:
`scripts/build-pricing.mjs` (rebuilds `src/pricing/catalog.json` from the LiteLLM
seed in `packages/pricing-engine`) and `scripts/generate-parity-fixture.ts`
(regenerates the pricing parity fixture from the `apps/api` reference). Run them
there. The committed catalog (3,380 models, captured 2026-11-09) and fixture are
all the Worker and its tests need.
