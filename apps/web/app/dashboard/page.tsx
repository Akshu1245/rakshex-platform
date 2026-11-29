"use client";

import Link from "next/link";
import { useWorkspace } from "@/hooks/useWorkspace";
import { trpc } from "@/lib/trpc";

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#090D14]/70 p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-neutral-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
      {note ? <p className="mt-1 text-xs text-neutral-500">{note}</p> : null}
    </div>
  );
}

export default function DashboardPage() {
  const { workspaceId, workspace, isLoading } = useWorkspace();
  const enabled = workspaceId > 0;
  const identities = trpc.agentFirewall.identities.list.useQuery({ workspaceId }, { enabled, retry: false });
  const approvals = trpc.agentFirewall.approvals.list.useQuery(
    { workspaceId, status: "pending" },
    { enabled, retry: false },
  );
  const ledger = trpc.agentFirewall.ledger.list.useQuery({ workspaceId, limit: 10 }, { enabled, retry: false });
  const verify = trpc.agentFirewall.ledger.verify.useQuery({ workspaceId }, { enabled, retry: false });

  if (isLoading) return <p className="p-8 text-sm text-neutral-400">Loading…</p>;
  if (!enabled) {
    return (
      <p className="p-8 text-sm text-neutral-400">
        No workspace yet. <Link href="/onboarding" className="text-[#F5B638]">Set one up</Link>.
      </p>
    );
  }

  const rows = ledger.data ?? [];
  const verifyText = verify.isLoading
    ? "Checking…"
    : verify.error
      ? "Unavailable"
      : verify.data?.ok
        ? "Intact"
        : "Broken";

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6 sm:p-8">
      <header>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F5B638]">
          {workspace?.name ?? "Workspace"}
        </p>
        <h1 className="mt-2 text-3xl font-semibold text-white">Agent firewall</h1>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Registered agents" value={String(identities.data?.length ?? 0)} />
        <Stat label="Pending approvals" value={String(approvals.data?.length ?? 0)} />
        <Stat
          label="Ledger chain"
          value={verifyText}
          note={verify.data?.ok === false ? `First break: ${verify.data.reason}` : undefined}
        />
      </div>

      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-white">Latest decisions</h2>
          <Link href="/agent-firewall" className="text-sm text-[#F5B638] no-underline">
            Open the firewall
          </Link>
        </div>
        {rows.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-500">No actions recorded yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-white/[0.07] rounded-xl border border-white/[0.08]">
            {rows.map((r) => (
              <li key={r.id} className="grid grid-cols-[1fr_auto] gap-2 p-3 font-mono text-xs text-neutral-300">
                <span>
                  {r.semanticAction} · {r.resource ?? "n/a"}
                </span>
                <span className={r.effectiveDecision === "ALLOW" ? "text-[#F5B638]" : "text-red-400"}>
                  {r.effectiveDecision}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
