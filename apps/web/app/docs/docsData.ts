export interface DocPage {
  title: string;
  breadcrumb: string;
  lead: string;
  contentHtml: string;
}

export const docsData: Record<string, DocPage> = {
  quickstart: {
    title: "Quickstart: Budget Lock",
    breadcrumb: "Documentation / Quickstart",
    lead: "Route OpenAI-compatible or Anthropic calls through the RaksHex gateway, set a hard monthly cap, and verify that over-cap calls fail with HTTP 403.",
    contentHtml: `
      <h2 id="access">1. Request access</h2>
      <p>RaksHex is in private beta. Access is by request. You do not need a RaksHex SDK: you keep your OpenAI or Anthropic SDK and change two lines. After your workspace is approved, you receive a RaksHex gateway key (<code>rkx_...</code>) and the gateway URL.</p>
      <p><a href="/waitlist">Request access →</a></p>

      <h2 id="base-url">2. Change the base URL &amp; headers</h2>
      <p>Point your client at the RaksHex gateway for OpenAI-compatible (<code>/v1/chat/completions</code>) or Anthropic (<code>/v1/messages</code>) calls, authenticate with your RaksHex key, and pass <code>x-rakshex-agent-id</code> to enforce per-agent caps.</p>
      <p><strong>OpenAI SDK</strong> (chat completions, Responses API, embeddings). The base URL ends in <code>/v1</code>:</p>
      <pre><code>import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY, // rkx_... (not your OpenAI key)
  baseURL: "https://rakshex-gateway.rakshex.workers.dev/v1",
});

const r = await client.responses.create({ model: "gpt-4o-mini", input: "Hello" });</code></pre>
      <p>Python:</p>
      <pre><code>import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["RAKSHEX_GATEWAY_KEY"],
    base_url="https://rakshex-gateway.rakshex.workers.dev/v1",
)</code></pre>
      <p><strong>OpenAI Agents SDK</strong> (Python). It needs an async client. Its tracing uploads to OpenAI with your OpenAI key, so turn it off or keep an OpenAI key for it:</p>
      <pre><code>import os
from openai import AsyncOpenAI
from agents import set_default_openai_client, set_tracing_disabled

set_default_openai_client(AsyncOpenAI(
    api_key=os.environ["RAKSHEX_GATEWAY_KEY"],
    base_url="https://rakshex-gateway.rakshex.workers.dev/v1",
))
set_tracing_disabled(True)</code></pre>
      <p><strong>Anthropic SDK</strong>. The base URL has no <code>/v1</code> (the SDK adds it):</p>
      <pre><code>import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY,
  baseURL: "https://rakshex-gateway.rakshex.workers.dev",
});</code></pre>
      <p><strong>Groq or another OpenAI-compatible host</strong>: same as OpenAI, plus the header <code>x-rakshex-provider: openai_compatible</code> (we store that host's URL and key for your workspace).</p>
      <p><strong>Per-agent caps</strong>: use a gateway key bound to that agent (create it in the <a href="/console">console</a> with "Bind to agent"). An unbound key can also send <code>x-rakshex-agent-id</code>, but then the agent cap only applies when the header is sent.</p>

      <h2 id="set-cap">3. Set a hard cap</h2>
      <p>When your workspace is approved you also get an <strong>owner token</strong> (<code>rkxo_...</code>). Keep it for the account owner only; never put it in an app. The simplest way: sign in at <a href="/console">rakshex.in/console</a> with it and set the cap there. Or use the API:</p>
      <pre><code>curl -X PUT https://rakshex-gateway.rakshex.workers.dev/v1/rakshex/workspace/caps \
  -H "Authorization: Bearer $RAKSHEX_OWNER_TOKEN" -H "content-type: application/json" \
  -d '{"scope":"workspace","scopeId":null,"limitUsd":50}'</code></pre>
      <p>Use <code>"scope":"agent"</code> or <code>"scope":"key"</code> with a <code>scopeId</code> for a cap per agent or per gateway key. A change takes effect on the next call. Gateway keys (<code>rkx_...</code>) are refused here, so an agent can never raise its own cap.</p>
      <p>Each cap is in US dollars per calendar month (UTC) and resets on the 1st. Alerts at 50%, 80% and 100% can be sent to a webhook you give us, signed with HMAC-SHA256.</p>

      <h2 id="refusal">4. What a refusal looks like</h2>
      <p>Every applicable cap (workspace, agent, and gateway key) is checked together before the call is sent. If reserving the worst-case call cost would exceed any cap, the gateway refuses immediately with HTTP <code>403</code>:</p>
      <pre><code>HTTP/1.1 403 Forbidden
Content-Type: application/json

{
  "error": {
    "message": "Budget Lock: workspace cap of $50 would be exceeded ($49.98 spent this month)",
    "type": "policy_error",
    "param": null,
    "code": "rakshex_budget_blocked"
  }
}</code></pre>
      <p>The provider is never called for a refused request, so it costs nothing. On <code>/v1/messages</code> the refusal uses Anthropic's error format: HTTP 403 with <code>{"type":"error","error":{"type":"permission_error",...}}</code>.</p>

      <h2 id="endpoints">Supported endpoints</h2>
      <ul>
        <li><code>POST /v1/chat/completions</code>: OpenAI and OpenAI-compatible, with streaming.</li>
        <li><code>POST /v1/responses</code>: the OpenAI Responses API (used by the Agents SDK), with streaming. Function tools only: hosted tools such as web search and file search, and <code>background</code> mode, are refused with HTTP 400, because they are billed outside token usage and a cap could not hold.</li>
        <li><code>POST /v1/embeddings</code>: OpenAI embeddings.</li>
        <li><code>POST /v1/messages</code>: Anthropic, with streaming.</li>
      </ul>

      <h2 id="limits">Honest limits</h2>
      <p>Only calls routed through the RaksHex gateway are capped. Calls made directly to a provider are not metered or blocked.</p>
      <p>Each gateway key can make at most 60 calls per minute. Over that, the gateway answers HTTP 429 with a <code>retry-after</code> header and code <code>rakshex_rate_limited</code>, before any spend. If your app needs more, use one key per service or ask us.</p>
      <p>If you send no output limit, the gateway sets one (4,096 tokens) so a long answer cannot pass your cap. Set your own <code>max_tokens</code> for longer answers.</p>
    `,
  },

  "budget-lock": {
    title: "Budget Lock",
    breadcrumb: "Documentation / Budget Lock",
    lead: "Hard pre-call spend caps for OpenAI-compatible and Anthropic traffic routed through the RaksHex gateway. Status: private beta.",
    contentHtml: `
      <h2 id="caps-and-scopes">Caps &amp; scopes</h2>
      <p>Budget Lock supports monthly hard caps across three scopes:</p>
      <ul>
        <li><strong>Workspace cap:</strong> total monthly spend across the workspace.</li>
        <li><strong>Agent cap:</strong> monthly spend for a given <code>x-rakshex-agent-id</code> header.</li>
        <li><strong>Gateway key cap:</strong> monthly spend tied to a specific RaksHex gateway key.</li>
      </ul>
      <p>Every cap that applies to an incoming request is checked together before the upstream call runs. If any single cap would be exceeded, the request is refused with HTTP <code>403</code> (<code>rakshex_budget_blocked</code>). Monthly caps reset automatically.</p>

      <h2 id="reservation">Worst-case reservation &amp; settlement</h2>
      <p>Before forwarding a request, RaksHex calculates the worst-case cost from input tokens and <code>max_tokens</code> using per-model pricing across a price catalog of ~3,400 model entries, and reserves that amount in one Cloudflare Durable Object per workspace, which handles one spend check at a time.</p>
      <p>Once the provider responds, RaksHex settles the reservation to the real token cost and releases any unused reserve. Because the Durable Object handles one reservation or settlement at a time, two calls cannot both pass a cap.</p>

      <h2 id="alerts">Alerts &amp; webhook payload</h2>
      <p>RaksHex emits threshold notifications at <strong>50%</strong>, <strong>80%</strong>, and <strong>100%</strong> of any cap via the <code>budget.threshold</code> webhook event:</p>
      <pre><code>{
  "event": "budget.threshold",
  "thresholdPercent": 80,
  "scope": "agent",
  "scopeId": "support-triage",
  "spentUsd": 40.12,
  "capUsd": 50.00,
  "period": "2026-11"
}</code></pre>

      <h2 id="self-serve">Check your own caps and spend</h2>
      <p>Call the gateway with your own key to see the caps that apply to it (workspace, this key, and its agent), with spend, remaining amount and the reset date:</p>
      <pre><code>curl https://rakshex-gateway.rakshex.workers.dev/v1/rakshex/budget \
  -H "Authorization: Bearer $RAKSHEX_KEY"</code></pre>
      <p>Spend includes calls still in flight.</p>

      <h2 id="owner">Manage your workspace</h2>
      <p>With the owner token, under <code>/v1/rakshex/workspace</code>: <code>GET</code> the workspace and keys, <code>GET</code>/<code>PUT</code> <code>/caps</code>, <code>DELETE /caps/:id</code>, <code>POST /keys</code> to issue a gateway key, <code>POST /keys/:id/revoke</code>, <code>PUT /providers/:provider</code> to rotate your provider key, <code>PUT</code>/<code>DELETE /webhook</code>, and <code>GET /usage</code>.</p>

      <h2 id="revocation">Key revocation</h2>
      <p>If a gateway key leaks, revoke it at once with your owner token (<code>POST /v1/rakshex/workspace/keys/:id/revoke</code>). Every later request with that key is refused at the gateway. Your provider key stays in our vault, so a leaked RaksHex key does not expose it.</p>

      <h2 id="limits">Limits</h2>
      <p>Only calls routed through the RaksHex gateway are capped. Calls made directly to a provider are not.</p>
    `,
  },

  "self-repair": {
    title: "Self-Repair",
    breadcrumb: "Documentation / Self-Repair",
    lead: "Prototype: locate TypeScript call sites hit by breaking API changes and open a minimal draft pull request for human review.",
    contentHtml: `
      <h2 id="how-it-works">How it works</h2>
      <p>When an API you depend on changes, <code>rakshex repair</code> scans your TypeScript codebase for affected call sites, applies the minimal fix, checks compilation with <code>tsc --noEmit</code>, and proposes a <strong>draft pull request</strong>.</p>
      <pre><code>rakshex repair</code></pre>
      <p>Self-Repair always stops at a draft PR and waits for a human. It never merges automatically.</p>

      <h2 id="stripe-endive">Current migration rule: Stripe Endive</h2>
      <p>Today, Self-Repair ships one migration rule: <strong>Stripe API version <code>2026-09-30.endive</code></strong>, updating card-only Checkout session calls from <code>payment_method_types</code> to <code>allowed_payment_method_types</code>:</p>
      <pre><code>- payment_method_types: ["card"],
+ allowed_payment_method_types: ["card"],</code></pre>

      <h2 id="limits">Limits</h2>
      <ul>
        <li>Status: <strong>prototype</strong> with one migration rule today.</li>
        <li>Verification runs <code>tsc --noEmit</code> only. It is not a sandbox and does not run your test suite.</li>
        <li>Draft PRs always require human review and manual merge.</li>
      </ul>
    `,
  },

  "leaked-keys": {
    title: "Leaked-key alerts & retirement checks",
    breadcrumb: "Documentation / Leaked keys",
    lead: "In development: built-bundle secret scanning, API retirement checks, and instant RaksHex gateway-key revocation.",
    contentHtml: `
      <h2 id="bundle-scan">Bundle secret scanning</h2>
      <p>Run <code>rakshex secrets --bundle</code> after building your app to scan built output directories (<code>.next/static</code>, <code>dist</code>, <code>build</code>) for keys that would ship to browsers:</p>
      <pre><code>rakshex secrets --bundle</code></pre>
      <p>Detects patterns for:</p>
      <ul>
        <li>OpenAI (including <code>sk-proj</code> keys)</li>
        <li>Anthropic</li>
        <li>Google / Gemini</li>
        <li>Stripe</li>
        <li>AWS</li>
        <li>GitHub</li>
        <li>Slack</li>
      </ul>

      <h2 id="retirements">API retirements check</h2>
      <p>The free <code>rakshex retirements</code> check scans your codebase for call sites hit by API retirements:</p>
      <ul>
        <li><strong>OpenAI Assistants API:</strong> shut down 2026-08-26.</li>
        <li><strong>GPT-4o / 4.1 API retirement:</strong> reported for 2027-01-14 (reported; verify on OpenAI&apos;s deprecations page).</li>
        <li><strong>Stripe Endive (<code>2026-09-30.endive</code>):</strong> Checkout <code>payment_method_types</code> change.</li>
      </ul>

      <h2 id="revocation">Automatic revoke of leaked RaksHex keys</h2>
      <p>The gateway has an endpoint for GitHub secret scanning. When GitHub reports a RaksHex key (<code>rkx_...</code>) found in public code, the gateway checks GitHub&apos;s signature, revokes the key at once, and sends a signed <code>key.leaked</code> event to your webhook. Status: built and live; GitHub starts sending reports after it enrolls RaksHex in its partner program (pending).</p>
      <p>Revoking a key at OpenAI, Anthropic or another provider is not automatic. Those providers run their own GitHub leak scanning for their keys.</p>
    `,
  },

  cli: {
    title: "CLI reference",
    breadcrumb: "Documentation / CLI reference",
    lead: "Local CLI checks: bundle secret scanning, API retirement checks, and the Self-Repair prototype. The CLI is not yet published on npm; access is by request.",
    contentHtml: `
      <p><em>Note:</em> The current CLI and SDK are not yet published. <a href="/waitlist">Request access</a> to receive private-beta access instructions.</p>

      <h2 id="budgets">Caps and spend</h2>
      <p>During the private beta, RaksHex manages caps and reports spend for the hosted gateway. The CLI's <code>budgets</code> and <code>costs</code> commands do not work with the hosted gateway yet.</p>

      <h2 id="secrets">rakshex secrets</h2>
      <p>Scan built output (<code>.next/static</code>, <code>dist</code>, <code>build</code>) for exposed API keys (OpenAI incl. <code>sk-proj</code>, Anthropic, Google/Gemini, Stripe, AWS, GitHub, Slack).</p>
      <pre><code>rakshex secrets --bundle</code></pre>

      <h2 id="retirements">rakshex retirements</h2>
      <p>Scan code for calls hit by API retirements (OpenAI Assistants API shut down 2026-08-26; GPT-4o/4.1 API retirement reported for 2027-01-14, verify on OpenAI&apos;s deprecations page; Stripe Endive).</p>
      <pre><code>rakshex retirements</code></pre>

      <h2 id="repair">rakshex repair</h2>
      <p>Prototype command: locate affected TypeScript call sites, generate the minimal fix, check compilation with <code>tsc --noEmit</code>, and propose a draft pull request (today: Stripe <code>2026-09-30.endive</code>).</p>
      <pre><code>rakshex repair</code></pre>
    `,
  },

  faq: {
    title: "Documentation FAQ",
    breadcrumb: "Documentation / FAQ",
    lead: "Plain answers about how RaksHex works in private beta.",
    contentHtml: `
      <h2>Does Budget Lock cap calls made directly to OpenAI or Anthropic?</h2>
      <p>No. Only calls routed through the RaksHex gateway are capped. Direct provider calls bypass RaksHex.</p>

      <h2>How does RaksHex prevent concurrent calls from overspending?</h2>
      <p>Before sending a call, RaksHex prices the worst-case cost from a price catalog of ~3,400 model entries and reserves it in one Cloudflare Durable Object per workspace, which handles one spend check at a time, so concurrent calls are checked one after another. After completion, it settles to the real cost.</p>

      <h2>What happens when a cap is exceeded?</h2>
      <p>The gateway refuses the call before forwarding it to the provider and returns HTTP <code>403</code> with error code <code>rakshex_budget_blocked</code>.</p>

      <h2>Does Self-Repair run my tests or auto-merge?</h2>
      <p>No. Self-Repair is a prototype. Today it handles one migration rule (Stripe <code>2026-09-30.endive</code>), checks that TypeScript compiles with <code>tsc --noEmit</code>, and opens a draft PR for a human to review. It never merges.</p>

      <h2>Can I install the CLI or SDK from npm?</h2>
      <p>Not yet. The current CLI and SDK are not yet published; access is by request via the <a href="/waitlist">waitlist</a>.</p>
    `,
  },
};
