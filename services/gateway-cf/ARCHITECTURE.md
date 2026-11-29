# gateway-cf: Budget Lock on Cloudflare (free plan)

Budget Lock runs as one Cloudflare Worker with one Durable Object per workspace
and one D1 database, on the Workers free plan (SQLite-backed Durable Objects,
D1). Free plan limits: 100,000 Worker requests a day, 10 ms CPU per request, and D1's 100,000 rows written a day. Each gateway call writes about 2 D1 rows (the audit row and the key's last-used time), so D1 writes, not Worker requests, set the ceiling: about 50,000 calls a day (estimate, not measured).

The TypeScript gateway in `apps/api/services/gateway/` stays in the repo as the
reference implementation. Behaviour here must match it unless this file says
otherwise.

## Request path

Routes (`src/proxy/common.ts`, `Route`):

| Endpoint                    | Notes                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/chat/completions` | OpenAI and OpenAI-compatible; streaming; `n` reserved per choice                                                                                                                                                                                                                                                                                           |
| `POST /v1/responses`        | OpenAI Responses API; streaming. Function tools only: hosted tools (web search, file search, code interpreter, image generation, computer use, MCP) and `background: true` are refused with 400, because they are billed outside token usage. With `previous_response_id` or `conversation`, 128k extra input tokens are reserved (settled at real usage). |
| `POST /v1/embeddings`       | OpenAI embeddings; no streaming                                                                                                                                                                                                                                                                                                                            |
| `POST /v1/messages`         | Anthropic; streaming                                                                                                                                                                                                                                                                                                                                       |

```
client --> Worker (auth, price, proxy) --> provider (OpenAI / Anthropic / OpenAI-compatible)
                |        ^
                v        | reserve / settle (RPC)
        WorkspaceBudget Durable Object (one per workspace: caps + spend)
                |
                v
               D1 (workspaces, gateway keys, provider credentials, audit)
```

1. Authenticate the gateway key (D1). Revoked or unknown: 401.
2. Read the body (max 4 MB), the model, `max_tokens` / `max_completion_tokens`.
3. Resolve the provider. `/v1/chat/completions`: header `x-rakshex-provider`
   (`openai` default, or `openai_compatible`). `/v1/messages`: `anthropic`.
   Load and decrypt the workspace's credential for that provider (D1 + vault).
4. Agent id: header `x-rakshex-agent-id`. A key bound to an agent may only send
   that agent id (or none, which means the bound agent). Otherwise 403.
   An UNBOUND key that omits the header has no agent, so agent caps do not
   apply to that call (workspace and key caps still do). To enforce an agent
   cap, issue the agent its own key bound to that agent id.
5. Price the worst case (`src/pricing`). Reserve it in the workspace's
   Durable Object. Refused: 403 before any provider call.
   - OpenAI shape: `{"error":{"message","type":"policy_error","param":null,"code":"rakshex_budget_blocked"}}`
   - Anthropic shape: `{"type":"error","error":{"type":"permission_error","message"}}`
6. Call the provider with `redirect: "manual"`. A 3xx: settle 0, audit
   `errored/upstream_redirect_refused`, return 502. Non-2xx: settle 0 and pass
   the provider error through.
7. Success: compute the actual cost, **settle first**, then write the audit row
   and send threshold alerts with `ctx.waitUntil`. A failed audit or alert never
   changes the response.

## Invariants (do not "simplify")

- Every applicable cap (workspace, agent, key) is checked together. Charging is
  all-or-nothing: if one cap refuses, none is charged.
- Monthly periods are UTC calendar months. Rollover happens inside `reserve`.
- Within a period a cap's committed spend only goes up, except a settle refund
  (actual < reserved).
- A reservation belongs to the period it was made in. Settling it after a
  rollover adjusts that old period only, never the new one.
- A reservation that is never settled (Worker crash) is charged at its reserved
  amount when it expires (15 minutes, Durable Object alarm). Never drop spend.
- Unknown model: price at the catalog maximum. Never price an unknown model
  cheaply.
- Anthropic: the reservation prices the prompt at the cache-write rate (1.25x
  input), because a client can mark any part of it as a cache write.
- Every call has an output ceiling. If an OpenAI-route client sends no
  `max_tokens` / `max_completion_tokens`, the gateway sends the priced
  allowance (4,096 tokens) itself: `max_completion_tokens` to OpenAI,
  `max_tokens` to openai_compatible hosts. Anthropic requires `max_tokens`.
  OpenAI `n` reserves the output allowance once per choice. So a call cannot
  be billed past its reservation by a long answer. Remaining overshoot risk:
  a provider that ignores the limit, or reasoning-token billing above it
  (not observed; settled after the call if it happens).
- Threshold alerts at 50, 80, 100 and the cap's warn percent, once per period
  per cap. Spend stops just under a cap (the next reservation is refused), so
  100 is also sent, with `"trigger":"blocked"`, the first time a cap refuses
  a call in a period.
- The 120 s upstream timeout covers only the wait for the provider's first
  response. A stream that is still sending is not cut.
- Caps apply only to traffic through this gateway. Never claim otherwise.

## Modules and owners (do not edit another owner's files)

| Path                                                            | Owner       | Exports                                                 |
| --------------------------------------------------------------- | ----------- | ------------------------------------------------------- |
| `src/types.ts`, `src/env.ts`                                    | coordinator | shared contracts                                        |
| `src/crypto.ts`                                                 | coordinator | key generation/hash, vault, HMAC, constant-time compare |
| `src/index.ts`                                                  | coordinator | router                                                  |
| `migrations/*.sql`                                              | coordinator | D1 schema                                               |
| `src/budget/**`                                                 | budget      | `class WorkspaceBudget` (Durable Object)                |
| `src/pricing/**`, `scripts/build-pricing.mjs`                   | pricing     | `priceForModel`, `worstCaseCostUsd`, `actualCostUsd`    |
| `src/proxy/**`, `src/auth.ts`, `src/audit.ts`, `src/webhook.ts` | proxy       | `handleChatCompletions`, `handleMessages`               |
| `src/admin/**`                                                  | admin       | `handleAdmin`                                           |

Tests live in `test/<module>*.test.ts` and run inside workerd through
`@cloudflare/vitest-pool-workers` (`npm test`).

## Secrets (Worker secrets, never in files)

- `VAULT_KEY`: base64 of 32 random bytes. AES-256-GCM for provider keys.
- `ADMIN_TOKEN`: operator bearer token for `/admin/v1/*` (private beta).
- `GITHUB_TOKEN` (optional): a GitHub token with no scopes. Only used to fetch
  GitHub's secret scanning public keys; see "Leaked-key revocation".

## Gateway key format

`rkx_<keyId>_<secret>`: `keyId` is 12 base62 chars (the D1 primary key and the
public prefix), `secret` is 32 base62 chars. D1 stores only
`SHA-256(secret)` as hex. Keys are high-entropy random strings, so a fast hash
is correct (no password hashing). Compare hashes in constant time.

## Rate limit and retention

- Each gateway key: at most 60 calls per minute (`RATE_LIMIT_PER_MINUTE`),
  counted in memory in the workspace Durable Object during `reserve`, so it is
  exact under concurrency, costs no extra round trip and no storage write.
  Over the limit: 429 `rakshex_rate_limited` with `retry-after`, no audit row,
  no provider call. If the object is evicted the minute window restarts.
  Cloudflare's rate-limiting binding was tried first and did not limit at all
  in a 200-call live test (2026-11-29), so it is not used.
  Live check: 80 rapid calls on one key gave exactly 60 admitted, 20 refused.
- Daily cron `17 3 * * *` (`src/retention.ts`): audit rows deleted after 90
  days, leak reports after 365, in bounded batches.

## Partner self-serve (`src/selfserve.ts`)

`GET /v1/rakshex/budget` with the partner's gateway key returns only the caps
that apply to that key (workspace, this key, its bound agent). Read only.

`/v1/rakshex/workspace/*` (`src/owner/router.ts`) is full self-serve for the
account owner, authenticated with an owner token `rkxo_<12>_<32>` (table
`owner_tokens`, SHA-256 hash only). It reuses the admin handlers, pinned to
the token's workspace: workspace view, caps (GET/PUT, DELETE `/caps/:id`),
keys (POST, POST `/keys/:id/revoke` own keys only), provider key (PUT
`/providers/:provider`), webhook (PUT/DELETE), usage, leaks.

Invariant: a gateway key (`rkx_`) can never change caps. Agents hold gateway
keys; if one could raise its own cap, Budget Lock would mean nothing. The
owner token is not accepted on the proxy or admin routes either. The operator
issues owner tokens: `POST /admin/v1/workspaces/:id/owner-tokens`, revokes
with `POST /admin/v1/owner-tokens/:id/revoke`.

## Leaked-key revocation (`src/leaks/github.ts`)

`POST /leaks/github` is the endpoint for the GitHub secret scanning partner
program. GitHub posts every public match of the gateway key pattern
`rkx_[0-9A-Za-z]{12}_[0-9A-Za-z]{32}` (repos, gists, npm and more).

1. Verify `Github-Public-Key-Signature` (base64 DER ECDSA P-256 / SHA-256) over
   the raw body with the key named by `Github-Public-Key-Identifier`. Bad or
   missing signature: 401, nothing changes. Keys come from GitHub's meta API
   (cached 1 h, refetched once for an unknown id). GitHub answers 403 to
   anonymous fetches from Cloudflare's shared IPs, so the gateway falls back to
   `github_keys_snapshot.json` (public keys, fetched 2026-11-29). Set
   `GITHUB_TOKEN` so a key rotation is picked up.
2. A token that is a real key (id found and secret hash matches) is revoked at
   once, recorded in `key_leaks` (never the token), and the workspace gets a
   signed `key.leaked` webhook. Anything else is a false positive and changes
   nothing.
3. The reply labels each token `true_positive` or `false_positive`, keyed by
   `token_hash` (SHA-256). The raw token is never echoed or logged.

Invariants: only a GitHub-signed request can revoke; only a valid key is
revoked; a repeat report keeps the first revocation time; D1 query count does
not grow with the number of keys (the free plan allows 50 per request).

The partner's provider key (OpenAI, Anthropic) stays in the vault, so a leaked
gateway key never exposes it. Revoking the gateway key ends the exposure.

## Differences from the apps/api reference (intentional)

- Direct OpenAI calls are priced with `provider: "openai"`. The reference
  passes `null` for the OpenAI route, which takes the highest exact price across
  providers (for example Azure's, about 10% above OpenAI's list price for
  gpt-4o-mini), so its spend figures ran high against the partner's OpenAI bill.
  `openai_compatible` hosts still use `null` (the vendor is unknown). A model
  absent from OpenAI's list falls back to the highest match, so this is never
  cheaper than the real price. Found by `test/e2e.test.ts`.
- `/v1/messages` supports streaming (the reference did not).
- A malformed `x-rakshex-agent-id` is rejected (400) instead of ignored, so an
  unbound key cannot skip agent caps.
- Upstream timeouts return 502 (the reference returned 504).

## Measured latency (live, 29 Nov 2026)

Client side, from the founder's laptop in India, whose traffic reaches Cloudflare
in Amsterdam (CF-RAY ...-AMS), so every figure includes that path. Command:
`node scripts/measure-live.mjs` (costs $0; no real provider key is used).

| Path                                                                        | p50    | p95    |
| --------------------------------------------------------------------------- | ------ | ------ |
| `GET /health` (network baseline)                                            | 180 ms | 203 ms |
| 401 bad key (one D1 query)                                                  | 342 ms | 371 ms |
| 403 budget refusal (auth + credential in one D1 query, pricing, DO reserve) | 353 ms | 365 ms |

The refusal path was 538 ms p50 before the key and credential lookups were
merged into one D1 query. Gateway overhead over the network baseline is about
175 ms. Smart Placement (`wrangler.jsonc`) is enabled; Cloudflare activates it
after it observes traffic, so these numbers are before placement.

Concurrency: `test/budget.test.ts` runs 30 simultaneous reserves against a $10
cap in workerd and admits exactly 10. The live burst in `measure-live.mjs` is
not a strict race test (admitted calls are released when the provider rejects
the dummy key, so a slot can be reused mid-burst); it checks that spend returns
to exactly $0 with nothing leaked. The strict live test now exists:
`scripts/live-provider-test.mjs` with a real Groq key on 2026-11-29 passed 9/9.
12 concurrent real calls against a cap with room for 3: the run printed 3
admitted and 9 refused, but the script asserted only "spend stays within the
cap", not "exactly 3" (it does now; not re-run). Treat the 30-way workerd test
above as the proof of the race property. Refused calls never reached the
provider; spend equalled the real cost of the admitted calls; streaming was
charged its real cost.
