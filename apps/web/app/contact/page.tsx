import Link from "next/link";
import { ArrowRight, Mail, MapPin } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

export const metadata = {
  title: "Contact",
  description: "Contact the RaksHex team in Bengaluru, India for private-beta access, security reports, or questions.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-transparent pt-[94px] text-white">
      <main className="mx-auto max-w-4xl px-5 pb-20 pt-14 sm:px-6 xl:px-8">
        <header className="mb-12">
          <p className="rx-eyebrow">
            Contact
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            Get in touch
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-neutral-400">
            Questions about Budget Lock, Self-Repair (prototype), leaked-key checks, or private-beta
            access? Reach the team directly below.
          </p>
        </header>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-6 rx-card p-6">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#14B8A6]/25 bg-[#14B8A6]/10">
                <Mail className="h-4 w-4 text-[#14B8A6]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Email</h2>
                <p className="mt-1 text-sm text-neutral-400">
                  General &amp; security:{" "}
                  <a href="mailto:rakshex@gmail.com" className="text-[#14B8A6] hover:underline">
                    rakshex@gmail.com
                  </a>
                </p>
                <p className="mt-1 text-sm text-neutral-400">
                  Founder:{" "}
                  <a href="mailto:akshaykammar31@gmail.com" className="text-[#14B8A6] hover:underline">
                    akshaykammar31@gmail.com
                  </a>
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#14B8A6]/25 bg-[#14B8A6]/10">
                <MapPin className="h-4 w-4 text-[#14B8A6]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">Location</h2>
                <p className="mt-1 text-sm text-neutral-400">Bengaluru, India</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between rx-card p-6">
            <div>
              <h2 className="text-xl font-semibold text-white">Private-beta access</h2>
              <p className="mt-2 text-sm leading-6 text-neutral-400">
                The CLI and SDK are not yet published to npm. Request access to test Budget Lock on
                your OpenAI-compatible or Anthropic requests, or try the browser simulation first.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/waitlist"
                className="rx-btn rx-btn-primary"
              >
                Request access <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/demo"
                className="rx-btn rx-btn-secondary"
              >
                See the demo
              </Link>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
