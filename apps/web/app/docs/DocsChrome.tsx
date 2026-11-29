"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { RaksHexLogo } from "@/components/common/RaksHexLogo";

const TOC_BY_PATH: Record<string, { href: string; label: string }[]> = {
  "/docs": [
    { href: "#what-rakshex-does", label: "What RaksHex does" },
    { href: "#access", label: "Access & packages" },
    { href: "#guides", label: "Guides" },
  ],
  "/docs/quickstart": [
    { href: "#access", label: "1. Request access" },
    { href: "#base-url", label: "2. Change base URL" },
    { href: "#set-cap", label: "3. Set a hard cap" },
    { href: "#refusal", label: "4. What a refusal looks like" },
    { href: "#limits", label: "Honest limit" },
  ],
  "/docs/budget-lock": [
    { href: "#caps-and-scopes", label: "Caps & scopes" },
    { href: "#reservation", label: "Reservation & settlement" },
    { href: "#alerts", label: "Alerts & webhook payload" },
    { href: "#revocation", label: "Instant key revocation" },
    { href: "#limits", label: "Limits" },
  ],
  "/docs/self-repair": [
    { href: "#how-it-works", label: "How it works" },
    { href: "#stripe-endive", label: "Current rule: Stripe Endive" },
    { href: "#limits", label: "Limits" },
  ],
  "/docs/leaked-keys": [
    { href: "#bundle-scan", label: "Bundle secret scan" },
    { href: "#retirements", label: "API retirements check" },
    { href: "#revocation", label: "Key revocation" },
  ],
  "/docs/cli": [
    { href: "#secrets", label: "secrets" },
    { href: "#retirements", label: "retirements" },
    { href: "#repair", label: "repair" },
    { href: "#budgets", label: "Caps and spend" },
  ],
};

const NAV_LINKS = [
  { href: "/docs", label: "Overview" },
  { href: "/docs/quickstart", label: "Quickstart" },
  { href: "/docs/budget-lock", label: "Budget Lock" },
  { href: "/docs/self-repair", label: "Self-Repair" },
  { href: "/docs/leaked-keys", label: "Leaked keys" },
  { href: "/docs/cli", label: "CLI reference" },
  { href: "/docs/faq", label: "FAQ" },
] as const;

function navClass(active: boolean) {
  return active ? "sidenav-item active" : "sidenav-item";
}

export function DocsChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/docs";
  const toc = TOC_BY_PATH[pathname] ?? [];

  return (
    <div className="docs-root">
      <header className="docs-navbar">
        <Link href="/" className="docs-logo" aria-label="RaksHex home">
          <RaksHexLogo size={24} />
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
          <Link href="/features" className="text-xs font-medium text-neutral-400 hover:text-white">
            Product
          </Link>
          <Link href="/demo" className="text-xs font-medium text-neutral-400 hover:text-white">
            Demo
          </Link>
          <Link href="/docs" className="text-xs font-medium text-white">
            Docs
          </Link>
          <Link href="/pricing" className="text-xs font-medium text-neutral-400 hover:text-white">
            Pricing
          </Link>
          <Link href="/trust" className="text-xs font-medium text-neutral-400 hover:text-white">
            Trust
          </Link>
        </nav>

        <Link href="/waitlist" className="docs-cta">
          Request access
        </Link>
      </header>

      <div className="docs-tabs">
        <Link href="/docs" className={pathname === "/docs" ? "docs-tab active" : "docs-tab"}>
          Overview
        </Link>
        <Link
          href="/docs/quickstart"
          className={pathname === "/docs/quickstart" ? "docs-tab active" : "docs-tab"}
        >
          Quickstart
        </Link>
        <Link href="/docs/cli" className={pathname === "/docs/cli" ? "docs-tab active" : "docs-tab"}>
          CLI Reference
        </Link>
      </div>

      <div className="docs-body">
        <aside className="docs-sidebar">
          <nav className="docs-sidenav" aria-label="Documentation navigation">
            <div className="sidenav-group-label">Documentation</div>
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={navClass(pathname === item.href)}
                aria-current={pathname === item.href ? "page" : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <main className="docs-content">{children}</main>

        <aside className="docs-toc">
          {toc.length > 0 ? (
            <>
              <div className="toc-title">On this page</div>
              {toc.map((item, index) => (
                <a
                  key={item.href}
                  href={item.href}
                  className={index === 0 ? "toc-link active" : "toc-link"}
                >
                  {item.label}
                </a>
              ))}
            </>
          ) : (
            <div className="toc-title">RaksHex Docs</div>
          )}
        </aside>
      </div>
    </div>
  );
}
