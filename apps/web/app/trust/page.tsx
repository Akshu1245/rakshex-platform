import Link from "next/link";
import { DatabaseZap, KeyRound, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "Trust Center",
  description:
    "How Budget Lock handles provider keys (AES-256-GCM), redirect/SSRF protection, prompt non-storage, one-at-a-time cap checks, and what certifications are not yet in place.",
  alternates: { canonical: "/trust" },
};

const DATA_HANDLING = [
  {
    icon: KeyRound,
    title: "Provider keys encrypted with AES-256-GCM",
    body: "Upstream provider API keys stored for gateway routing are encrypted at rest with AES-256-GCM and are never returned by the API.",
  },
  {
    icon: ShieldCheck,
    title: "Gateway refuses provider redirects (no SSRF)",
    body: "The RaksHex gateway refuses HTTP redirects from upstream providers so a response cannot redirect server-side requests to internal or unintended hosts.",
  },
  {
    icon: Lock,
    title: "Prompts are not stored by the budget path",
    body: "Budget Lock tracks token counts, model ID, and reserved/settled spend for cap enforcement. Prompt and completion text are not persisted by the budget path.",
  },
  {
    icon: DatabaseZap,
    title: "Spend checks run one at a time per workspace",
    body: "Each workspace's caps and spend live in one Cloudflare Durable Object, which handles one reservation or settlement at a time, so two calls cannot both pass a cap. In our tests, 30 simultaneous calls against a cap with room for 10 let exactly 10 through.",
  },
] as const;

export default function TrustCenter() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-slate-100">
      <main className="mx-auto max-w-5xl px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <header className="max-w-3xl">
          <p className="rx-eyebrow">
            Trust Center
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            How Budget Lock handles keys, requests, and spend state.
          </h1>
          <p className="mt-4 text-base leading-7 text-neutral-400">
            Plain facts about what is implemented in RaksHex today and what formal audits are
            still planned.
          </p>
        </header>

        <section className="mt-12 grid gap-4 md:grid-cols-2">
          {DATA_HANDLING.map(({ icon: Icon, title, body }) => (
            <article
              key={title}
              className="rx-card p-6"
            >
              <Icon className="h-5 w-5 text-[#14B8A6]" aria-hidden="true" />
              <h2 className="mt-4 text-xl font-semibold text-white">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-neutral-400">{body}</p>
            </article>
          ))}
        </section>

        <section className="mt-10 rounded-2xl border border-amber-400/20 bg-[#090D14]/80 p-6 sm:p-8">
          <div className="flex items-center gap-2 text-amber-300">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em]">
              What is not in place yet
            </span>
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-white">Planned audits &amp; certifications</h2>
          <ul className="mt-4 space-y-2.5 text-sm leading-6 text-neutral-300">
            <li>• No SOC 2 Type I or Type II report yet (planned).</li>
            <li>• No ISO 27001 certification yet (planned).</li>
            <li>• No third-party penetration test completed yet (planned).</li>
            <li>• No uptime SLA during the private beta.</li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/security"
              className="rx-btn rx-btn-secondary"
            >
              Security details
            </Link>
            <Link
              href="/legal"
              className="rx-btn rx-btn-secondary"
            >
              Legal Center
            </Link>
          </div>
        </section>

        <section className="mt-10 rx-card p-6 sm:p-8">
          <h2 className="text-xl font-semibold text-white">Responsible disclosure</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-400">
            To report a security issue or vulnerability, email{" "}
            <a href="mailto:rakshex@gmail.com" className="text-[#14B8A6] hover:underline">
              rakshex@gmail.com
            </a>{" "}
            (or{" "}
            <a href="mailto:security@rakshex.in" className="text-[#14B8A6] hover:underline">
              security@rakshex.in
            </a>
            ). Do not send live provider keys, passwords, or customer secrets over email. See{" "}
            <a href="/.well-known/security.txt" className="text-[#14B8A6] hover:underline">
              security.txt
            </a>
            .
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
