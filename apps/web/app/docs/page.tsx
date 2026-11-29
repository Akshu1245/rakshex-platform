import React from "react";
import Link from "next/link";
import { DocsCodeBlock } from "./DocsCodeBlock";

export const metadata = {
  title: "Docs",
  description:
    "Public documentation for RaksHex: Budget Lock pre-call spend caps, Self-Repair TypeScript draft PRs (prototype), and leaked-key / API retirement checks.",
  alternates: { canonical: "/docs" },
};

const QUICK_SNIPPET = `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY,
  baseURL: process.env.RAKSHEX_GATEWAY_URL, // issued with your private-beta access
  defaultHeaders: {
    "x-rakshex-agent-id": "support-triage",
  },
});`;

export default function DocsOverview() {
  return (
    <article className="docs-article">
      <div className="docs-breadcrumb">Documentation / Overview</div>

      <div className="docs-article-header">
        <div>
          <h1>RaksHex Documentation</h1>
          <p className="docs-lead">
            Spend limits and change safety for the APIs your code depends on.
          </p>
        </div>
      </div>

      <h2 id="what-rakshex-does">What RaksHex does</h2>
      <p>
        RaksHex has three parts, built in this order:
      </p>
      <ul>
        <li>
          <strong>Budget Lock (private beta):</strong> Route OpenAI-compatible (
          <code>/v1/chat/completions</code>) and Anthropic (<code>/v1/messages</code>) calls
          through the RaksHex gateway. Hard spend caps per workspace, per agent, and per gateway key
          are checked together before each call runs.
        </li>
        <li>
          <strong>Self-Repair (prototype):</strong> Locates TypeScript call sites hit by an API
          change, proposes the minimal fix as a draft pull request, checks compilation with{" "}
          <code>tsc --noEmit</code>, and waits for human review. It never merges.
        </li>
        <li>
          <strong>Leaked-key alerts (in development):</strong> Scans built bundles (
          <code>rakshex secrets --bundle</code>) for keys shipping to browsers and checks code
          against API retirements (<code>rakshex retirements</code>).
        </li>
      </ul>

      <p className="docs-note">
        <strong>Honest limit:</strong> Only calls routed through the RaksHex gateway are capped.
        Calls made directly to a provider are not metered or blocked.
      </p>

      <DocsCodeBlock caption="Point your OpenAI-compatible client at the RaksHex gateway" code={QUICK_SNIPPET} />

      <h2 id="access">Access &amp; packages</h2>
      <p>
        RaksHex is in private beta, built by an early-stage team in Bengaluru, India. The CLI and
        SDK are not yet published to npm. Access is by request.
      </p>
      <p>
        <Link href="/waitlist" className="docs-link">
          Request access →
        </Link>
      </p>

      <h2 id="guides">Guides</h2>
      <div className="docs-card-grid cols-2">
        {[
          {
            title: "Quickstart",
            desc: "Change baseURL, add x-rakshex-agent-id, set a hard cap, and handle 403 refusals.",
            href: "/docs/quickstart",
          },
          {
            title: "Budget Lock",
            desc: "Caps, scopes, worst-case reservation, settlement, webhooks, and limits.",
            href: "/docs/budget-lock",
          },
          {
            title: "Self-Repair",
            desc: "Draft PRs, tsc --noEmit verification, Stripe Endive rule, and boundaries.",
            href: "/docs/self-repair",
          },
          {
            title: "Leaked keys",
            desc: "Scan built bundles with rakshex secrets --bundle and check API retirements.",
            href: "/docs/leaked-keys",
          },
          {
            title: "CLI reference",
            desc: "Commands: budgets, costs, secrets, retirements, and repair.",
            href: "/docs/cli",
          },
          {
            title: "FAQ",
            desc: "Plain answers on metering, caps, prototype scope, and private-beta access.",
            href: "/docs/faq",
          },
        ].map((card) => (
          <Link key={card.title} href={card.href} className="docs-card">
            <div className="docs-card-title">{card.title}</div>
            <p>{card.desc}</p>
          </Link>
        ))}
      </div>
    </article>
  );
}
