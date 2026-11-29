import Link from "next/link";
import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "Security",
  description:
    "Security architecture for RaksHex Budget Lock: AES-256-GCM key encryption, SSRF redirect refusal, prompt non-storage on the budget path, one-at-a-time cap checks, and responsible disclosure.",
  alternates: { canonical: "/security" },
};

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-white">
      <main className="mx-auto max-w-4xl px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <header>
          <p className="rx-eyebrow">
            Security
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            Budget Lock security &amp; data handling
          </h1>
          <p className="mt-4 text-base leading-7 text-neutral-400">
            Private beta · aligned with the{" "}
            <Link href="/trust" className="text-[#14B8A6] hover:underline">
              Trust Center
            </Link>
            . This page states what controls are implemented today and what is still planned.
          </p>
        </header>

        <div className="mt-12 space-y-8">
          <section className="rx-card p-6 sm:p-8">
            <h2 className="text-2xl font-semibold text-white">1. Key storage &amp; API boundaries</h2>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-neutral-300">
              <li>
                <strong>AES-256-GCM at rest:</strong> Upstream provider API keys are encrypted at
                rest with AES-256-GCM before persistence.
              </li>
              <li>
                <strong>Never returned by the API:</strong> Stored provider keys are write-only and
                are never returned on read or list API responses.
              </li>
              <li>
                <strong>Instant gateway key revocation:</strong> RaksHex gateway keys can be
                revoked immediately so further calls using a leaked gateway key are rejected.
              </li>
            </ul>
          </section>

          <section className="rx-card p-6 sm:p-8">
            <h2 className="text-2xl font-semibold text-white">2. Gateway &amp; budget path</h2>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-neutral-300">
              <li>
                <strong>No SSRF via redirects:</strong> The gateway refuses HTTP redirects from
                upstream provider responses rather than following them automatically.
              </li>
              <li>
                <strong>No prompt storage on the budget path:</strong> Budget Lock records token
                counts, model identifiers, and reserved/settled cost, not raw prompt or
                completion text.
              </li>
              <li>
                <strong>One-at-a-time cap checks:</strong> Worst-case reservation and post-call
                settlement run in one Cloudflare Durable Object per workspace, which handles one
                check at a time, so parallel requests cannot both pass a cap.
              </li>
              <li>
                <strong>Gateway scope boundary:</strong> Budget Lock only enforces caps on traffic
                routed through the RaksHex gateway. Direct calls to providers are not metered or
                capped.
              </li>
            </ul>
          </section>

          <section className="rounded-2xl border border-amber-400/20 bg-[#090D14]/80 p-6 sm:p-8">
            <h2 className="text-2xl font-semibold text-white">3. What is not in place yet</h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-6 text-neutral-300">
              <li>• SOC 2 Type I / II audit: not completed yet (planned).</li>
              <li>• Third-party penetration test: not completed yet (planned).</li>
              <li>• ISO 27001 or PCI DSS certification: none claimed.</li>
            </ul>
          </section>

          <section className="rx-card p-6 sm:p-8">
            <h2 className="text-2xl font-semibold text-white">4. Responsible disclosure</h2>
            <p className="mt-3 text-sm leading-6 text-neutral-300">
              Report suspected vulnerabilities or security concerns to{" "}
              <a href="mailto:rakshex@gmail.com" className="text-[#14B8A6] hover:underline">
                rakshex@gmail.com
              </a>{" "}
              or{" "}
              <a href="mailto:security@rakshex.in" className="text-[#14B8A6] hover:underline">
                security@rakshex.in
              </a>
              . Please do not include live API keys, credentials, or sensitive customer payloads in
              email.
            </p>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}
