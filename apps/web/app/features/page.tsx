import Link from "next/link";
import { AlertTriangle, ArrowRight, KeyRound, Lock, Wrench } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "Product: Budget Lock, Self-Repair & Leaked-Key Alerts",
  description:
    "How RaksHex works today: Budget Lock pre-call spend caps (private beta), Self-Repair draft PRs for TypeScript API changes (prototype), and leaked-key alerts (partly live) and CLI retirement checks.",
  alternates: { canonical: "/features" },
  openGraph: {
    title: "Product: Budget Lock, Self-Repair & Leaked-Key Alerts | RaksHex",
    description:
      "Hard pre-call spend caps on the RaksHex gateway, TypeScript draft-PR self-repair prototype, and leaked-key alerts.",
    url: "/features",
  },
};

const SECTIONS = [
  {
    id: "budget-lock",
    num: "01",
    icon: Lock,
    name: "Budget Lock",
    status: "Private beta",
    statusClass: "rx-status-live",
    what: "Hard monthly spend caps for OpenAI-compatible (/v1/chat/completions) and Anthropic (/v1/messages) API calls, plus instant gateway key revocation.",
    how: [
      "Route calls through the RaksHex gateway by changing your client base URL and authenticating with a RaksHex gateway key (plus an optional x-rakshex-agent-id header).",
      "Before forwarding a call, RaksHex checks every cap that applies (workspace cap, agent cap, and gateway-key cap) together in one check.",
      "If any cap would be exceeded, the gateway refuses the call immediately with HTTP 403 rakshex_budget_blocked.",
      "Otherwise, the worst-case cost is reserved upfront (priced per model from a price catalog of ~3,400 model entries) and settled to the real cost afterwards. Spend checks run in one Cloudflare Durable Object per workspace, which handles one spend check at a time, so two calls cannot both pass a cap at the same moment.",
      "Monthly caps reset automatically. Threshold alerts fire at 50%, 80%, and 100% via the budget.threshold webhook. Revoke any single gateway key immediately if it leaks.",
    ],
    limit:
      "Only calls routed through the RaksHex gateway are capped. Calls made directly to a provider endpoint are not metered or blocked.",
  },
  {
    id: "self-repair",
    num: "02",
    icon: Wrench,
    name: "Self-Repair",
    status: "Prototype",
    statusClass: "rx-status-proto",
    what: "When an API you depend on changes, RaksHex locates affected TypeScript call sites, proposes the minimal fix as a draft pull request, verifies compilation, and waits for a human.",
    how: [
      "Scans your TypeScript codebase for call sites matching a known breaking API migration rule.",
      "Generates the minimal patch and opens a DRAFT pull request for review. It never merges automatically.",
      "Runs tsc --noEmit to verify the proposed change compiles.",
      "Today, Self-Repair implements one migration rule: Stripe API version 2026-09-30.endive (payment_method_types → allowed_payment_method_types for card-only Checkout).",
    ],
    limit:
      "Prototype limited to one migration rule today. Verification runs tsc --noEmit only. It is not a sandbox and not your test suite.",
  },
  {
    id: "leaked-keys",
    num: "03",
    icon: KeyRound,
    name: "Leaked-key alerts & retirement checks",
    status: "In development",
    statusClass: "rx-status-dev",
    what: "CLI checks to catch keys bundled into browser assets and APIs facing retirement, paired with instant RaksHex gateway-key revocation.",
    how: [
      "rakshex secrets --bundle scans your built output (.next/static, dist, build) for keys that ship to browsers: OpenAI (including sk-proj), Anthropic, Google/Gemini, Stripe, AWS, GitHub, and Slack.",
      "rakshex retirements checks your codebase for calls affected by OpenAI Assistants API (shut down 2026-08-26), GPT-4o/4.1 API retirement (reported for 2027-01-14; verify on OpenAI's deprecations page), and Stripe Endive.",
      "One-button revoke kills a compromised RaksHex gateway key immediately so calls through that key stop.",
    ],
    limit:
      "Today, instant revoke kills the RaksHex gateway key; upstream provider-side key revocation is planned.",
  },
] as const;

function WindowBar({ title, note }: { title: string; note?: string }) {
  return (
    <div className="rx-window-bar">
      <span className="rx-window-dot" />
      <span className="rx-window-dot" />
      <span className="rx-window-dot" />
      <span className="ml-2 font-mono text-[11px] text-neutral-400">{title}</span>
      {note && (
        <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-500">
          {note}
        </span>
      )}
    </div>
  );
}

function BudgetVisual() {
  const steps = [
    { label: "Your app", sub: "OpenAI / Anthropic SDK" },
    { label: "RaksHex gateway", sub: "check caps · reserve worst case" },
    { label: "Provider", sub: "called only if every cap allows" },
  ];
  return (
    <div className="rx-window">
      <WindowBar title="request path" note="How it works" />
      <div className="space-y-3 p-5">
        {steps.map((s, i) => (
          <div key={s.label}>
            <div
              className={`rounded-xl border px-4 py-3 ${
                i === 1 ? "border-[#F5B638]/40 bg-[#F5B638]/[0.07]" : "border-white/10 bg-white/[0.02]"
              }`}
            >
              <p className="text-sm font-semibold text-white">{s.label}</p>
              <p className="mt-0.5 font-mono text-[11px] text-neutral-400">{s.sub}</p>
            </div>
            {i < steps.length - 1 && (
              <div className="ml-6 h-4 w-px bg-gradient-to-b from-[#F5B638]/60 to-transparent" aria-hidden="true" />
            )}
          </div>
        ))}
      </div>
      <div className="border-t border-white/[0.06] px-5 py-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-rose-300">
          Over the cap → HTTP 403, provider never called
        </p>
        <pre className="mt-2 overflow-x-auto font-mono text-[11.5px] leading-5 text-neutral-300">
          <code>{`{
  "error": {
    "type": "policy_error",
    "code": "rakshex_budget_blocked",
    "message": "…"
  }
}`}</code>
        </pre>
      </div>
    </div>
  );
}

function RepairVisual() {
  return (
    <div className="rx-window">
      <WindowBar title="checkout.ts: draft PR" note="Example" />
      <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6">
        <code>
          <span className="text-neutral-500">{"  const session = await stripe.checkout.sessions.create({\n"}</span>
          <span className="block bg-rose-500/10 text-rose-300">{"-   payment_method_types: [\"card\"],"}</span>
          <span className="block bg-emerald-500/10 text-emerald-300">{"+   allowed_payment_method_types: [\"card\"],"}</span>
          <span className="text-neutral-500">{"    mode: \"payment\",\n  });"}</span>
        </code>
      </pre>
      <div className="grid gap-2 border-t border-white/[0.06] p-5 font-mono text-[11.5px]">
        <span className="text-[#FFD27A]">✓ tsc --noEmit passed</span>
        <span className="text-amber-300">● Draft pull request: waiting for human review</span>
        <span className="text-neutral-500">Never merged automatically</span>
      </div>
    </div>
  );
}

function KeysVisual() {
  return (
    <div className="rx-window">
      <WindowBar title="terminal" note="Example" />
      <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6 text-neutral-300">
        <code>
          <span className="text-neutral-500">$ </span>
          {"rakshex secrets --bundle\n"}
          <span className="text-neutral-500">{"scanning .next/static …\n\n"}</span>
          <span className="text-rose-300">{"✗ OpenAI key (sk-proj-…) in a browser bundle\n"}</span>
          <span className="text-neutral-500">{"  .next/static/chunks/app-….js\n\n"}</span>
          <span className="text-neutral-500">$ </span>
          {"rakshex retirements\n"}
          <span className="text-amber-300">{"! Stripe 2026-09-30.endive affects 1 call site\n"}</span>
        </code>
      </pre>
    </div>
  );
}

const VISUALS = { "budget-lock": BudgetVisual, "self-repair": RepairVisual, "leaked-keys": KeysVisual };

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-slate-100">
      <section className="relative">
        <div className="rx-hero-bg" aria-hidden="true" />
        <header className="relative mx-auto max-w-[1180px] px-5 pb-10 pt-16 sm:px-6 sm:pt-20 xl:px-8">
          <p className="rx-eyebrow">Product</p>
          <h1 className="rx-gradient-text mt-4 max-w-3xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
            Spend limits and change safety for the APIs your code depends on.
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-neutral-400 sm:text-lg">
            RaksHex is in private beta, built by its founder in Bengaluru, India. The current CLI
            and SDK are not yet published. Access is by request. Below is what each part
            does today, how it works, its status, and where it stops.
          </p>
          <nav className="mt-9 flex flex-wrap gap-2" aria-label="Product sections">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="rx-pill pl-3">
                <span className="font-mono text-[11px] text-[#FFD27A]">{s.num}</span>
                <span>{s.name}</span>
              </a>
            ))}
          </nav>
        </header>
      </section>

      <main className="mx-auto max-w-[1180px] px-5 pb-20 sm:px-6 xl:px-8">
        {SECTIONS.map((section, idx) => {
          const Icon = section.icon;
          const Visual = VISUALS[section.id];
          return (
            <section
              key={section.id}
              id={section.id}
              className="scroll-mt-32 border-t border-white/[0.07] py-16 sm:py-20"
            >
              <div
                className={`grid gap-10 lg:grid-cols-2 lg:items-start lg:gap-14 ${
                  idx % 2 === 1 ? "lg:[&>*:first-child]:order-2" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#FFD27A]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className={`rx-status ${section.statusClass}`}>{section.status}</span>
                  </div>
                  <h2 className="mt-5 text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
                    {section.name}
                  </h2>
                  <p className="mt-4 text-base leading-7 text-neutral-300">{section.what}</p>

                  <ol className="mt-7 space-y-4">
                    {section.how.map((step, i) => (
                      <li key={step} className="flex gap-4">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] font-mono text-[11px] text-neutral-300">
                          {i + 1}
                        </span>
                        <span className="text-sm leading-6 text-neutral-400">{step}</span>
                      </li>
                    ))}
                  </ol>

                  <div className="mt-8 flex gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.04] p-4">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                    <p className="text-sm leading-6 text-neutral-300">
                      <span className="font-semibold text-amber-200">Honest limit: </span>
                      {section.limit}
                    </p>
                  </div>
                </div>

                <div className="lg:sticky lg:top-32">
                  <Visual />
                </div>
              </div>
            </section>
          );
        })}

        <div className="rx-card rx-card-accent mt-4 px-6 py-12 text-center sm:px-12">
          <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">
            Start by capping one gateway key.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-neutral-400 sm:text-base">
            Request a private-beta workspace, or try the browser simulation first.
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
      </main>
      <Footer />
    </div>
  );
}
