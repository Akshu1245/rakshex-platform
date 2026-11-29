/**
 * Static private-beta evaluation catalog rendered on /pricing without requiring
 * a live backend connection.
 */
export type EvaluationPlanId = "free" | "pro" | "enterprise";

export type EvaluationPlan = {
  id: EvaluationPlanId;
  name: string;
  usdAmount: number;
  amount: number;
  currency: "INR";
  interval: "monthly";
  features: readonly string[];
  popular?: boolean;
};

export const EVALUATION_PLANS: readonly EvaluationPlan[] = [
  {
    id: "free",
    name: "RaksHex Free",
    usdAmount: 0,
    amount: 0,
    currency: "INR",
    interval: "monthly",
    features: [
      "Budget Lock gateway evaluation quota (OpenAI-compatible & Anthropic)",
      "Per-workspace, per-agent, and per-key hard spend caps",
      "Worst-case pre-call reservation & real-cost settlement (~3,400-entry price catalog)",
      "Free CLI checks: rakshex secrets --bundle & rakshex retirements",
    ],
  },
  {
    id: "pro",
    name: "RaksHex Pro",
    usdAmount: 9900,
    amount: 829900,
    currency: "INR",
    interval: "monthly",
    popular: true,
    features: [
      "Higher monthly Budget Lock gateway call volume",
      "Automatic monthly cap resets",
      "50% / 80% / 100% budget.threshold webhook alerts",
      "Instant gateway key revocation",
      "Up to 5 team members · email support (best effort, no SLA)",
    ],
  },
  {
    id: "enterprise",
    name: "RaksHex Enterprise",
    usdAmount: 49900,
    amount: 4159900,
    currency: "INR",
    interval: "monthly",
    features: [
      "Custom Budget Lock gateway volume",
      "Everything in Pro",
      "Architecture & gateway rollout review",
      "Up to 25 team members",
      "Priority email support (best effort, no SLA)",
    ],
  },
] as const;

export function evaluationPlanById(id: EvaluationPlanId): EvaluationPlan {
  const plan = EVALUATION_PLANS.find((p) => p.id === id);
  if (!plan) {
    throw new Error(`Unknown evaluation plan: ${id}`);
  }
  return plan;
}

export type CatalogPlan = {
  id: string;
  name: string;
  usdAmount: number;
  amount: number;
  features: readonly string[];
};

/** Decode a tRPC superjson GET envelope or a raw plan array. */
export function parseGetPlansPayload(payload: unknown): CatalogPlan[] | null {
  let data: unknown = payload;
  if (payload && typeof payload === "object" && "result" in payload) {
    data = (payload as { result?: { data?: { json?: unknown } } }).result?.data?.json;
  }
  if (!Array.isArray(data)) return null;
  const plans: CatalogPlan[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string" || typeof r.name !== "string") continue;
    if (typeof r.usdAmount !== "number" || typeof r.amount !== "number") continue;
    if (!Array.isArray(r.features)) continue;
    plans.push({
      id: r.id,
      name: r.name,
      usdAmount: r.usdAmount,
      amount: r.amount,
      features: r.features.filter((f): f is string => typeof f === "string"),
    });
  }
  return plans.length > 0 ? plans : null;
}
