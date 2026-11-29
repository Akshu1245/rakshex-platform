# GitHub secret scanning partner enrollment (owner action, B10)

The endpoint is built, tested and live. GitHub must enroll RaksHex before it
sends reports. Only the owner can do this.

## What is live

- Endpoint: `POST https://rakshex-gateway.rakshex.workers.dev/leaks/github`
- Verifies GitHub's signature, revokes a real RaksHex gateway key at once,
  records the report and sends a signed `key.leaked` webhook.
- Tests: `services/gateway-cf/test/leaks.test.ts` (14 tests, run in workerd
  against real D1). Live probe on 2026-11-29: a forged signature against
  GitHub's real key id returns 401.

## Step 1: email GitHub

Send from the RaksHex account to `secret-scanning@github.com`:

> Subject: Secret scanning partner program: RaksHex gateway keys
>
> Hello. RaksHex runs an AI API gateway that issues API keys to developers.
> We want to join the secret scanning partner program so leaked keys are
> revoked automatically.
>
> - Secret type name: `rakshex_gateway_key`
> - Regex: `\brkx_[0-9A-Za-z]{12}_[0-9A-Za-z]{32}\b`
> - Endpoint: `https://rakshex-gateway.rakshex.workers.dev/leaks/github`
> - Behaviour: we verify your signature, revoke a valid key immediately and
>   notify the key owner. We can reply with `true_positive` /
>   `false_positive` feedback using `token_hash`.
>
> We can provide a test account and sample tokens. Thank you.

GitHub replies with its terms and asks for a test account. For the test
account, create a throwaway workspace and key with
`services/gateway-cf/scripts/create-partner.mjs` and give GitHub that key.

## Step 2 (optional, recommended): GITHUB_TOKEN

GitHub refuses anonymous fetches of its public keys from Cloudflare's shared
IPs (403, seen live). The gateway then uses a bundled snapshot of GitHub's keys
(`src/leaks/github_keys_snapshot.json`). If GitHub rotates its keys, reports
fail with 401 until either the snapshot is refreshed or a token is set:

1. GitHub > Settings > Developer settings > Fine-grained tokens > Generate.
   Repository access: "Public repositories (read-only)". No permissions.
2. In `services/gateway-cf`: `npx wrangler secret put GITHUB_TOKEN` and paste it.
   Do not paste it in chat.

## Limits (honest)

- Covers RaksHex gateway keys only. Provider keys (OpenAI, Anthropic, and
  others) found public are handled by those providers' own GitHub enrollment.
- Covers places GitHub scans (public repos, gists, npm and others it lists).
  It does not watch other sites (Pastebin, Discord, Hugging Face).
