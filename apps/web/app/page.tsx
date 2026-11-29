// v2 design. The previous homepage is kept in ./HomePageClient (unchanged).
import HomeV2 from "./HomeV2";

export const metadata = {
  title: { absolute: "RaksHex: Spend Limits and Change Safety for Your APIs" },
  description:
    "RaksHex Budget Lock enforces workspace, agent, and gateway-key spend caps on supported API calls routed through its gateway. Self-Repair is an early prototype; leaked-key scanning is in development.",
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
      "Hard pre-call spend caps via the RaksHex gateway, TypeScript draft-PR self-repair (prototype), and leaked-key alerts (partly live).",
    url: "/",
  },
  twitter: {
    title: "RaksHex: Spend Limits and Change Safety for Your APIs",
    description:
      "Hard pre-call spend caps via the RaksHex gateway, TypeScript draft-PR self-repair (prototype), and leaked-key alerts (partly live).",
  },
};

export default function Page() {
  return <HomeV2 />;
}
