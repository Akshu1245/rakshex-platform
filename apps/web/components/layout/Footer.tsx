import Link from "next/link";
import { Instagram, Mail, MessageCircle } from "lucide-react";
import { RaksHexLogo } from "@/components/common/RaksHexLogo";

const INSTAGRAM_URL = "https://www.instagram.com/rakshex.in?igsi=YWlzcDg2ODcybmpz";
const REDDIT_URL = "https://www.reddit.com/u/RaksHex_in/s/8zzCSUdomW";
const CONTACT_EMAIL = "rakshex@gmail.com";
const FOUNDER_EMAIL = "akshaykammar31@gmail.com";

export function Footer() {
  return (
    <footer className="relative w-full border-t border-white/[0.08] bg-[#070A0F]/70 py-12">
      <div className="mx-auto w-full max-w-[1280px] px-5 sm:px-6 xl:px-8">
        <div className="grid gap-10 lg:grid-cols-[1.35fr_repeat(3,0.75fr)]">
          <div className="max-w-sm">
            <Link href="/" className="inline-flex no-underline" aria-label="RaksHex home">
              <RaksHexLogo size={30} />
            </Link>
            <p className="mt-4 text-sm leading-6 text-neutral-400">
              Spend limits and change safety for the APIs your code depends on.
            </p>
            <p className="mt-3 text-xs leading-5 text-neutral-500">
              Private beta · Early-stage team in Bengaluru, India · Access by request
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="rx-btn rx-btn-secondary rx-btn-sm"
              >
                <Instagram className="h-4 w-4" aria-hidden="true" /> Instagram
              </a>
              <a
                href={REDDIT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="rx-btn rx-btn-secondary rx-btn-sm"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" /> Reddit
              </a>
            </div>
          </div>

          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
              Product
            </p>
            <div className="mt-4 flex flex-col gap-3 text-sm">
              <Link href="/features#budget-lock" className="w-fit text-neutral-400 no-underline hover:text-white">
                Budget Lock
              </Link>
              <Link href="/features#self-repair" className="w-fit text-neutral-400 no-underline hover:text-white">
                Self-Repair
              </Link>
              <Link href="/features#leaked-keys" className="w-fit text-neutral-400 no-underline hover:text-white">
                Leaked-key alerts
              </Link>
              <Link href="/demo" className="w-fit text-neutral-400 no-underline hover:text-white">
                Demo
              </Link>
              <Link href="/pricing" className="w-fit text-neutral-400 no-underline hover:text-white">
                Pricing
              </Link>
            </div>
          </div>

          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
              Developers
            </p>
            <div className="mt-4 flex flex-col gap-3 text-sm">
              <Link href="/docs" className="w-fit text-neutral-400 no-underline hover:text-white">
                Docs
              </Link>
              <Link href="/docs/quickstart" className="w-fit text-neutral-400 no-underline hover:text-white">
                Quickstart
              </Link>
              <Link href="/docs/cli" className="w-fit text-neutral-400 no-underline hover:text-white">
                CLI
              </Link>
            </div>
          </div>

          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
              Trust
            </p>
            <div className="mt-4 flex flex-col gap-3 text-sm">
              <Link href="/trust" className="w-fit text-neutral-400 no-underline hover:text-white">
                Trust Center
              </Link>
              <Link href="/security" className="w-fit text-neutral-400 no-underline hover:text-white">
                Security
              </Link>
              <Link href="/privacy" className="w-fit text-neutral-400 no-underline hover:text-white">
                Privacy
              </Link>
              <Link href="/terms" className="w-fit text-neutral-400 no-underline hover:text-white">
                Terms
              </Link>
              <Link href="/legal/dpa" className="w-fit text-neutral-400 no-underline hover:text-white">
                DPA
              </Link>
              <Link href="/legal/refund" className="w-fit text-neutral-400 no-underline hover:text-white">
                Refund policy
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t border-white/[0.08] pt-6 text-sm text-neutral-500 md:flex-row md:items-center md:justify-between">
          <p>© 2026 RaksHex. Bengaluru, India.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="inline-flex items-center gap-1.5 text-neutral-400 no-underline hover:text-white"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {CONTACT_EMAIL}
            </a>
            <a
              href={`mailto:${FOUNDER_EMAIL}`}
              className="inline-flex items-center gap-1.5 text-neutral-400 no-underline hover:text-white"
            >
              Founder contact
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
