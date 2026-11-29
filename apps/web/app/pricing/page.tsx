import { EVALUATION_PLANS } from "@/lib/billingCatalog";
import { PricingView } from "./PricingView";

export const metadata = {
  title: "Pricing",
  description:
    "Planned private-beta pricing for RaksHex Budget Lock. Access is by request; there is no self-serve checkout.",
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  return <PricingView initialPlans={EVALUATION_PLANS} />;
}
