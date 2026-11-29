import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { CatalogPlan } from "@/lib/billingCatalog";
import { Footer } from "@/components/layout/Footer";

const METERING_FAQ = [
  {
    q: "What is metered by RaksHex?",
    a: "Budget Lock meters OpenAI-compatible (/v1/chat/completions, /v1/responses, /v1/embeddings) and Anthropic (/v1/messages) calls routed through the RaksHex gateway. For each call, worst-case cost is reserved before sending from a price catalog of ~3,400 model entries and settled to real token cost afterwards.",
  },
  {
    q: "Are direct provider calls metered or capped?",
    a: "No. Calls sent directly to OpenAI, Anthropic, or another provider without routing through the RaksHex gateway are neither metered nor capped.",
  },
  {
    q: "Are the CLI checks metered?",
    a: "No. Local checks like rakshex secrets --bundle and rakshex retirements run locally on your build output and code and do not count toward gateway call volume.",
  },
  {
    q: "Can I buy a plan today?",
    a: "No. RaksHex is in private beta with no self-serve checkout. The prices above are planned reference tiers; request access to join an evaluation workspace.",
  },
] as const;

export function PricingView({ initialPlans }: { initialPlans: readonly CatalogPlan[] }) {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-white selection:bg-[#F5B638] selection:text-black">
      <main className="mx-auto max-w-7xl px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <header className="mb-12 border-b border-white/[0.08] pb-8">
          <p className="rx-eyebrow">
            Private beta · Planned pricing
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            Planned pricing
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-neutral-400">
            RaksHex is in private beta. These tiers are planned pricing for evaluation. Nothing can
            be purchased via self-serve checkout today, and access is by request.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {initialPlans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} popular={plan.id === "pro"} />
          ))}
        </div>

        <section className="mt-16 rx-card p-6 sm:p-8">
          <p className="rx-eyebrow">
            Metering FAQ
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-white">What is metered</h2>
          <dl className="mt-6 grid gap-6 md:grid-cols-2">
            {METERING_FAQ.map((item) => (
              <div key={item.q} className="rounded-xl border border-white/[0.08] bg-black/25 p-5">
                <dt className="text-base font-semibold text-white">{item.q}</dt>
                <dd className="mt-2 text-sm leading-6 text-neutral-400">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function PlanCard({ plan, popular }: { plan: CatalogPlan; popular?: boolean }) {
  const usd = (plan.usdAmount / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const inr = (plan.amount / 100).toLocaleString("en-IN");

  return (
    <div
      className={`relative flex flex-col justify-between rounded-2xl border bg-[#090D14]/75 p-8 ${
        popular ? "border-[#F5B638]/50" : "border-white/[0.08]"
      }`}
    >
      {popular && (
        <div className="absolute right-5 top-5 rounded-full border border-[#F5B638]/30 bg-[#F5B638]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FFD27A]">
          Planned team tier
        </div>
      )}
      <div>
        <h2 className="text-2xl font-semibold text-white">{plan.name}</h2>
        <div className="mt-4 mb-6">
          <p className="text-4xl font-bold text-white">
            ${usd}
            <span className="text-base font-normal text-neutral-500">/month</span>
          </p>
          <p className="mt-1 font-mono text-xs text-neutral-500">≈ ₹{inr}/month</p>
        </div>
        <ul className="mb-8 space-y-3 text-sm text-neutral-300">
          {plan.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2">
              <span className="text-[#F5B638]">✓</span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </div>

      <Link
        href="/waitlist"
        className={`rx-btn rx-btn-block mt-auto ${popular ? "rx-btn-primary" : "rx-btn-secondary"}`}
      >
        Request access <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
      </Link>
    </div>
  );
}
