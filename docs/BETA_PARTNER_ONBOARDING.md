# Budget Lock: private-beta partner onboarding

How the operator sets up a design partner on the live Budget Lock gateway, what
the partner changes in their code, and how to check that enforcement works.

Gateway: `https://rakshex-gateway.rakshex.workers.dev` (Cloudflare Workers free
plan, code in `services/gateway-cf`). Admin access needs the `ADMIN_TOKEN` Worker
secret, kept only on the operator's machine.

## 1. Set up the partner (operator, one command)

The partner gives you their provider key over a secure channel. Put it in an
environment variable, never on the command line.

```bash
cd services/gateway-cf
export RAKSHEX_GATEWAY_URL=https://rakshex-gateway.rakshex.workers.dev
export RAKSHEX_ADMIN_TOKEN='<ADMIN_TOKEN>'
export PARTNER_PROVIDER_KEY='<partner provider key>'

# Dry run: shows the plan, writes nothing.
node scripts/create-partner.mjs --name "Acme" --provider openai --monthly-cap-usd 50

# Apply. Add --agent support-bot --agent-cap-usd 10 for a per-agent cap.
node scripts/create-partner.mjs --name "Acme" --provider openai --monthly-cap-usd 50 --yes
```

Options:

- `--provider openai | anthropic | openai_compatible`. For `openai_compatible`
  (for example Groq) also pass `--base-url https://api.groq.com/openai/v1`.
- `--agent <id> --agent-cap-usd <usd>`: the gateway key is bound to that agent
  and the agent gets its own cap on top of the workspace cap.
- `--webhook-url https://...` with `PARTNER_WEBHOOK_SECRET` in env: signed
  `budget.threshold` alerts at 50, 80 and 100 percent.

The script prints the gateway key (`rkx_...`) once. Send it to the partner over a
secure channel. It also prints the key id, which you need to revoke the key.

## 2. What the partner changes (two lines)

OpenAI SDK (JavaScript):

```ts
const client = new OpenAI({
  baseURL: "https://rakshex-gateway.rakshex.workers.dev/v1",
  apiKey: process.env.RAKSHEX_GATEWAY_KEY, // the rkx_ key
});
```

OpenAI SDK (Python):

```python
client = OpenAI(base_url="https://rakshex-gateway.rakshex.workers.dev/v1",
                api_key=os.environ["RAKSHEX_GATEWAY_KEY"])
```

Anthropic SDK (the SDK adds `/v1/messages` and sends the key as `x-api-key`):

```ts
const client = new Anthropic({
  baseURL: "https://rakshex-gateway.rakshex.workers.dev",
  apiKey: process.env.RAKSHEX_GATEWAY_KEY,
});
```

Extra headers when they apply:

- `x-rakshex-provider: openai_compatible` for a Groq-style workspace. The
  gateway does not guess the provider; without the header it uses OpenAI.
- `x-rakshex-agent-id: <id>` to apply an agent cap. A key bound to an agent may
  only send that id. An unbound key that omits the header skips agent caps,
  so to enforce an agent cap, give that agent its own bound key
  (`--agent` in the setup script).

Supported endpoints (all capped the same way):

| Endpoint                    | Notes                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/chat/completions` | OpenAI and OpenAI-compatible; streaming; `n` reserved per choice                                                                                                                                                                                                                                                                                           |
| `POST /v1/responses`        | OpenAI Responses API; streaming. Function tools only: hosted tools (web search, file search, code interpreter, image generation, computer use, MCP) and `background: true` are refused with 400, because they are billed outside token usage. With `previous_response_id` or `conversation`, 128k extra input tokens are reserved (settled at real usage). |
| `POST /v1/embeddings`       | OpenAI embeddings; no streaming                                                                                                                                                                                                                                                                                                                            |
| `POST /v1/messages`         | Anthropic; streaming                                                                                                                                                                                                                                                                                                                                       |

Streaming works on all chat routes. Set `max_tokens` (or `max_completion_tokens`):
the gateway reserves the worst case from it.

## 2b. See your own caps and spend (partner, self-serve)

Any partner can check the caps that apply to their key, with no admin token:

```bash
curl https://rakshex-gateway.rakshex.workers.dev/v1/rakshex/budget   -H "Authorization: Bearer $RAKSHEX_KEY"
```

The reply lists the workspace cap, the cap on this key and the cap on the
agent the key is bound to, each with `limitUsd`, `spentUsd`, `remainingUsd`
and `usedPct`, plus `resetsAt` (the 1st of next month, UTC).

## 2c. Manage your workspace (account owner, self-serve)

Setup also prints an **owner token** (`rkxo_...`). It is for the account
owner only: never put it in an app or give it to an agent. With it the owner
can change caps, issue and revoke gateway keys, rotate the provider key and set
the webhook, with no help from RaksHex:

```bash
OWNER="Authorization: Bearer $RAKSHEX_OWNER_TOKEN"
GW=https://rakshex-gateway.rakshex.workers.dev/v1/rakshex/workspace
curl -H "$OWNER" $GW                                   # workspace, keys, providers
curl -H "$OWNER" $GW/caps                              # caps and spend
curl -X PUT -H "$OWNER" -H 'content-type: application/json' $GW/caps   -d '{"scope":"workspace","scopeId":null,"limitUsd":100}'
curl -X POST -H "$OWNER" -H 'content-type: application/json' $GW/keys -d '{"name":"ci"}'
curl -X POST -H "$OWNER" $GW/keys/<keyId>/revoke
curl -X PUT -H "$OWNER" -H 'content-type: application/json' $GW/providers/openai -d '{"apiKey":"sk-..."}'
curl -H "$OWNER" $GW/usage
```

A gateway key (`rkx_...`) is refused on these routes, so an agent can never
raise its own cap.

## 3. What a refusal looks like

The gateway refuses BEFORE calling the provider, so a refused call costs nothing.

OpenAI route, HTTP 403:

```json
{
  "error": {
    "message": "Budget Lock: workspace cap of $50 would be exceeded ($49.98 spent this month)",
    "type": "policy_error",
    "param": null,
    "code": "rakshex_budget_blocked"
  }
}
```

Anthropic route, HTTP 403:

```json
{ "type": "error", "error": { "type": "permission_error", "message": "Budget Lock: ..." } }
```

Other answers: 401 bad or revoked key, 400 bad request or provider not
configured, 502 provider unreachable or redirect refused, 503 if enforcement is
unavailable (the gateway fails closed).

## 4. Day-to-day operations (admin API)

All calls need `Authorization: Bearer <ADMIN_TOKEN>`.

| Task                            | Call                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| See workspace, keys, providers  | `GET /admin/v1/workspaces/<id>`                                                                                                     |
| See caps and this month's spend | `GET /admin/v1/workspaces/<id>/caps`                                                                                                |
| Change or add a cap             | `PUT /admin/v1/workspaces/<id>/caps` `{"scope":"workspace","scopeId":null,"limitUsd":100}` (scope `agent` or `key` needs `scopeId`) |
| Remove a cap                    | `DELETE /admin/v1/workspaces/<id>/caps/<capId>`                                                                                     |
| Usage this month                | `GET /admin/v1/workspaces/<id>/usage` (add `?from=&to=` ISO dates)                                                                  |
| Kill a leaked key now           | `POST /admin/v1/keys/<keyId>/revoke`                                                                                                |
| See leaked-key reports          | `GET /admin/v1/workspaces/<id>/leaks`                                                                                               |
| Rotate the provider key         | `PUT /admin/v1/workspaces/<id>/providers/<provider>` `{"apiKey":"..."}`                                                             |

## 5. Honest limits

- Only calls routed through the gateway are capped. Direct calls to a provider
  are not.
- A call is reserved at its worst case and settled at the real cost. With no
  output limit from you, the gateway sets one (4,096 tokens), so a long answer
  cannot pass the cap. Set your own limit if you need longer answers.
- Monthly caps reset on the first day of each UTC month.
- Each gateway key may make at most 60 calls per minute; over that the gateway
  answers 429 `rakshex_rate_limited` with `retry-after`. Use one key per
  service if you need more.
- Audit records are deleted after 90 days, leak reports after 365.
- Prompts and replies are never stored; the audit keeps token counts, cost,
  model and decision.
- Free plan limits: 100,000 Worker requests a day, 10 ms CPU per request, and D1's 100,000 rows written a day. Each gateway call writes about 2 D1 rows (the audit row and the key's last-used time), so D1 writes, not Worker requests, set the ceiling: about 50,000 calls a day (estimate, not measured).
- Revoking the RaksHex key stops traffic at once. The partner's provider key
  (OpenAI, Anthropic) never leaves the vault, so it is not exposed by a leaked
  RaksHex key.
- Automatic revocation of a RaksHex key found public on GitHub works only after
  GitHub enrolls RaksHex in its secret scanning partner program
  (`docs/launch/GITHUB_SECRET_SCANNING_ENROLLMENT.md`). Until then, revoke by
  hand with the admin call above. When a key is revoked for a leak, the
  workspace webhook gets a signed `key.leaked` event:
  `{"type":"key.leaked","data":{"keys":[{"keyId","keyName","source","url","revoked":true,"revokedAt"}]}}`.

## 6. Check it works (operator)

`e2e/gateway-live-smoke.mjs` needs only Node:

```bash
RAKSHEX_API_URL=https://rakshex-gateway.rakshex.workers.dev \
RAKSHEX_GATEWAY_KEY='<rkx_ key>' \
RAKSHEX_SMOKE_MODEL=gpt-4o-mini \
node e2e/gateway-live-smoke.mjs
```

It checks `/health`, one tiny real call, and a wrong key. After setting a tiny
cap, run it again with `RAKSHEX_EXPECT_BLOCKED=1` to see the 403 refusal. For a
Groq workspace add `RAKSHEX_PROVIDER=openai_compatible` and a Groq model id.
The tiny real call costs a fraction of a cent on the partner's provider key.
