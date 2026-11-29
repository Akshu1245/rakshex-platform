import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "FAQ",
  description:
    "Plain answers about Budget Lock, Self-Repair (prototype), leaked-key & retirement CLI checks, and private-beta access.",
  alternates: { canonical: "/faq" },
};

const FAQ = [
  [
    "What is RaksHex?",
    "Spend limits and change safety for the APIs your code depends on: Budget Lock (private beta) enforces hard pre-call spend caps through the RaksHex gateway, Self-Repair (prototype) drafts TypeScript PRs when an API changes, and leaked-key alerts (partly live) revoke exposed RaksHex keys, and CLI checks scan built bundles and code.",
  ],
  [
    "Does Budget Lock cap calls made directly to OpenAI or Anthropic?",
    "No. Only calls routed through the RaksHex gateway are capped. Calls made directly to a provider are not metered or blocked.",
  ],
  [
    "How does Budget Lock prevent overspending?",
    "Every cap that applies (workspace, agent, and gateway key) is checked together before the call is sent. Worst-case cost is reserved upfront from a price catalog of ~3,400 model entries in one Cloudflare Durable Object per workspace, which handles one spend check at a time, settled to real cost afterwards, and any call that would exceed a cap is refused with HTTP 403 rakshex_budget_blocked.",
  ],
  [
    "How do monthly resets, alerts, and key revocation work?",
    "Monthly caps reset automatically. Threshold alerts fire at 50%, 80%, and 100% via the budget.threshold webhook. Any compromised RaksHex gateway key can be revoked instantly; upstream provider-side key revocation is planned.",
  ],
  [
    "What does Self-Repair do today?",
    "Self-Repair is a prototype. When an API changes, it finds affected TypeScript call sites, proposes the minimal fix as a draft pull request, checks it compiles with tsc --noEmit (not a sandbox and not your test suite), and waits for a human. It never merges. Today it supports one migration rule: Stripe API version 2026-09-30.endive (payment_method_types → allowed_payment_method_types for card-only Checkout).",
  ],
  [
    "What do the CLI checks cover?",
    "rakshex secrets --bundle scans built output (.next/static, dist, build) for keys that ship to browsers (OpenAI incl. sk-proj, Anthropic, Google/Gemini, Stripe, AWS, GitHub, Slack). The free rakshex retirements check flags OpenAI Assistants API (shut down 2026-08-26), GPT-4o/4.1 API retirement (reported for 2027-01-14; verify on OpenAI's deprecations page), and Stripe Endive.",
  ],
  [
    "Are the CLI and SDK on npm? Can I buy a plan today?",
    "Not yet. RaksHex is in private beta built by its founder in Bengaluru, India. The current CLI and SDK are not yet published, and there is no self-serve checkout. Access is by request.",
  ],
  [
    "Do you hold SOC 2, ISO, or an SLA?",
    "Not yet. No SOC 2 certification or third-party penetration test is complete yet (both are planned), and there is no uptime SLA during the private beta. Legal pages describe template/evaluation terms.",
  ],
] as const;

export default function FaqPage() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-slate-100">
      <main className="mx-auto max-w-3xl px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <p className="rx-eyebrow">
          FAQ
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
          Frequently asked questions
        </h1>
        <dl className="mt-10 divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {FAQ.map(([q, a]) => (
            <div key={q} className="py-6">
              <dt className="text-lg font-semibold text-white">{q}</dt>
              <dd className="mt-2 text-sm leading-6 text-neutral-400">{a}</dd>
            </div>
          ))}
        </dl>
      </main>
      <Footer />
    </div>
  );
}
