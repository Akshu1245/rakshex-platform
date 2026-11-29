"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

// Free Cloudflare Worker + D1 (cloudflare-free/access-api). No app backend needed.
const ACCESS_API_URL = (process.env.NEXT_PUBLIC_ACCESS_API_URL || "").replace(/\/$/, "");

const EVALUATION_OPTIONS = [
  {
    value: "Free",
    label: "Budget Lock evaluation",
    detail: "Cap OpenAI-compatible and Anthropic calls for a project",
  },
  {
    value: "Pro",
    label: "Team pilot",
    detail: "Workspace, agent, and key caps + 50/80/100% webhooks + Self-Repair prototype",
  },
  {
    value: "Enterprise",
    label: "Architecture & security review",
    detail: "Gateway deployment, key handling, and custom limits",
  },
] as const;

export default function WaitlistPage() {
  const [email, setEmail] = useState("");
  const [plan, setPlan] = useState<(typeof EVALUATION_OPTIONS)[number]["value"]>("Pro");
  const [submitted, setSubmitted] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot: humans never see or fill it
  const [status, setStatus] = useState<"idle" | "pending" | "error" | "invalid">("idle");
  const [viaEmail, setViaEmail] = useState(false);
  const joinWaitlist = { isPending: status === "pending", isError: status === "error" };
  const mailtoHref = `mailto:rakshex@gmail.com?subject=${encodeURIComponent(
    `RaksHex private beta request (${plan})`,
  )}&body=${encodeURIComponent(`Email: ${email.trim()}\nScope: ${plan}`)}`;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || status === "pending") return;
    if (!ACCESS_API_URL) {
      // No access API configured for this deploy: hand off to the visitor's email app.
      setViaEmail(true);
      setSubmitted(true);
      window.location.href = mailtoHref;
      return;
    }
    setStatus("pending");
    try {
      const res = await fetch(`${ACCESS_API_URL}/v1/access-requests`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), plan, website }),
      });
      if (res.ok) {
        setStatus("idle");
        setSubmitted(true);
        return;
      }
      setStatus(res.status === 400 ? "invalid" : "error");
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-transparent pt-[94px] text-white">
      <main className="px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="grid gap-10 lg:grid-cols-[0.92fr_1.08fr] lg:items-start">
            <div className="pt-2 lg:sticky lg:top-[126px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#F5B638]/25 bg-[#F5B638]/[0.07] px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-[#FFD27A]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Private beta
              </div>
              <h1 className="mt-5 text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-white sm:text-5xl">
                Request private-beta access.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-neutral-400">
                The current CLI and SDK are not yet published. Access is by request. Start by
                capping one gateway key and testing Budget Lock on non-critical traffic.
              </p>

              <div className="mt-8 space-y-4 border-t border-white/[0.08] pt-6">
                {[
                  "OpenAI-compatible (/v1/chat/completions) and Anthropic (/v1/messages) gateway",
                  "Pre-call hard spend caps per workspace, per agent, and per gateway key",
                  "No self-serve checkout or commitment required to request an invite",
                ].map((item) => (
                  <div key={item} className="flex items-start gap-2.5 text-sm leading-6 text-neutral-400">
                    <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-[#F5B638]" aria-hidden="true" />
                    {item}
                  </div>
                ))}
              </div>

              <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-xs">
                <Link href="/demo" className="font-semibold text-[#F5B638] no-underline hover:text-[#FFD27A]">
                  Try the browser demo →
                </Link>
                <Link href="/trust" className="font-semibold text-neutral-400 no-underline hover:text-white">
                  Review Trust Center →
                </Link>
              </div>
            </div>

            {!submitted ? (
              <div className="rounded-2xl border border-white/[0.09] bg-[#090D14]/75 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.25)] sm:p-8">
                <div>
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                    Access request
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-white">
                    Tell us how you plan to use RaksHex.
                  </h2>
                </div>

                <form onSubmit={handleSubmit} className="relative mt-7 space-y-6">
                  <div>
                    <label htmlFor="beta-email" className="block text-sm font-semibold text-neutral-300">
                      Work email
                    </label>
                    <p className="mt-1 text-xs leading-5 text-neutral-500">
                      Used for private-beta invite and onboarding follow-up only.
                    </p>
                    <input
                      id="beta-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      placeholder="you@company.com"
                      className="mt-3 min-h-12 w-full rounded-lg border border-white/10 bg-black/25 px-4 text-base text-white placeholder:text-neutral-600 focus:border-[#F5B638]/60 focus:outline-none"
                    />
                  </div>

                  <fieldset>
                    <legend className="text-sm font-semibold text-neutral-300">Evaluation scope</legend>
                    <div className="mt-3 space-y-2">
                      {EVALUATION_OPTIONS.map((option) => {
                        const active = plan === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setPlan(option.value)}
                            aria-pressed={active}
                            className={`w-full rounded-xl border p-4 text-left ${
                              active
                                ? "border-[#F5B638]/45 bg-[#F5B638]/[0.06]"
                                : "border-white/[0.08] bg-black/15 hover:border-white/15"
                            }`}
                          >
                            <span className={`block text-sm font-semibold ${active ? "text-[#FFD27A]" : "text-white"}`}>
                              {option.label}
                            </span>
                            <span className="mt-1 block text-xs leading-5 text-neutral-500">{option.detail}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <button
                    type="submit"
                    disabled={joinWaitlist.isPending}
                    className="rx-btn rx-btn-primary rx-btn-lg rx-btn-block"
                  >
                    {joinWaitlist.isPending ? (
                      "Sending request…"
                    ) : (
                      <>
                        Request access <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                    <label>
                      Website
                      <input
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                      />
                    </label>
                  </div>

                  {status === "invalid" && (
                    <div role="alert" className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-200">
                      Please check the email address and try again.
                    </div>
                  )}

                  {joinWaitlist.isError && (
                    <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-4 py-3 text-sm text-red-300">
                      We couldn&apos;t send your request just now. Email{" "}
                      <a
                        href={`mailto:rakshex@gmail.com?subject=${encodeURIComponent(`RaksHex private beta request (${plan})`)}&body=${encodeURIComponent(`Email: ${email}\nScope: ${plan}`)}`}
                        className="underline"
                      >
                        rakshex@gmail.com
                      </a>{" "}
                      directly and we&apos;ll send your invite.
                    </div>
                  )}
                </form>

                <p className="mt-5 text-xs leading-5 text-neutral-500">
                  By requesting access, you agree that RaksHex may contact you about the private beta.
                  See the <Link href="/privacy" className="text-neutral-300 underline underline-offset-2">Privacy Policy</Link>.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#F5B638]/25 bg-[#16140E] p-7 shadow-[0_24px_80px_rgba(0,0,0,0.25)] sm:p-9" aria-live="polite">
                <CheckCircle2 className="h-11 w-11 text-[#F5B638]" aria-hidden="true" />
                <p className="mt-6 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F5B638]">
                  {viaEmail ? "One more step" : "Request received"}
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-[-0.02em] text-white">
                  {viaEmail ? "Send the email to finish." : "You are in the beta queue."}
                </h2>
                {viaEmail ? (
                  <p className="mt-4 text-sm leading-6 text-neutral-400">
                    Your email app should open with the request filled in. Send it and we will reply to{" "}
                    <strong className="font-semibold text-white">{email}</strong> with a private-beta
                    invite. If nothing opened, email{" "}
                    <a href={mailtoHref} className="text-[#FFD27A] underline underline-offset-2">
                      rakshex@gmail.com
                    </a>
                    .
                  </p>
                ) : (
                  <p className="mt-4 text-sm leading-6 text-neutral-400">
                    We will use <strong className="font-semibold text-white">{email}</strong> to follow
                    up with a private-beta invite and gateway key setup instructions.
                  </p>
                )}
                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <Link
                    href="/demo"
                    className="rx-btn rx-btn-primary"
                  >
                    Try the browser demo
                  </Link>
                  <Link
                    href="/docs"
                    className="rx-btn rx-btn-secondary"
                  >
                    Read documentation
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
