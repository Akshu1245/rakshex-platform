import Link from "next/link";
import { ArrowRight, KeyRound, Lock, Mail, MapPin, Wrench } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "About",
  description:
    "RaksHex is built by an early-stage team in Bengaluru, India. Private beta: Budget Lock, Self-Repair prototype, and leaked-key / retirement checks.",
  alternates: { canonical: "/about" },
};

const FOCUS = [
  {
    icon: Lock,
    name: "Budget Lock",
    status: "Private beta",
    statusClass: "rx-status-live",
    body: "Hard pre-call spend caps across workspaces, agents, and gateway keys on OpenAI-compatible and Anthropic calls routed through the RaksHex gateway.",
  },
  {
    icon: Wrench,
    name: "Self-Repair",
    status: "Prototype",
    statusClass: "rx-status-proto",
    body: "TypeScript draft pull requests verified with tsc --noEmit when an API changes, starting with Stripe API 2026-09-30.endive.",
  },
  {
    icon: KeyRound,
    name: "Leaked-key alerts",
    status: "In development",
    statusClass: "rx-status-dev",
    body: "rakshex secrets --bundle scans built output for keys shipping to browsers, and rakshex retirements checks code against API retirements.",
  },
] as const;

const PRINCIPLES = [
  {
    title: "Enforce before the money is spent",
    body: "A cap that only reports after the bill is a dashboard. Budget Lock refuses the call before the provider is paid.",
  },
  {
    title: "Humans approve changes",
    body: "Self-Repair opens draft pull requests only. It never merges into your code on its own.",
  },
  {
    title: "Claim only what the code does",
    body: "Every page states status and limits. If a feature is a prototype or planned, we say so.",
  },
] as const;

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-slate-100">
      <section className="relative">
        <div className="rx-hero-bg" aria-hidden="true" />
        <header className="relative mx-auto max-w-[1180px] px-5 pb-14 pt-16 sm:px-6 sm:pt-20 xl:px-8">
          <p className="rx-eyebrow">About</p>
          <h1 className="rx-gradient-text mt-4 max-w-3xl text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
            Spend limits and change safety for the APIs your code depends on.
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-neutral-400 sm:text-lg">
            RaksHex is in private beta, built by an early-stage team in Bengaluru, India. The CLI
            and SDK are not yet published to npm. Access is by request.
          </p>
          <p className="mt-4 inline-flex items-center gap-2 text-sm text-neutral-500">
            <MapPin className="h-4 w-4 text-[#14B8A6]" aria-hidden="true" /> Bengaluru, India
          </p>
        </header>
      </section>

      <main className="mx-auto max-w-[1180px] px-5 pb-24 sm:px-6 xl:px-8">
        <section aria-label="What we focus on">
          <p className="rx-eyebrow">What we focus on</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-semibold tracking-[-0.025em] text-white">
            Three practical problems for teams shipping against LLM and third-party APIs.
          </h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {FOCUS.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.name} className="rx-card rx-card-hover p-6">
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#5EEAD4]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className={`rx-status ${f.statusClass}`}>{f.status}</span>
                  </div>
                  <h3 className="mt-5 text-lg font-semibold text-white">{f.name}</h3>
                  <p className="mt-2 text-sm leading-6 text-neutral-400">{f.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mt-20" aria-label="How we build">
          <p className="rx-eyebrow">How we build</p>
          <div className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-3">
            {PRINCIPLES.map((p) => (
              <div key={p.title} className="border-l-2 border-[#14B8A6]/40 pl-5">
                <h3 className="text-base font-semibold text-white">{p.title}</h3>
                <p className="mt-2 text-sm leading-6 text-neutral-400">{p.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rx-card rx-card-accent mt-20 grid gap-8 p-8 sm:p-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
          <div>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
              Talk to the team
            </h2>
            <p className="mt-3 text-sm leading-6 text-neutral-400">
              Questions about the private beta, a pilot, or security? Email us and a founder replies.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="mailto:rakshex@gmail.com" className="rx-btn rx-btn-secondary rx-btn-sm">
                <Mail aria-hidden="true" /> rakshex@gmail.com
              </a>
              <a href="mailto:akshaykammar31@gmail.com" className="rx-btn rx-btn-ghost rx-btn-sm">
                akshaykammar31@gmail.com
              </a>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 lg:justify-end">
            <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-lg">
              Request access <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
            </Link>
            <Link href="/demo" className="rx-btn rx-btn-secondary rx-btn-lg">
              See the demo
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
