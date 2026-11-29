# RaksHex

Hard spend limits for AI API calls, and change safety for the APIs your code
depends on. Private beta.

| Part | Folder | Status |
| --- | --- | --- |
| **Budget Lock** gateway: worst-case reserve before each OpenAI / Anthropic call, refuse over the cap | `services/gateway-cf` | Live on Cloudflare Workers |
| Leaked RaksHex key auto-revoke (GitHub secret scanning partner endpoint) | `services/gateway-cf/src/leaks` | Live; waits on GitHub enrollment |
| Website and docs, rakshex.in | `apps/web` | Live on Vercel |

Caps apply only to calls routed through the RaksHex gateway.

## Run the checks

```bash
cd services/gateway-cf && npm ci && npx tsc --noEmit -p . && npm test
cd apps/web && npm install && npm run typecheck && npm run lint && npm test
```

Gateway tests run inside workerd with real D1 and Durable Objects. Design and
invariants: `services/gateway-cf/ARCHITECTURE.md`. Partner onboarding:
`docs/BETA_PARTNER_ONBOARDING.md`.

## Security

Report a vulnerability privately to rakshex@gmail.com. Do not open a public
issue for it.

## License

No license is granted. All rights reserved.
