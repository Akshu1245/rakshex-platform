import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-transparent px-5 pb-16 pt-[94px] text-white sm:px-6">
      <div className="w-full max-w-md rx-card p-8 shadow-[0_24px_80px_rgba(0,0,0,0.3)]">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-xs text-neutral-400 no-underline hover:text-white"
        >
          ← Home
        </Link>

        <div className="mt-6 flex h-10 w-10 items-center justify-center rounded-lg border border-[#14B8A6]/30 bg-[#14B8A6]/10 text-[#14B8A6]">
          <Lock className="h-5 w-5" aria-hidden="true" />
        </div>

        <p className="mt-5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#14B8A6]">
          Private beta
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
          Accounts are by invitation during the private beta
        </h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">
          Self-serve registration is not open yet. Request access and we will reach out with a
          private-beta invite and gateway instructions.
        </p>

        <div className="mt-7 flex flex-col gap-3">
          <Link
            href="/waitlist"
            className="rx-btn rx-btn-primary rx-btn-block"
          >
            Request access <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/demo"
            className="rx-btn rx-btn-secondary rx-btn-block"
          >
            See the browser demo
          </Link>
        </div>
      </div>
    </main>
  );
}
