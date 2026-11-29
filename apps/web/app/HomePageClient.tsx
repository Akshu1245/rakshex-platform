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
    body: "Point your OpenAI-compatible (/v1/chat/completions) or Anthropic (/v1/messages) client at the RaksHex gateway with a RaksHex key and an x-rakshex-agent-id header.",
  },
  {
    step: "02",
    title: "Set hard spend caps",
    body: "Configure monthly caps per workspace, per agent, and per gateway key. Alerts fire at 50%, 80%, and 100% via the budget.threshold webhook.",
  },
  {
    step: "03",
    title: "Refuse over-cap calls before they run",
    body: "Every applicable cap is checked together before the request is forwarded. Worst-case cost is reserved upfront, settled to real cost afterwards, and over-limit calls fail with HTTP 403 rakshex_budget_blocked.",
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
      "Hard spend caps checked before each OpenAI-compatible (/v1/chat/completions) or Anthropic (/v1/messages) call routed through the RaksHex gateway.",
    bullets: [
      "Checks workspace, agent, and gateway-key caps together before sending.",
      "Reserves worst-case cost from a catalog of ~3,400 models and settles to real cost afterwards. Each workspace's spend checks run one at a time, so two calls cannot both pass a cap at once.",
      "Auto-resets monthly caps, emits 50% / 80% / 100% budget.threshold webhooks, and lets you revoke a gateway key instantly (for example, when it leaks).",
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
      "Finds TypeScript call sites affected by an API change, proposes the minimal fix as a draft pull request, checks compilation, and waits for a human.",
    bullets: [
      "Verifies the patch compiles with tsc --noEmit (not a sandbox, not your test suite).",
      "Opens a draft PR only. It never merges automatically.",
      "Today: one migration rule, Stripe API version 2026-09-30.endive (payment_method_types → allowed_payment_method_types for card-only Checkout).",
    ],
    limit: "Prototype with a single migration rule today. Compilation check only; human review and test runs stay yours.",
    href: "/features#self-repair",
  },
  {
    num: "03",
    name: "Leaked-key alerts",
    icon: KeyRound,
    status: "In development",
    statusClass: "rx-status-dev",
    summary:
      "Bundle secret scanning and API retirement checks via the CLI today, paired with instant gateway key revocation.",
    bullets: [
      "rakshex secrets --bundle scans .next/static, dist, and build for browser-exposed keys (OpenAI incl. sk-proj, Anthropic, Google/Gemini, Stripe, AWS, GitHub, Slack).",
      "rakshex retirements flags code affected by API retirements before things break in production.",
      "One-button revoke kills the RaksHex gateway key immediately; provider-side revocation is planned.",
    ],
    limit: "One-button revoke disables the RaksHex gateway key; revoking upstream provider keys directly is planned.",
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
    body: "Built by an early-stage team in Bengaluru, India. The CLI and SDK are not yet published to npm. Access is by request, with no third-party security certifications yet.",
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
        <span className="ml-2 font-mono text-[11px] text-neutral-400">gateway · live requests</span>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
          Illustration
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
        {CONSOLE_ROWS.map((row, i) => (
          <div key={i} className="rx-console-row">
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
        <span className="text-rose-300">rakshex_budget_blocked</span>: worst-case reservation would
        exceed the cap, so the provider is never called.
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
    <div className="min-h-screen overflow-x-clip bg-transparent pb-0 pt-[94px] font-sans text-white selection:bg-[#14B8A6] selection:text-black">
      {/* Hero */}
      <section className="relative">
        <div className="rx-hero-bg" aria-hidden="true" />
        <div className="relative mx-auto grid w-full max-w-[1280px] gap-12 px-5 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-14 xl:px-8">
          <div>
            <Link href="/waitlist" className="rx-pill">
              <span className="rx-pill-tag">Private beta</span>
              <span>Budget Lock is open by request</span>
              <ArrowRight className="h-3.5 w-3.5 text-neutral-500" aria-hidden="true" />
            </Link>
            <h1 className="rx-hero-headline rx-gradient-text mt-6 max-w-3xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
              Cap what your code spends on APIs, before the call runs.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-neutral-400 sm:text-lg sm:leading-8">
              Spend limits and change safety for the APIs your code depends on:{" "}
              <strong className="font-medium text-neutral-100">Budget Lock</strong> (private beta)
              refuses calls over your cap before they cost money,{" "}
              <strong className="font-medium text-neutral-100">Self-Repair</strong> (prototype) drafts
              TypeScript fixes when an API changes, and{" "}
              <strong className="font-medium text-neutral-100">leaked-key alerts</strong> revoke a
              RaksHex key found in public code (live; starts once GitHub enrolls RaksHex).
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-lg">
                Request access <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
              </Link>
              <Link href="/demo" className="rx-btn rx-btn-secondary rx-btn-lg">
                See the demo
              </Link>
            </div>
            <p className="mt-6 text-xs leading-5 text-neutral-500">
              Works with the OpenAI and Anthropic SDKs. The current CLI and SDK are not yet
              published. Access is by request.
            </p>
          </div>

          <HeroConsole />
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="mx-auto w-full max-w-[1280px] px-5 py-16 sm:px-6 xl:px-8"
        aria-label="How Budget Lock works"
      >
        <SectionHead
          eyebrow="How Budget Lock works"
          title="One base-URL change. Pre-call spend enforcement."
          action={{ href: "/docs/quickstart", label: "Read the quickstart" }}
        />

        <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-start">
          <ol className="grid gap-4">
            {HOW_IT_WORKS.map((item) => (
              <li key={item.step} className="rx-card flex gap-5 p-5 sm:p-6">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#14B8A6]/35 bg-[#14B8A6]/10 font-mono text-xs font-semibold text-[#5EEAD4]">
                  {item.step}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-neutral-400">{item.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="rx-window lg:sticky lg:top-28">
            <div className="rx-window-bar">
              <span className="rx-window-dot" />
              <span className="rx-window-dot" />
              <span className="rx-window-dot" />
              <span className="ml-2 font-mono text-[11px] text-neutral-400">client.ts</span>
              <span className="ml-auto font-mono text-[10px] text-[#5EEAD4]">2 lines change</span>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-6 text-neutral-200">
              <code>{BASE_URL_SNIPPET}</code>
            </pre>
          </div>
        </div>
      </section>

      {/* Three parts */}
      <section
        id="parts"
        className="mx-auto w-full max-w-[1280px] px-5 py-16 sm:px-6 xl:px-8"
        aria-label="Three parts of RaksHex"
      >
        <SectionHead eyebrow="The three parts" title="Built in this order, with clear status for each." />

        <div className="grid gap-5 lg:grid-cols-3">
          {THREE_PARTS.map((part) => {
            const Icon = part.icon;
            return (
              <article key={part.name} className="rx-card rx-card-hover flex flex-col justify-between p-6 sm:p-7">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#5EEAD4]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className={`rx-status ${part.statusClass}`}>{part.status}</span>
                  </div>

                  <h3 className="mt-5 text-xl font-semibold tracking-[-0.01em] text-white">{part.name}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-300">{part.summary}</p>

                  <ul className="mt-5 space-y-2.5 text-[13px] leading-5 text-neutral-400">
                    {part.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14B8A6]" aria-hidden="true" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 border-t border-white/[0.07] pt-5">
                  <p className="text-xs leading-5 text-neutral-500">
                    <span className="font-semibold text-neutral-400">Limit: </span>
                    {part.limit}
                  </p>
                  <Link href={part.href} className="rx-link mt-4">
                    Learn more <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Honest limits */}
      <section
        id="limits"
        className="mx-auto w-full max-w-[1280px] px-5 py-16 sm:px-6 xl:px-8"
        aria-label="What RaksHex does not do"
      >
        <div className="rx-card p-6 sm:p-10">
          <div className="flex items-center gap-2 text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em]">
              Honest limits
            </span>
          </div>
          <h2 className="mt-3 text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
            What RaksHex does not do
          </h2>
          <div className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-2">
            {HONEST_LIMITS.map((item) => (
              <div key={item.title} className="border-l-2 border-amber-400/30 pl-4">
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-neutral-400">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Free CLI tools */}
      <section
        id="free-tools"
        className="mx-auto w-full max-w-[1280px] px-5 py-16 sm:px-6 xl:px-8"
        aria-label="Free CLI checks"
      >
        <SectionHead
          eyebrow="Free local checks"
          title="Two CLI checks you can run on your build and codebase."
          action={{ href: "/docs/cli", label: "CLI reference" }}
        />

        <div className="grid gap-5 md:grid-cols-2">
          <div className="rx-card rx-card-hover p-6 sm:p-7">
            <div className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-[#5EEAD4]">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              <code>rakshex retirements</code>
            </div>
            <h3 className="mt-4 text-lg font-semibold text-white">API retirement check</h3>
            <p className="mt-2 text-sm leading-6 text-neutral-400">
              Finds TypeScript call sites affected by scheduled or completed API retirements:
            </p>
            <ul className="mt-3 space-y-2 text-[13px] leading-5 text-neutral-400">
              <li className="flex gap-2.5">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#14B8A6]" />
                OpenAI Assistants API: shut down 2026-08-26.
              </li>
              <li className="flex gap-2.5">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#14B8A6]" />
                <span>
                  GPT-4o / 4.1 API retirement: reported for 2027-01-14 (reported, verify on
                  OpenAI&apos;s deprecations page).
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#14B8A6]" />
                Stripe API 2026-09-30.endive: Checkout card-only parameter change.
              </li>
            </ul>
          </div>

          <div className="rx-card rx-card-hover p-6 sm:p-7">
            <div className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-[#5EEAD4]">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <code>rakshex secrets --bundle</code>
            </div>
            <h3 className="mt-4 text-lg font-semibold text-white">Built-bundle secret scan</h3>
            <p className="mt-2 text-sm leading-6 text-neutral-400">
              Scans your built output (<code>.next/static</code>, <code>dist</code>,{" "}
              <code>build</code>) for keys that accidentally ship to browsers.
            </p>
            <p className="mt-3 text-[13px] leading-6 text-neutral-400">
              Detects OpenAI (including <code>sk-proj</code>), Anthropic, Google/Gemini, Stripe, AWS,
              GitHub, and Slack keys before you deploy.
            </p>
          </div>
        </div>
      </section>

      {/* Team */}
      <section className="mx-auto w-full max-w-[1280px] px-5 py-12 sm:px-6 xl:px-8" id="founder">
        <div className="grid gap-6 border-y border-white/[0.07] py-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
          <div>
            <p className="rx-eyebrow">Team</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
              Akshay Kammar &amp; team
            </h2>
            <p className="mt-1 text-sm text-neutral-400">Bengaluru, India</p>
          </div>
          <div>
            <p className="text-sm leading-6 text-neutral-400">
              RaksHex is built by an early-stage team in Bengaluru, India. We are in private beta and
              keep our claims limited to what the code does today.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="mailto:akshaykammar31@gmail.com" className="rx-btn rx-btn-secondary rx-btn-sm">
                akshaykammar31@gmail.com
              </a>
              <a
                href="https://www.instagram.com/rakshex.in?igsi=YWlzcDg2ODcybmpz"
                target="_blank"
                rel="noopener noreferrer"
                className="rx-btn rx-btn-ghost rx-btn-sm"
              >
                Instagram
              </a>
              <a
                href="https://www.reddit.com/u/RaksHex_in/s/8zzCSUdomW"
                target="_blank"
                rel="noopener noreferrer"
                className="rx-btn rx-btn-ghost rx-btn-sm"
              >
                Reddit
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto w-full max-w-[1280px] px-5 pb-24 pt-8 sm:px-6 xl:px-8">
        <div className="rx-card rx-card-accent overflow-hidden px-6 py-12 text-center sm:px-12 sm:py-16">
          <p className="rx-eyebrow justify-center">Private beta · access by request</p>
          <h2 className="mx-auto mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            Start by capping one gateway key.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-neutral-400 sm:text-base">
            Try the interactive browser simulation right now, or request a private-beta workspace for
            your team.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-lg">
              Request access <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
            </Link>
            <Link href="/demo" className="rx-btn rx-btn-secondary rx-btn-lg">
              See the demo
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
