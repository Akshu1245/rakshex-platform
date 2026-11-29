import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Demo: Budget Lock Simulator & Self-Repair Example",
  description:
    "Interactive browser simulation of RaksHex Budget Lock: set workspace and per-agent spend caps, reserve worst-case model cost, settle actual usage, trigger 50/80/100% alerts and HTTP 403 rakshex_budget_blocked.",
  alternates: {
    canonical: "/demo",
  },
  openGraph: {
    title: "Demo: Budget Lock Simulator | RaksHex",
    description:
      "Run a local browser simulation of RaksHex pre-call spend caps, worst-case cost reservation, threshold webhooks, and 403 rakshex_budget_blocked refusals.",
    url: "/demo",
  },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
