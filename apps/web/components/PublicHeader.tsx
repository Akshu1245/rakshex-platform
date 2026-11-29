"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, ShieldCheck, X } from "lucide-react";
import { RaksHexLogo } from "@/components/common/RaksHexLogo";

const HIDE_BANNER_PATHS = [
  "/login",
  "/register",
  "/reset-password",
  "/privacy",
  "/terms",
  "/cookies",
];

const NAV_ITEMS = [
  { href: "/features", label: "Product" },
  { href: "/demo", label: "Demo" },
  { href: "/docs", label: "Docs" },
  { href: "/pricing", label: "Pricing" },
  { href: "/trust", label: "Trust" },
  { href: "/console", label: "Console" },
] as const;

export function PublicHeader() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const showBanner = !HIDE_BANNER_PATHS.some((path) => pathname === path);

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <header className="fixed inset-x-0 top-0 z-50 w-full border-b border-white/10 bg-[#090D14]/95 backdrop-blur-xl">
      {showBanner && (
        <Link
          href="/waitlist"
          className="block border-b border-[#14B8A6]/20 bg-[#0B1414] no-underline hover:bg-[#0D1918]"
        >
          <div className="mx-auto flex h-[34px] w-full max-w-[1280px] items-center justify-center gap-2 px-5 text-center text-[11px] font-medium text-neutral-300 sm:text-xs">
            <ShieldCheck
              className="h-3.5 w-3.5 shrink-0 text-[#14B8A6]"
              aria-hidden="true"
            />
            <span>Private beta · Early prototype · Request access</span>
            <span className="hidden text-[#14B8A6] sm:inline">→</span>
          </div>
        </Link>
      )}

      <nav aria-label="Primary navigation">
        <div className="mx-auto flex h-[60px] w-full max-w-[1280px] items-center justify-between px-5 sm:px-6 xl:px-8">
          <div className="flex min-w-0 items-center gap-10">
            <Link
              href="/"
              className="shrink-0 no-underline"
              aria-label="RaksHex home"
            >
              <RaksHexLogo size={30} />
            </Link>

            <div className="hidden items-center gap-7 lg:flex">
              {NAV_ITEMS.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`text-sm font-medium no-underline transition-colors ${
                      active
                        ? "text-white"
                        : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link href="/waitlist" className="rx-btn rx-btn-primary rx-btn-sm">
              Request access
            </Link>
            <button
              type="button"
              className="rx-public-menu-toggle inline-flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-white/[0.03] text-white lg:hidden"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={
                mobileMenuOpen
                  ? "Close navigation menu"
                  : "Open navigation menu"
              }
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-public-navigation"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div
            id="mobile-public-navigation"
            className="border-t border-white/10 bg-[#090D14] px-5 py-5 lg:hidden"
          >
            <div className="mx-auto flex max-w-[1280px] flex-col gap-1">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMobileMenu}
                  className="rounded-md px-3 py-3 text-base font-medium text-neutral-200 no-underline hover:bg-white/[0.04] hover:text-white"
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>
    </header>
  );
}
