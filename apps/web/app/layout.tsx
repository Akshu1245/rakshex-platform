import "./globals-insforge.css";
import "./globals.css";
import "./investor-beta.css";
import "./rx-ui.css";
// v2 design: loaded last so it re-skins every page. Remove to restore the old look.
import "./v2.css";
import type { Metadata, Viewport } from "next";
import { AuthProvider } from "../components/AuthProvider";
import { CookieConsent } from "../components/CookieConsent";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { OfflineBanner } from "../components/OfflineBanner";
import { TRPCProvider } from "@/lib/providers";
import AppShell from "@/components/AppShell";
import { ToastProvider } from "@/components/Toast";
import { TrialBanner } from "@/app/components/TrialBanner";
import { CrispChat } from "@/components/CrispChat";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.rakshex.in";

export const metadata: Metadata = {
  title: {
    default: "RaksHex: Spend Limits and Change Safety for Your APIs",
    template: "%s | RaksHex",
  },
  description:
    "Spend limits and change safety for the APIs your code depends on. Budget Lock enforces hard pre-call spend caps through the RaksHex gateway; Self-Repair (prototype) drafts TypeScript PRs on breaking API changes; leaked-key and retirement CLI checks catch risks early.",
  keywords: [
    "API spend limit",
    "LLM budget cap",
    "OpenAI gateway budget lock",
    "API retirement check",
    "RaksHex",
  ],
  metadataBase: new URL(SITE_URL),
  manifest: "/site.webmanifest",
  robots: { index: true, follow: true },
  openGraph: {
    title: "RaksHex: Spend Limits and Change Safety for Your APIs",
    description:
      "Budget Lock hard pre-call spend caps (private beta), Self-Repair draft PRs (prototype), and leaked-key alerts (partly live) and CLI retirement checks.",
    type: "website",
    siteName: "RaksHex",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "RaksHex: Spend Limits and Change Safety for Your APIs",
    description:
      "Budget Lock hard pre-call spend caps (private beta), Self-Repair draft PRs (prototype), and leaked-key alerts (partly live) and CLI retirement checks.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0A0A0A",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <TRPCProvider>
          <AuthProvider>
            <TrialBanner />
            <ToastProvider>
              <ErrorBoundary>
                <OfflineBanner />
                <AppShell>{children}</AppShell>
                <CrispChat />
              </ErrorBoundary>
              <CookieConsent />
            </ToastProvider>
          </AuthProvider>
        </TRPCProvider>
      </body>
    </html>
  );
}
