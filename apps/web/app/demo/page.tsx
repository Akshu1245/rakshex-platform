"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  GitPullRequest,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Footer } from "@/components/layout/Footer";

type ModelSpec = {
  id: string;
  provider: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
};

const MODELS: readonly ModelSpec[] = [
  { id: "gpt-4o-mini", provider: "OpenAI", inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  { id: "gpt-4o", provider: "OpenAI", inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
  { id: "gpt-4.1", provider: "OpenAI", inputPerMillionUsd: 2.0, outputPerMillionUsd: 8.0 },
  {
    id: "claude-3-7-sonnet-20250219",
    provider: "Anthropic",
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  { id: "o3-mini", provider: "OpenAI", inputPerMillionUsd: 1.1, outputPerMillionUsd: 4.4 },
];

type RequestPreset = {
  id: string;
  label: string;
  inputTokens: number;
  maxOutputTokens: number;
  actualOutputTokens: number;
};

const PRESETS: readonly RequestPreset[] = [
  {
    id: "small",
    label: "Small · 1k in / 500 max out",
    inputTokens: 1_000,
    maxOutputTokens: 500,
    actualOutputTokens: 280,
  },
  {
    id: "medium",
    label: "Medium · 12k in / 4k max out",
    inputTokens: 12_000,
    maxOutputTokens: 4_000,
    actualOutputTokens: 1_900,
  },
  {
    id: "large",
    label: "Large · 60k in / 16k max out",
    inputTokens: 60_000,
    maxOutputTokens: 16_000,
    actualOutputTokens: 7_200,
  },
];

type AgentId = "support-triage" | "code-reviewer";

type SimCall = {
  id: number;
  agentId: AgentId;
  modelId: string;
  reservedUsd: number;
  settledUsd: number;
  status: 200 | 403;
  errorCode?: string;
  reason: string;
};

type ThresholdAlert = {
  id: string;
  threshold: 50 | 80 | 100;
  scope: "workspace" | AgentId;
  spentUsd: number;
  capUsd: number;
};

function usd(value: number) {
  return `$${value.toFixed(4)}`;
}

function calcCost(model: ModelSpec, inputTokens: number, outputTokens: number) {
  return (
    (inputTokens / 1_000_000) * model.inputPerMillionUsd +
    (outputTokens / 1_000_000) * model.outputPerMillionUsd
  );
}

const STRIPE_DIFF = `--- a/src/billing/checkout.ts
+++ b/src/billing/checkout.ts
@@ -12,7 +12,7 @@ export async function createCardCheckout(stripe: Stripe, priceId: string) {
   return stripe.checkout.sessions.create({
     mode: "payment",
     line_items: [{ price: priceId, quantity: 1 }],
-    payment_method_types: ["card"],
+    allowed_payment_method_types: ["card"],
     success_url: "https://app.example.com/billing/success",
     cancel_url: "https://app.example.com/billing/cancel",
   });`;

export default function DemoPage() {
  const [activeTab, setActiveTab] = useState<"budget-lock" | "self-repair">("budget-lock");

  const [workspaceCap, setWorkspaceCap] = useState(0.5);
  const [agentCaps, setAgentCaps] = useState<Record<AgentId, number>>({
    "support-triage": 0.2,
    "code-reviewer": 0.35,
  });
  const [selectedAgent, setSelectedAgent] = useState<AgentId>("support-triage");
  const [selectedModelId, setSelectedModelId] = useState<string>("gpt-4o");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("medium");
  const [keyRevoked, setKeyRevoked] = useState(false);

  const [workspaceSpent, setWorkspaceSpent] = useState(0);
  const [agentSpent, setAgentSpent] = useState<Record<AgentId, number>>({
    "support-triage": 0,
    "code-reviewer": 0,
  });
  const [calls, setCalls] = useState<SimCall[]>([]);
  const [alerts, setAlerts] = useState<ThresholdAlert[]>([]);
  const [lastCall, setLastCall] = useState<SimCall | null>(null);

  const model = useMemo(
    () => MODELS.find((m) => m.id === selectedModelId) ?? MODELS[1],
    [selectedModelId],
  );
  const preset = useMemo(
    () => PRESETS.find((p) => p.id === selectedPresetId) ?? PRESETS[1],
    [selectedPresetId],
  );

  const worstCaseCost = calcCost(model, preset.inputTokens, preset.maxOutputTokens);
  const actualCost = calcCost(model, preset.inputTokens, preset.actualOutputTokens);

  const fireSimulatedCall = () => {
    const nextId = calls.length + 1;
    const currentAgentSpent = agentSpent[selectedAgent];
    const currentAgentCap = agentCaps[selectedAgent];

    if (keyRevoked) {
      const refused: SimCall = {
        id: nextId,
        agentId: selectedAgent,
        modelId: model.id,
        reservedUsd: worstCaseCost,
        settledUsd: 0,
        status: 403,
        errorCode: "rakshex_key_revoked",
        reason: "Gateway key was revoked. Call blocked before forwarding.",
      };
      setLastCall(refused);
      setCalls((prev) => [refused, ...prev].slice(0, 12));
      return;
    }

    const wouldExceedWorkspace = workspaceSpent + worstCaseCost > workspaceCap;
    const wouldExceedAgent = currentAgentSpent + worstCaseCost > currentAgentCap;

    if (wouldExceedWorkspace || wouldExceedAgent) {
      const blockedScopes: string[] = [];
      if (wouldExceedWorkspace) blockedScopes.push("workspace cap");
      if (wouldExceedAgent) blockedScopes.push(`agent cap (${selectedAgent})`);

      const refused: SimCall = {
        id: nextId,
        agentId: selectedAgent,
        modelId: model.id,
        reservedUsd: worstCaseCost,
        settledUsd: 0,
        status: 403,
        errorCode: "rakshex_budget_blocked",
        reason: `Worst-case reservation (${usd(worstCaseCost)}) would exceed ${blockedScopes.join(" and ")}.`,
      };
      setLastCall(refused);
      setCalls((prev) => [refused, ...prev].slice(0, 12));
      return;
    }

    const nextWorkspaceSpent = workspaceSpent + actualCost;
    const nextAgentSpent = currentAgentSpent + actualCost;

    const newAlerts: ThresholdAlert[] = [];
    const checkThresholds = (
      scope: "workspace" | AgentId,
      prevVal: number,
      nextVal: number,
      capVal: number,
    ) => {
      if (capVal <= 0) return;
      for (const threshold of [50, 80, 100] as const) {
        const prevPct = (prevVal / capVal) * 100;
        const nextPct = (nextVal / capVal) * 100;
        if (prevPct < threshold && nextPct >= threshold) {
          newAlerts.push({
            id: `${scope}-${threshold}-${nextId}`,
            threshold,
            scope,
            spentUsd: nextVal,
            capUsd: capVal,
          });
        }
      }
    };

    checkThresholds("workspace", workspaceSpent, nextWorkspaceSpent, workspaceCap);
    checkThresholds(selectedAgent, currentAgentSpent, nextAgentSpent, currentAgentCap);

    setWorkspaceSpent(nextWorkspaceSpent);
    setAgentSpent((prev) => ({ ...prev, [selectedAgent]: nextAgentSpent }));
    if (newAlerts.length > 0) {
      setAlerts((prev) => [...newAlerts, ...prev]);
    }

    const okCall: SimCall = {
      id: nextId,
      agentId: selectedAgent,
      modelId: model.id,
      reservedUsd: worstCaseCost,
      settledUsd: actualCost,
      status: 200,
      reason: `Reserved ${usd(worstCaseCost)} pre-call, settled ${usd(actualCost)} post-call.`,
    };
    setLastCall(okCall);
    setCalls((prev) => [okCall, ...prev].slice(0, 12));
  };

  const resetSimulation = () => {
    setWorkspaceSpent(0);
    setAgentSpent({ "support-triage": 0, "code-reviewer": 0 });
    setCalls([]);
    setAlerts([]);
    setLastCall(null);
    setKeyRevoked(false);
  };

  const wsPct = workspaceCap > 0 ? Math.min(100, (workspaceSpent / workspaceCap) * 100) : 100;
  const agCap = agentCaps[selectedAgent];
  const agSpent = agentSpent[selectedAgent];
  const agPct = agCap > 0 ? Math.min(100, (agSpent / agCap) * 100) : 100;

  return (
    <div className="min-h-screen overflow-x-clip bg-transparent pt-[94px] text-white">
      <main className="mx-auto w-full max-w-[1280px] px-5 pb-20 pt-10 sm:px-6 xl:px-8">
        <header className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F5B638]/30 bg-[#F5B638]/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#FFD27A]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Simulation: runs in your browser, no real calls
          </div>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-0.03em] text-white sm:text-5xl">
            Watch Budget Lock reserve, settle, alert, and block.
          </h1>
          <p className="mt-4 text-base leading-7 text-neutral-400">
            Set a workspace monthly cap and per-agent caps, pick a model from the catalog, and fire
            simulated requests. When a worst-case reservation would exceed any cap, the gateway
            returns HTTP 403 <code className="text-[#FFD27A]">rakshex_budget_blocked</code> before
            the provider is called.
          </p>
        </header>

        {/* Tabs */}
        <div className="mt-8 flex flex-wrap gap-2 border-b border-white/[0.08] pb-4" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "budget-lock"}
            onClick={() => setActiveTab("budget-lock")}
            className={`rx-btn rx-btn-sm ${
              activeTab === "budget-lock" ? "rx-btn-primary" : "rx-btn-secondary"
            }`}
          >
            Budget Lock simulation
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "self-repair"}
            onClick={() => setActiveTab("self-repair")}
            className={`rx-btn rx-btn-sm ${
              activeTab === "self-repair" ? "rx-btn-primary" : "rx-btn-secondary"
            }`}
          >
            Self-Repair example (Stripe Endive)
          </button>
        </div>

        {activeTab === "budget-lock" ? (
          <section className="mt-8 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            {/* Controls */}
            <div className="rx-card p-6">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                  1 · Caps &amp; request config
                </p>
                <button
                  type="button"
                  onClick={resetSimulation}
                  className="rx-btn rx-btn-ghost rx-btn-sm"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset
                </button>
              </div>

              <div className="mt-5 space-y-5">
                <div>
                  <label htmlFor="workspace-cap" className="block text-sm font-medium text-neutral-200">
                    Workspace monthly cap (USD)
                  </label>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      id="workspace-cap"
                      type="number"
                      min={0.05}
                      max={500}
                      step={0.05}
                      value={workspaceCap}
                      onChange={(e) => setWorkspaceCap(Math.max(0.05, Number(e.target.value) || 0.05))}
                      className="w-36 rounded-md border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white focus:border-[#F5B638] focus:outline-none"
                    />
                    {[0.25, 0.5, 2.0].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setWorkspaceCap(v)}
                        className="rounded border border-white/10 px-2.5 py-1.5 font-mono text-xs text-neutral-300 hover:border-[#F5B638]/50"
                      >
                        ${v.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-sm font-medium text-neutral-200">
                    Active agent &amp; per-agent cap
                  </span>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {(["support-triage", "code-reviewer"] as const).map((agent) => {
                      const active = selectedAgent === agent;
                      return (
                        <div
                          key={agent}
                          className={`rounded-xl border p-3 ${
                            active
                              ? "border-[#F5B638]/50 bg-[#F5B638]/[0.08]"
                              : "border-white/[0.08] bg-black/25"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedAgent(agent)}
                            className="w-full text-left font-mono text-xs font-semibold text-white"
                          >
                            {agent}
                          </button>
                          <label className="mt-2 flex items-center gap-1.5 text-xs text-neutral-400">
                            <span>Cap $</span>
                            <input
                              type="number"
                              min={0.05}
                              max={250}
                              step={0.05}
                              aria-label={`${agent} cap`}
                              value={agentCaps[agent]}
                              onChange={(e) =>
                                setAgentCaps((prev) => ({
                                  ...prev,
                                  [agent]: Math.max(0.05, Number(e.target.value) || 0.05),
                                }))
                              }
                              className="w-24 rounded border border-white/15 bg-black/40 px-2 py-1 font-mono text-xs text-white"
                            />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="sim-model" className="block text-sm font-medium text-neutral-200">
                    Model (sample from a ~3,400-entry price catalog)
                  </label>
                  <select
                    id="sim-model"
                    value={selectedModelId}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    className="mt-2 w-full rounded-md border border-white/15 bg-[#070A0F] px-3 py-2.5 font-mono text-xs text-white focus:border-[#F5B638] focus:outline-none"
                  >
                    {MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} ({m.provider}): ${m.inputPerMillionUsd}/1M in · ${m.outputPerMillionUsd}/1M out
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sim-size" className="block text-sm font-medium text-neutral-200">
                    Simulated request size
                  </label>
                  <select
                    id="sim-size"
                    value={selectedPresetId}
                    onChange={(e) => setSelectedPresetId(e.target.value)}
                    className="mt-2 w-full rounded-md border border-white/15 bg-[#070A0F] px-3 py-2.5 font-mono text-xs text-white focus:border-[#F5B638] focus:outline-none"
                  >
                    {PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 font-mono text-xs text-neutral-400">
                    Worst-case reserve: <span className="text-white">{usd(worstCaseCost)}</span> ·
                    Estimated actual settlement:{" "}
                    <span className="text-[#FFD27A]">{usd(actualCost)}</span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={fireSimulatedCall}
                    className="rx-btn rx-btn-primary flex-1"
                  >
                    Send simulated call <ArrowRight className="rx-btn-arrow" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeyRevoked((v) => !v)}
                    className={`rx-btn ${keyRevoked ? "rx-btn-secondary" : "rx-btn-danger"}`}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    {keyRevoked ? "Restore gateway key" : "Kill gateway key"}
                  </button>
                </div>
              </div>
            </div>

            {/* Live state */}
            <div className="space-y-6">
              {/* Running totals */}
              <div className="rx-card p-6">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                  2 · Running totals &amp; thresholds
                </p>

                <div className="mt-4 space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-neutral-200">Workspace monthly spend</span>
                      <span className="font-mono text-white">
                        {usd(workspaceSpent)} / {usd(workspaceCap)} ({wsPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full transition-all ${
                          wsPct >= 100 ? "bg-red-500" : wsPct >= 80 ? "bg-amber-400" : "bg-[#F5B638]"
                        }`}
                        style={{ width: `${wsPct}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-neutral-200">
                        Agent cap (<code className="text-[#FFD27A]">{selectedAgent}</code>)
                      </span>
                      <span className="font-mono text-white">
                        {usd(agSpent)} / {usd(agCap)} ({agPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full transition-all ${
                          agPct >= 100 ? "bg-red-500" : agPct >= 80 ? "bg-amber-400" : "bg-[#F5B638]"
                        }`}
                        style={{ width: `${agPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Last call result */}
                <div className="mt-6 rounded-xl border border-white/[0.08] bg-black/35 p-4" aria-live="polite">
                  {!lastCall ? (
                    <p className="text-xs text-neutral-400">
                      Click <strong>Send simulated call</strong> to watch pre-call reservation,
                      post-call settlement, threshold webhooks, and HTTP 403{" "}
                      <code>rakshex_budget_blocked</code> refusals.
                    </p>
                  ) : lastCall.status === 200 ? (
                    <div>
                      <div className="flex items-center gap-2 text-[#FFD27A]">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span className="font-mono text-xs font-semibold">
                          200 OK · Call #{lastCall.id} settled
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-neutral-300">{lastCall.reason}</p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2 text-red-400">
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        <span className="font-mono text-xs font-semibold">
                          HTTP 403 · {lastCall.errorCode}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-neutral-300">{lastCall.reason}</p>
                      <pre className="mt-3 overflow-x-auto rounded border border-red-500/20 bg-black/50 p-3 font-mono text-[11px] text-red-200">
                        {JSON.stringify(
                          {
                            error: {
                              code: lastCall.errorCode,
                              status: 403,
                              agentId: lastCall.agentId,
                              reservedUsd: Number(lastCall.reservedUsd.toFixed(4)),
                            },
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </div>
                  )}
                </div>
              </div>

              {/* Threshold alerts + call log */}
              <div className="grid gap-6 md:grid-cols-2">
                <div className="rx-card p-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-neutral-200">
                    <Bell className="h-4 w-4 text-[#F5B638]" aria-hidden="true" />
                    <code>budget.threshold</code> alerts
                  </div>
                  <div className="mt-3 space-y-2">
                    {alerts.length === 0 ? (
                      <p className="text-xs text-neutral-500">
                        Alerts fire at 50%, 80%, and 100% of any cap.
                      </p>
                    ) : (
                      alerts.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 font-mono text-[11px] text-amber-200"
                        >
                          {a.threshold}% {a.scope} ({usd(a.spentUsd)} / {usd(a.capUsd)})
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rx-card p-5">
                  <p className="text-xs font-semibold text-neutral-200">Recent simulated calls</p>
                  <div className="mt-3 space-y-2">
                    {calls.length === 0 ? (
                      <p className="text-xs text-neutral-500">No simulated calls sent yet.</p>
                    ) : (
                      calls.slice(0, 5).map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2 font-mono text-[11px]"
                        >
                          <span className="truncate text-neutral-300">
                            #{c.id} {c.agentId} · {c.modelId}
                          </span>
                          <span className={c.status === 200 ? "text-[#FFD27A]" : "text-red-400"}>
                            {c.status === 200 ? usd(c.settledUsd) : "403 blocked"}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="mt-8 rx-card p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-amber-300">
                <GitPullRequest className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em]">
                  Static prototype example · Stripe API 2026-09-30.endive
                </span>
              </div>
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 font-mono text-xs text-amber-200">
                Draft PR · Never auto-merges
              </span>
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#070A0F]">
                <div className="border-b border-white/[0.08] px-4 py-2.5 font-mono text-xs text-neutral-400">
                  Proposed diff · src/billing/checkout.ts
                </div>
                <pre className="overflow-x-auto p-4 font-mono text-xs leading-6 text-neutral-200">
                  <code>{STRIPE_DIFF}</code>
                </pre>
              </div>

              <div className="space-y-4 rounded-xl border border-white/[0.08] bg-black/30 p-5">
                <h2 className="text-lg font-semibold text-white">Draft PR summary</h2>
                <ul className="space-y-2 text-sm leading-6 text-neutral-300">
                  <li>• Matched rule: Stripe API version 2026-09-30.endive</li>
                  <li>
                    • Change: <code>payment_method_types: [&quot;card&quot;]</code> →{" "}
                    <code>allowed_payment_method_types: [&quot;card&quot;]</code>
                  </li>
                  <li>
                    • Verification: <code>tsc --noEmit</code> passed (TypeScript compilation check
                    only)
                  </li>
                </ul>
                <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3 text-xs leading-5 text-neutral-400">
                  <AlertTriangle className="mb-1 inline h-3.5 w-3.5 text-amber-300" aria-hidden="true" />{" "}
                  Prototype boundary: <code>tsc --noEmit</code> verifies compilation only. It is not a
                  sandbox and not your test suite. A human must review and merge.
                </div>
              </div>
            </div>
          </section>
        )}

        <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#F5B638]/20 bg-[#16140E] p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-semibold text-white">Want to test Budget Lock on a real key?</h2>
            <p className="mt-1 text-sm text-neutral-400">
              Only calls routed through the RaksHex gateway are capped. Direct provider calls are not.
            </p>
          </div>
          <Link
            href="/waitlist"
            className="rx-btn rx-btn-primary shrink-0"
          >
            Request access <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
