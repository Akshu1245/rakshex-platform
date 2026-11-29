import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  CheckCircle2,
  KeyRound,
  Lock,
  Terminal,
  Wrench,
} from "lucide-react";
import { Footer } from "@/components/layout/Footer";

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Change the base URL",
    body: "Route supported OpenAI or Anthropic requests through the RaksHex gateway using your workspace key and agent ID.",
  },
  {
    step: "02",
    title: "Set hard spend caps",
    body: "Set monthly workspace, agent, and gateway-key caps. Threshold alerts fire at 50%, 80%, and 100%.",
  },
  {
    step: "03",
    title: "Refuse over-cap calls before they run",
    body: "RaksHex checks every applicable cap, reserves estimated cost, and blocks over-limit calls before forwarding.",
  },
] as const;

const BASE_URL_SNIPPET = `import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.RAKSHEX_GATEWAY_KEY,
  baseURL: process.env.RAKSHEX_GATEWAY_URL, // issued with your private-beta access
  defaultHeaders: {
    "x-rakshex-agent-id": "support-triage",
  },
});`;

const THREE_PARTS = [
  {
    num: "01",
    name: "Budget Lock",
    icon: Lock,
    status: "Private beta",
    statusClass: "rx-status-live",
    summary:
      "Rejects over-cap OpenAI-compatible and Anthropic requests before they reach the provider.",
    bullets: [
      "Checks workspace, agent, and gateway-key caps together.",
      "Reserves estimated cost, then settles to actual usage; caps reset monthly.",
      "Revoke a RaksHex gateway key instantly if it is exposed.",
    ],
    limit: "Only calls routed through the RaksHex gateway are capped. Calls made directly to a provider are not.",
    href: "/features#budget-lock",
  },
  {
    num: "02",
    name: "Self-Repair",
    icon: Wrench,
    status: "Prototype",
    statusClass: "rx-status-proto",
    summary:
      "Proposes minimal TypeScript fixes for API changes, then leaves the decision with your team.",
    bullets: [
      "Early prototype with one Stripe migration rule.",
      "Checks TypeScript compilation; it does not run your test suite.",
      "Creates draft pull requests only. It never merges automatically.",
    ],
    limit: "Prototype with a single migration rule today. Compilation check only; human review and test runs stay yours.",
    href: "/features#self-repair",
  },
  {
    num: "03",
    name: "Leaked-key alerts",
    icon: KeyRound,
    status: "Partly live",
    statusClass: "rx-status-dev",
    summary:
      "A RaksHex key found in public code is revoked automatically once GitHub enrolls RaksHex in secret scanning. You can also revoke a key yourself at any time.",
    bullets: [
      "The CLI scans built bundles for browser-exposed keys and checks API retirement risks.",
      "Revoking a RaksHex key stops traffic routed through RaksHex.",
      "Provider-side keys remain under your control and must be revoked separately.",
    ],
    limit: "Gateway-key revocation does not revoke upstream provider keys.",
    href: "/features#leaked-keys",
  },
] as const;

const HONEST_LIMITS = [
  {
    title: "Direct provider calls are not capped",
    body: "Budget Lock only meters and blocks requests sent through the RaksHex gateway. Any call your code or SDK sends straight to OpenAI, Anthropic, or another provider bypasses it.",
  },
  {
    title: "Self-Repair checks tsc --noEmit, not tests",
    body: "The prototype checks that the proposed TypeScript diff compiles cleanly. It does not run your test suite, execute inside a sandbox, or merge pull requests.",
  },
  {
    title: "Gateway key revoke vs. provider revoke",
    body: "Instant kill revokes your RaksHex gateway key so traffic through RaksHex stops at once. Automatic upstream provider-key revocation is planned.",
  },
  {
    title: "Private beta & unpublished packages",
    body: "Built by an early-stage founder in Bengaluru, India. The current CLI and SDK are not yet published. Access is by request, with no third-party security certifications yet.",
  },
] as const;

/* Illustrative gateway log for the hero. Values are simulated, and labelled so. */
const CONSOLE_ROWS = [
  { agent: "support-triage", model: "gpt-4o-mini", result: "settled $0.004", tone: "ok" },
  { agent: "code-reviewer", model: "claude-3-7-sonnet", result: "settled $0.061", tone: "ok" },
  { agent: "support-triage", model: "gpt-4o", result: "settled $0.049", tone: "ok" },
  { agent: "workspace", model: "budget.threshold", result: "80% alert sent", tone: "warn" },
  { agent: "code-reviewer", model: "claude-3-7-sonnet", result: "403 blocked", tone: "block" },
] as const;

function HeroConsole() {
  return (
    <figure className="rx-window w-full" aria-label="Illustration of the Budget Lock gateway log">
      <div className="rx-window-bar">
        <span className="rx-window-dot" />
        <span className="rx-window-dot" />
        <span className="rx-window-dot" />
        <span className="ml-2 font-mono text-[11px] text-neutral-400">request inspector</span>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
          Simulated data
        </span>
      </div>

      <div className="border-b border-white/[0.06] px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium text-neutral-400">Workspace cap · this month</span>
          <span className="font-mono text-xs text-neutral-200">
            $41.20 <span className="text-neutral-500">/ $50.00</span>
          </span>
        </div>
        <div className="rx-meter mt-2.5">
          <span style={{ width: "82%" }} />
        </div>
        <div className="relative mt-2 h-3 font-mono text-[10px] text-neutral-500">
          <span className="absolute left-1/2 -translate-x-1/2">50%</span>
          <span className="absolute left-[80%] -translate-x-1/2">80%</span>
          <span className="absolute right-0">100%</span>
        </div>
      </div>

      <div>
            {CONSOLE_ROWS.map((row) => (
              <div key={`${row.agent}-${row.model}-${row.result}`} className="rx-console-row">
            <span className="truncate text-neutral-500">{row.agent}</span>
            <span className="truncate text-neutral-300">{row.model}</span>
            {row.tone === "ok" && (
              <span className="inline-flex items-center gap-1.5 text-[#5EEAD4]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {row.result}
              </span>
            )}
            {row.tone === "warn" && (
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                {row.result}
              </span>
            )}
            {row.tone === "block" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2 py-0.5 text-rose-300">
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                {row.result}
              </span>
            )}
          </div>
        ))}
      </div>

      <figcaption className="border-t border-white/[0.06] bg-rose-500/[0.04] px-4 py-3 font-mono text-[11px] leading-5 text-neutral-400">
        <span className="text-rose-300">rakshex_budget_blocked</span>: this simulated request exceeds
        the cap, so it would be stopped before reaching the provider.
      </figcaption>
    </figure>
  );
}

function SectionHead({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: { href: string; label: string };
}) {
  return (
    <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-3xl">
        <p className="rx-eyebrow">{eyebrow}</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">{title}</h2>
      </div>
      {action && (
        <Link href={action.href} className="rx-link shrink-0">
          {action.label} <ArrowRight aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

export default function RootHomePage() {
  return (
    <main className="rx-home min-h-screen overflow-x-clip bg-transparent pb-0 pt-[94px] font-sans text-white selection:bg-[#14B8A6] selection:text-black">
      <section className="rx-home-hero relative isolate">
        <div className="rx-hero-bg" aria-hidden="true" />
        <div className="rx-home-container relative mx-auto grid w-full max-w-[1320px] gap-12 px-5 pb-16 pt-12 sm:px-8 sm:pb-20 sm:pt-16 lg:grid-cols-[1fr_0.92fr] lg:items-center lg:gap-16 lg:pb-24 lg:pt-20">
          <div className="rx-home-hero-copy">
            <p className="rx-home-kicker">
              <span className="rx-home-kicker-dot" aria-hidden="true" />
              API safety, before production
            </p>
            <h1 className="rx-hero-headline rx-gradient-text mt-6 max-w-3xl text-[2.85rem] font-semibold tracking-[-0.045em] sm:text-6xl lg:text-[4.5rem]">
              Put a hard limit on <span className="rx-home-highlight">API spend.</span>
            </h1>
            <p className="rx-home-lede mt-6 max-w-xl text-base leading-7 text-neutral-300 sm:text-lg sm:leading-8">
              RaksHex Budget Lock checks every configured cap before a request reaches the provider.
              Route supported OpenAI and Anthropic traffic through one gateway—and keep the decision
              in your hands.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-lg">
                Request private beta <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
              </Link>
              <Link href="/demo" className="rx-btn rx-btn-secondary rx-btn-lg">
                Explore the demo
              </Link>
            </div>
            <p className="mt-4 text-xs leading-5 text-neutral-500">
              The current CLI and SDK are not yet published. Access is currently by request.
            </p>
            <div className="rx-home-proof mt-8" aria-label="Product principles">
              <span><CheckCircle2 aria-hidden="true" /> Pre-call spend checks</span>
              <span><CheckCircle2 aria-hidden="true" /> OpenAI + Anthropic compatible</span>
              <span><CheckCircle2 aria-hidden="true" /> Human-reviewed changes</span>
            </div>
          </div>

          <div className="rx-home-hero-visual">
            <div className="rx-home-visual-label">
              <span className="rx-home-visual-mark"><Lock aria-hidden="true" /></span>
              <span><strong>Budget Lock</strong><small>Request decision preview</small></span>
              <span className="rx-home-simulated">SIMULATED</span>
            </div>
            <HeroConsole />
            <p className="rx-home-visual-note">Illustrative data only · no customer traffic shown</p>
          </div>
        </div>
      </section>

      <section className="rx-home-ribbon" aria-label="RaksHex product principles">
        <div className="rx-home-container mx-auto flex max-w-[1320px] flex-wrap items-center justify-center gap-x-8 gap-y-3 px-5 py-5 sm:px-8 lg:justify-between">
          <span>Protect spend before it leaves your stack</span>
          <span>Clear boundaries, no hidden claims</span>
          <span>Human approval stays in the loop</span>
        </div>
      </section>

      <section id="how-it-works" className="rx-home-section rx-home-container mx-auto w-full max-w-[1320px] px-5 py-20 sm:px-8 lg:py-28" aria-label="How Budget Lock works">
        <SectionHead
          eyebrow="The request path"
          title="A simple route. A decision before the call."
          action={{ href: "/docs/quickstart", label: "Read the quickstart" }}
        />
        <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-stretch">
          <ol className="rx-home-steps grid gap-3">
            {HOW_IT_WORKS.map((item) => (
              <li key={item.step} className="rx-home-step rx-card flex gap-5 p-5 sm:p-6">
                <span className="rx-home-step-number">{item.step}</span>
                <div>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-400">{item.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="rx-home-code rx-window">
            <div className="rx-window-bar">
              <span className="rx-window-dot" />
              <span className="rx-window-dot" />
              <span className="rx-window-dot" />
              <span className="ml-2 font-mono text-[11px] text-neutral-400">client.ts</span>
              <span className="ml-auto font-mono text-[10px] text-[#5EEAD4]">ROUTE THROUGH GATEWAY</span>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6 text-neutral-200 sm:p-7 sm:text-[13px]"><code>{BASE_URL_SNIPPET}</code></pre>
            <div className="rx-home-code-foot"><span>One base URL change</span><span>Limits apply to routed calls only</span></div>
          </div>
        </div>
      </section>

      <section id="parts" className="rx-home-products relative py-20 sm:py-24" aria-label="RaksHex products">
        <div className="rx-home-container mx-auto w-full max-w-[1320px] px-5 sm:px-8">
          <SectionHead eyebrow="A focused safety toolkit" title="Built for the moments that get expensive." />
          <div className="grid gap-4 lg:grid-cols-3">
            {THREE_PARTS.map((part) => {
              const Icon = part.icon;
              return (
                <article key={part.name} className="rx-home-feature rx-card rx-card-hover flex flex-col p-6 sm:p-7">
                  <div className="flex items-center justify-between gap-3">
                    <span className="rx-home-feature-icon"><Icon aria-hidden="true" /></span>
                    <span className={`rx-status ${part.statusClass}`}>{part.status}</span>
                  </div>
                  <h3 className="mt-6 text-xl font-semibold tracking-[-0.02em] text-white">{part.name}</h3>
                  <p className="mt-3 text-sm leading-6 text-neutral-300">{part.summary}</p>
                  <ul className="mt-5 space-y-3 text-[13px] leading-5 text-neutral-400">
                    {part.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto border-t border-white/[0.08] pt-5">
                    <p className="text-xs leading-5 text-neutral-500"><span className="font-semibold text-neutral-300">Current boundary: </span>{part.limit}</p>
                    <Link href={part.href} className="rx-link mt-4">Explore {part.name} <ArrowRight aria-hidden="true" /></Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section id="free-tools" className="rx-home-container mx-auto w-full max-w-[1320px] px-5 py-20 sm:px-8 lg:py-28" aria-label="Developer tools">
        <SectionHead
          eyebrow="For the people shipping code"
          title="Catch tomorrow&apos;s breakage in today&apos;s build."
          action={{ href: "/docs/cli", label: "Explore CLI docs" }}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <article className="rx-home-tool rx-card p-6 sm:p-8">
            <div className="rx-home-tool-command"><Terminal aria-hidden="true" /><code>rakshex retirements</code></div>
            <h3 className="mt-5 text-lg font-semibold text-white">API retirement checks</h3>
            <p className="mt-2 max-w-lg text-sm leading-6 text-neutral-400">Find TypeScript call sites that may be affected by scheduled or completed API retirements, then review the findings before release.</p>
            <p className="rx-home-tool-note mt-5">Local analysis · no automatic code changes</p>
          </article>
          <article className="rx-home-tool rx-card p-6 sm:p-8">
            <div className="rx-home-tool-command"><KeyRound aria-hidden="true" /><code>rakshex secrets --bundle</code></div>
            <h3 className="mt-5 text-lg font-semibold text-white">Built-bundle secret scan</h3>
            <p className="mt-2 max-w-lg text-sm leading-6 text-neutral-400">Check browser-bound build output for accidentally exposed provider and platform keys before you deploy.</p>
            <p className="rx-home-tool-note mt-5">Current CLI version not yet published · available on request</p>
          </article>
        </div>
      </section>

      <section id="limits" className="rx-home-container mx-auto w-full max-w-[1320px] px-5 py-8 sm:px-8 lg:py-12" aria-label="Product boundaries">
        <div className="rx-home-boundaries rx-card p-6 sm:p-9 lg:p-10">
          <div className="flex items-center gap-2 text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]">What this does—and doesn&apos;t—do</span>
          </div>
          <h2 className="mt-3 max-w-2xl text-2xl font-semibold tracking-[-0.03em] text-white sm:text-3xl">Trust starts with clear boundaries.</h2>
          <div className="mt-7 grid gap-5 md:grid-cols-2">
            {HONEST_LIMITS.map((item) => (
              <div key={item.title} className="rx-home-boundary-item">
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-neutral-400">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="founder" className="rx-home-container mx-auto w-full max-w-[1320px] px-5 py-20 sm:px-8 lg:py-24">
        <div className="rx-home-founder grid gap-8 border-y border-white/[0.09] py-9 sm:py-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
          <div>
            <p className="rx-eyebrow">Built in Bengaluru</p>
            <h2 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-white sm:text-3xl">A small team. A serious problem.</h2>
            <p className="mt-2 text-sm text-neutral-400">Early-stage · Private beta</p>
          </div>
          <div>
            <p className="max-w-2xl text-sm leading-7 text-neutral-300">RaksHex is being built by its founder, K S Akshay, in Bengaluru, India. We&apos;re early, we&apos;re building in public, and we keep product claims tied to what works today.</p>
            <a href="mailto:akshaykammar31@gmail.com" className="rx-link mt-5">Talk to the founder <ArrowRight aria-hidden="true" /></a>
          </div>
        </div>
      </section>

      <section className="rx-home-container mx-auto w-full max-w-[1320px] px-5 pb-20 sm:px-8 lg:pb-28">
        <div className="rx-home-cta rx-card rx-card-accent relative overflow-hidden px-6 py-10 sm:px-12 sm:py-14 lg:px-16">
          <div className="rx-home-cta-content">
            <p className="rx-eyebrow">Access by request</p>
            <h2 className="mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.04em] text-white sm:text-4xl lg:text-5xl">Start with one key. See what you can protect.</h2>
            <p className="mt-4 max-w-xl text-sm leading-6 text-neutral-300 sm:text-base">Explore the interactive demo, or tell us what your team needs from a spend-control layer.</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-lg">Request beta access <ArrowRight className="rx-btn-arrow" aria-hidden="true" /></Link>
              <Link href="/demo" className="rx-btn rx-btn-secondary rx-btn-lg">Try the demo</Link>
            </div>
          </div>
          <div className="rx-home-cta-mark" aria-hidden="true"><Lock /></div>
        </div>
      </section>

      <Footer />
    </main>
  );
}
