import HomePageClient from "./HomePageClient";

export const metadata = {
  title: { absolute: "RaksHex: Spend Limits and Change Safety for Your APIs" },
  description:
    "Budget Lock enforces hard spend caps before OpenAI-compatible and Anthropic calls run through the RaksHex gateway. Self-Repair (prototype) drafts TypeScript PRs on breaking API changes; leaked-key and retirement checks catch risks before release.",
  alternates: { canonical: "/" },
  keywords: [
    "LLM budget cap",
    "AI API spend limit",
    "OpenAI gateway budget lock",
    "API retirement check",
    "RaksHex",
  ],
  openGraph: {
    title: "RaksHex: Spend Limits and Change Safety for Your APIs",
    description:
      "Hard pre-call spend caps via the RaksHex gateway, TypeScript draft-PR self-repair (prototype), and leaked-key checks (in development).",
    url: "/",
  },
  twitter: {
    title: "RaksHex: Spend Limits and Change Safety for Your APIs",
    description:
      "Hard pre-call spend caps via the RaksHex gateway, TypeScript draft-PR self-repair (prototype), and leaked-key checks (in development).",
  },
};

export default function Page() {
  return <HomePageClient />;
}
