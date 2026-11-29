"use client";

/**
 * Homepage v2 (design: "amber lock, neutral ink").
 * The previous homepage stays in HomePageClient.tsx, unchanged.
 * Every number on this page is either a real product fact or labelled as an
 * illustration.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Footer } from "@/components/layout/Footer";

const GATEWAY = "https://rakshex-gateway.rakshex.workers.dev";

const SNIPPETS: { id: string; label: string; code: string }[] = [
  {
    id: "node",
    label: "OpenAI · Node",
    code: `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY, // rkx_... not your OpenAI key
  baseURL: "${GATEWAY}/v1",
});

await client.responses.create({ model: "gpt-4o-mini", input: "Hi" });`,
  },
  {
    id: "python",
    label: "OpenAI · Python",
    code: `import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["RAKSHEX_GATEWAY_KEY"],
    base_url="${GATEWAY}/v1",
)`,
  },
  {
    id: "agents",
    label: "Agents SDK",
    code: `import os
from openai import AsyncOpenAI
from agents import set_default_openai_client, set_tracing_disabled

set_default_openai_client(AsyncOpenAI(
    api_key=os.environ["RAKSHEX_GATEWAY_KEY"],
    base_url="${GATEWAY}/v1",
))
set_tracing_disabled(True)`,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    code: `import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY,
  baseURL: "${GATEWAY}", // no /v1: the SDK adds it
});`,
  },
];

/** Adds `is-in` when an element scrolls into view (fallback for browsers without scroll timelines). */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const els = root.querySelectorAll<HTMLElement>(".v2-reveal");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 8h10M9 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const CALLS = [
  {
    who: "support-bot · gpt-4o-mini",
    cost: "$0.004",
    status: "allowed",
    kind: "ok",
  },
  {
    who: "code-reviewer · claude-sonnet-4",
    cost: "$0.061",
    status: "allowed",
    kind: "ok",
  },
  {
    who: "webhook · budget.threshold",
    cost: "80%",
    status: "alert sent",
    kind: "warn",
  },
  {
    who: "research-agent · gpt-4.1",
    cost: "$9.80 worst case",
    status: "403 blocked",
    kind: "block",
  },
] as const;

export default function HomeV2() {
  const ref = useReveal();
  const [tab, setTab] = useState(SNIPPETS[0]!.id);
  const snippet = SNIPPETS.find((s) => s.id === tab) ?? SNIPPETS[0]!;

  return (
    <div ref={ref} className="v2">
      <div className="v2-main">
        {/* Hero */}
        <section className="v2-wrap v2-hero" aria-labelledby="v2-hero-title">
          <div className="v2-hero-copy">
            <p className="v2-pill">
              <span className="v2-dot" aria-hidden="true" />
              Budget Lock is live · private beta
            </p>
            <h1 id="v2-hero-title" className="v2-h1">
              Every AI call,
              <br />
              <span className="v2-amber">under a hard limit.</span>
            </h1>
            <p className="v2-lead">
              RaksHex prices each OpenAI or Anthropic call before it runs and
              refuses the ones that would pass your cap. Change one base URL. No
              SDK to install.
            </p>
            <div className="v2-actions">
              <Link href="/waitlist" className="v2-btn v2-btn-primary">
                Request access <Arrow />
              </Link>
              <Link href="/docs/quickstart" className="v2-btn v2-btn-ghost">
                Read the quickstart
              </Link>
            </div>
            <p className="v2-note">
              Works with the OpenAI SDK, the Anthropic SDK, the OpenAI Agents
              SDK and OpenAI-compatible hosts such as Groq.
            </p>
          </div>

          <div className="v2-hero-visual">
            <div className="v2-glow" aria-hidden="true" />
            <div className="v2-card v2-meter-card">
              <div className="v2-row-between">
                <p className="v2-strong">Workspace cap · this month</p>
                <p className="v2-mono v2-muted">illustration</p>
              </div>
              <p className="v2-amount">
                <span>$42.10</span> <span className="v2-muted">of $50.00</span>
              </p>
              <div
                className="v2-meter"
                role="img"
                aria-label="84 percent of the monthly cap used"
              >
                <div className="v2-meter-fill" />
              </div>
              <div className="v2-row-between v2-mono v2-muted v2-ticks">
                <span>50% alert</span>
                <span>80% alert</span>
                <span>100% = blocked</span>
              </div>
              <ul className="v2-calls">
                {CALLS.map((c, i) => (
                  <li
                    key={c.who}
                    className={`v2-call v2-call-${c.kind}`}
                    style={{ animationDelay: `${0.5 + i * 0.4}s` }}
                  >
                    <span>{c.who}</span>
                    <span className="v2-muted">{c.cost}</span>
                    <span className={`v2-status-${c.kind}`}>{c.status}</span>
                  </li>
                ))}
              </ul>
              <p className="v2-small v2-muted">
                The last call would pass the cap at its worst case, so the
                gateway refuses it. The provider is never called and it costs
                nothing.
              </p>
            </div>
          </div>
        </section>

        {/* Endpoints strip */}
        <section
          className="v2-strip v2-reveal"
          aria-label="Supported endpoints"
        >
          <div className="v2-wrap v2-strip-inner">
            <span className="v2-muted">Endpoints</span>
            <code>/v1/chat/completions</code>
            <code>/v1/responses</code>
            <code>/v1/embeddings</code>
            <code>/v1/messages</code>
            <span className="v2-muted">streaming included</span>
          </div>
        </section>

        {/* Why */}
        <section className="v2-wrap v2-section" aria-labelledby="v2-why">
          <p className="v2-eyebrow v2-reveal">Why a hard cap</p>
          <h2 id="v2-why" className="v2-h2 v2-reveal">
            Dashboards tell you after. Budget Lock stops it before.
          </h2>
          <div className="v2-grid3">
            {[
              {
                t: "An agent loops all night",
                d: "Each call checks the agent's own cap first. When the loop reaches it, the next call gets a 403 instead of a bill.",
                icon: <path d="M6 16a10 10 0 1 1 3 7M6 24v-6h6" />,
              },
              {
                t: "A key leaks",
                d: "Your app holds a RaksHex key, not your provider key. Revoke it in one click; your OpenAI or Anthropic key never left the vault.",
                icon: (
                  <>
                    <circle cx="11" cy="16" r="5" />
                    <path d="M16 16h12M24 16v5M28 16v4" />
                  </>
                ),
              },
              {
                t: "A retry storm hits",
                d: "Each key is limited to 60 calls a minute, and every call is priced at its worst case before it is sent.",
                icon: <path d="M5 24l7-8 5 5 10-12M21 9h6v6" />,
              },
            ].map((c) => (
              <article
                key={c.t}
                className="v2-card v2-card-hover v2-pad v2-reveal"
              >
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 32 32"
                  aria-hidden="true"
                  className="v2-icon"
                >
                  {c.icon}
                </svg>
                <h3 className="v2-h3">{c.t}</h3>
                <p className="v2-body">{c.d}</p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="v2-wrap v2-section" aria-labelledby="v2-how">
          <p className="v2-eyebrow v2-reveal">How it works</p>
          <h2 id="v2-how" className="v2-h2 v2-reveal">
            A decision before every call.
          </h2>
          <div className="v2-flow v2-reveal">
            <div className="v2-card v2-pad">
              <p className="v2-mono v2-muted">YOUR APP</p>
              <p className="v2-h4">Sends the call with a RaksHex key</p>
            </div>
            <svg
              className="v2-flow-arrow"
              width="72"
              height="24"
              viewBox="0 0 72 24"
              aria-hidden="true"
            >
              <path className="v2-dash" d="M4 12h60" />
              <path d="M60 6l8 6-8 6" fill="none" />
            </svg>
            <div className="v2-card v2-pad v2-gateway">
              <p className="v2-mono v2-amber">RAKSHEX GATEWAY</p>
              <ol className="v2-steps">
                <li>
                  Prices the worst case: prompt plus the full output limit.
                </li>
                <li>
                  Reserves it against the workspace, agent and key caps at once.
                </li>
                <li>
                  Forwards it, or refuses with 403 before the provider is
                  called.
                </li>
              </ol>
            </div>
            <svg
              className="v2-flow-arrow"
              width="72"
              height="24"
              viewBox="0 0 72 24"
              aria-hidden="true"
            >
              <path className="v2-dash" d="M4 12h60" />
              <path d="M60 6l8 6-8 6" fill="none" />
            </svg>
            <div className="v2-card v2-pad">
              <p className="v2-mono v2-muted">PROVIDER</p>
              <p className="v2-h4">Answers; RaksHex settles the real cost</p>
            </div>
          </div>
        </section>

        {/* Code */}
        <section
          className="v2-wrap v2-section v2-split"
          aria-labelledby="v2-code"
        >
          <div className="v2-reveal">
            <p className="v2-eyebrow">Setup</p>
            <h2 id="v2-code" className="v2-h2">
              Two lines change.
            </h2>
            <p className="v2-lead v2-lead-sm">
              Keep the SDK you use. Swap in your RaksHex key and the gateway
              URL. Over-cap calls come back as a normal API error your code
              already handles.
            </p>
            <Link href="/docs/quickstart" className="v2-link">
              Full quickstart →
            </Link>
          </div>
          <div className="v2-card v2-code v2-reveal">
            <div className="v2-tabs" role="tablist" aria-label="SDK">
              {SNIPPETS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === s.id}
                  className={tab === s.id ? "v2-tab v2-tab-on" : "v2-tab"}
                  onClick={() => setTab(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <pre className="v2-pre" role="tabpanel" aria-label={snippet.label}>
              {snippet.code}
            </pre>
          </div>
        </section>

        {/* Console */}
        <section className="v2-wrap v2-section" aria-labelledby="v2-console">
          <p className="v2-eyebrow v2-reveal">Console</p>
          <h2 id="v2-console" className="v2-h2 v2-reveal">
            You set the caps. Your agents never can.
          </h2>
          <p className="v2-lead v2-lead-sm v2-reveal">
            Sign in with your owner token to set caps, issue keys, store your
            provider key and wire alerts. Gateway keys are refused there, so an
            agent can never raise its own limit.
          </p>
          <div className="v2-card v2-pad-lg v2-reveal">
            <div className="v2-grid2">
              <div>
                <p className="v2-strong">Hard caps this month</p>
                {[
                  { n: "Workspace", v: "$42.10 / $50.00", w: 84, c: "amber" },
                  {
                    n: "Agent research-agent",
                    v: "$9.95 / $10.00",
                    w: 99,
                    c: "red",
                  },
                  {
                    n: "Agent support-bot",
                    v: "$3.20 / $20.00",
                    w: 16,
                    c: "green",
                  },
                ].map((b) => (
                  <div key={b.n} className="v2-bar">
                    <div className="v2-row-between">
                      <span>{b.n}</span>
                      <span className="v2-muted">{b.v}</span>
                    </div>
                    <div className="v2-bar-track">
                      <div
                        className={`v2-bar-fill v2-fill-${b.c}`}
                        style={{ width: `${b.w}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div>
                <p className="v2-strong">Spend by model</p>
                <table className="v2-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Calls</th>
                      <th>Blocked</th>
                      <th className="v2-right">Spent</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <code>gpt-4.1</code>
                      </td>
                      <td>412</td>
                      <td className="v2-status-block">3</td>
                      <td className="v2-right">$24.30</td>
                    </tr>
                    <tr>
                      <td>
                        <code>claude-sonnet-4</code>
                      </td>
                      <td>188</td>
                      <td>0</td>
                      <td className="v2-right">$14.60</td>
                    </tr>
                    <tr>
                      <td>
                        <code>gpt-4o-mini</code>
                      </td>
                      <td>2,031</td>
                      <td>0</td>
                      <td className="v2-right">$3.20</td>
                    </tr>
                  </tbody>
                </table>
                <p className="v2-small v2-muted">
                  Sample data for illustration.
                </p>
              </div>
            </div>
          </div>
          <Link href="/console" className="v2-link v2-reveal">
            Open the console →
          </Link>
        </section>

        {/* Status */}
        <section className="v2-wrap v2-section" aria-labelledby="v2-status">
          <p className="v2-eyebrow v2-reveal">What is ready</p>
          <h2 id="v2-status" className="v2-h2 v2-reveal">
            Clear status on every part.
          </h2>
          <div className="v2-grid3">
            <article className="v2-card v2-card-hover v2-pad v2-reveal">
              <span className="v2-badge v2-badge-live">
                Live · private beta
              </span>
              <h3 className="v2-h3">Budget Lock</h3>
              <p className="v2-body">
                Hard caps per workspace, agent and key. Alerts at 50, 80 and
                100%. Console, rate limits, 90-day audit retention.
              </p>
            </article>
            <article className="v2-card v2-card-hover v2-pad v2-reveal">
              <span className="v2-badge v2-badge-partial">Partly live</span>
              <h3 className="v2-h3">Leaked-key alerts</h3>
              <p className="v2-body">
                A RaksHex key found in public code is revoked automatically once
                GitHub enrolls RaksHex. Manual revoke works today.
              </p>
            </article>
            <article className="v2-card v2-card-hover v2-pad v2-reveal">
              <span className="v2-badge v2-badge-proto">Prototype</span>
              <h3 className="v2-h3">Self-Repair</h3>
              <p className="v2-body">
                Drafts a TypeScript fix as a draft pull request when an API
                changes. One rule today (Stripe). Never merges.
              </p>
            </article>
          </div>
        </section>

        {/* Limits */}
        <section className="v2-wrap v2-section" aria-labelledby="v2-limits">
          <div className="v2-card v2-pad-lg v2-reveal">
            <h2 id="v2-limits" className="v2-h2 v2-h2-sm">
              What RaksHex does not do
            </h2>
            <div className="v2-grid2 v2-limits">
              <p>
                <strong>Calls that skip the gateway are not capped.</strong>{" "}
                Only traffic routed through RaksHex is priced and limited.
              </p>
              <p>
                <strong>Hosted tools are refused.</strong> Web search, file
                search and background mode are billed outside tokens, so a cap
                could not hold.
              </p>
              <p>
                <strong>No SLA yet.</strong> Private beta on Cloudflare, checked
                every 15 minutes. No third-party audit yet.
              </p>
              <p>
                <strong>Prompts are never stored.</strong> Only token counts,
                cost, model and the decision, deleted after 90 days.
              </p>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section
          className="v2-wrap v2-section v2-last"
          aria-labelledby="v2-cta"
        >
          <div className="v2-cta v2-reveal">
            <h2 id="v2-cta" className="v2-h2 v2-center">
              Put your first cap in place today.
            </h2>
            <p className="v2-lead v2-lead-sm v2-center">
              Private beta, set up by the founder. Tell us your provider and a
              monthly cap; you get a gateway key and an owner token.
            </p>
            <div className="v2-actions v2-center-row">
              <Link href="/waitlist" className="v2-btn v2-btn-primary">
                Request access <Arrow />
              </Link>
              <a
                href="mailto:akshay@rakshex.in"
                className="v2-btn v2-btn-ghost"
              >
                Talk to the founder
              </a>
            </div>
          </div>
        </section>
      </div>
      <Footer />
    </div>
  );
}
