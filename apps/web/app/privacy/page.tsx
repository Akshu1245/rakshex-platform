import Link from "next/link";

export const metadata = {
  title: "Privacy Policy | RaksHex",
  description: "How RaksHex handles account, workspace, and AI governance data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicy() {
  return (
    <main className="min-h-screen bg-transparent px-6 pb-20 pt-32 text-slate-300">
      <article className="mx-auto max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-wide text-[#14B8A6]">Legal</p>
        <h1 className="mt-3 text-4xl font-bold text-white">Privacy Policy</h1>
        <p className="mt-3 text-sm text-slate-500">Effective 29 November 2026</p>

        <div className="mt-12 space-y-10 text-sm leading-7 text-slate-300">
          <section>
            <h2 className="text-xl font-semibold text-white">Roles</h2>
            <p className="mt-3">
              RaksHex, operated by its founder K S Akshay in Bengaluru, India (not yet incorporated). We act as controller or
              data fiduciary for our website, account, billing, security, and sales data. For
              Customer Data in a workspace, the Customer controls the purpose and RaksHex acts as a
              processor or service provider under the applicable DPA.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-semibold text-white">Data we handle</h2>
            <p className="mt-3">
              During the private beta: the email and plan you send with an access request, workspace
              names, hashed gateway keys, your AI provider keys (encrypted), spend caps, and one
              audit record per gateway call (model, token counts, cost, decision, time). We do not
              take payments, so we hold no card details.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-semibold text-white">Prompt and credential boundaries</h2>
            <p className="mt-3">
              The gateway forwards your prompts and the provider&apos;s replies, and stores neither.
              It reads only the model name, the output limit and the token usage it needs to price
              and cap the call. Provider keys are encrypted with AES-256-GCM and are never returned
              by any API.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-semibold text-white">Retention and sharing</h2>
            <p className="mt-3">
              We keep beta data only to run the service and support you. Gateway audit records
              (token counts, cost, model and the allow or block decision; never prompts or
              replies) are deleted automatically after 90 days, and leaked-key reports after 365
              days. Access requests and workspace settings are kept until you ask us to delete them
              or the private beta ends. Our hosting providers are listed in the Subprocessor
              Register.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-semibold text-white">Your rights</h2>
            <p className="mt-3">
              Depending on applicable law, you may request access, correction, deletion, export,
              restriction, objection, withdrawal of consent, or grievance redressal. Email
              privacy@rakshex.in from your account address. Workspace-controlled requests may need
              to be handled by the Customer administrator.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-semibold text-white">Security and contact</h2>
            <p className="mt-3">
              We use access controls, encryption measures, audit logging, rate limits, and incident
              response processes designed for the Service. To report a vulnerability, email
              security@rakshex.in. For privacy questions or requests, email privacy@rakshex.in.
            </p>
          </section>
        </div>

        <div className="mt-12 border border-slate-800 p-6 text-sm text-slate-400">
          Read the detailed policy, Data Processing Addendum, retention schedule, and subprocessor
          register in the{" "}
          <Link className="font-semibold text-[#14B8A6] hover:underline" href="/legal">
            RaksHex Legal Center
          </Link>
          .
        </div>
      </article>
    </main>
  );
}
