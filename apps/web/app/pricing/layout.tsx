import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Planned private-beta pricing for RaksHex Budget Lock. Access is by request; there is no self-serve checkout.",
  alternates: {
    canonical: "/pricing",
  },
  openGraph: {
    title: "Pricing | RaksHex",
    description:
      "Planned private-beta pricing for RaksHex Budget Lock. Access is by request; there is no self-serve checkout.",
    url: "/pricing",
  },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
