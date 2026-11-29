import fs from "node:fs";
import path from "node:path";

type Step = { amountMinor: number; decision: string; reason: string | null; ms: number };
type Run = {
  label: string;
  method: string;
  hardware: string;
  recordedAt: string;
  steps: Step[];
  verifyBefore: { ok: boolean; checked?: number };
  verifyAfterTamper: { ok: boolean; reason?: string };
};

function load(): Run | null {
  try {
    const file = path.join(process.cwd(), "public", "demo", "recorded-run.json");
    return JSON.parse(fs.readFileSync(file, "utf8")) as Run;
  } catch {
    return null;
  }
}

export function RecordedRun() {
  const run = load();
  if (!run) return null;
  return (
    <section className="mx-auto w-full max-w-[1280px] px-5 py-16 sm:px-6 xl:px-8" aria-label="Recorded local run">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F5B638]">
        {run.label}
      </p>
      <h2 className="mt-3 text-2xl font-semibold text-white sm:text-3xl">
        One agent, three actions, one tampered record.
      </h2>
      <div className="mt-8 overflow-x-auto rounded-xl border border-white/[0.08] bg-[#090D14]/70">
        <table className="w-full min-w-[520px] text-left font-mono text-xs text-neutral-300">
          <thead className="text-neutral-500">
            <tr>
              <th className="p-3 font-medium">Action</th>
              <th className="p-3 font-medium">Amount (minor units)</th>
              <th className="p-3 font-medium">Decision</th>
              <th className="p-3 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {run.steps.map((s, i) => (
              <tr key={i} className="border-t border-white/[0.06]">
                <td className="p-3">refund.create</td>
                <td className="p-3">{s.amountMinor.toLocaleString("en-US")}</td>
                <td className={`p-3 font-semibold ${s.decision === "ALLOW" ? "text-[#F5B638]" : "text-red-400"}`}>
                  {s.decision}
                </td>
                <td className="p-3">{s.reason}</td>
              </tr>
            ))}
            <tr className="border-t border-white/[0.06]">
              <td className="p-3" colSpan={2}>Ledger verify</td>
              <td className="p-3 font-semibold text-[#F5B638]">{run.verifyBefore.ok ? "ok" : "failed"}</td>
              <td className="p-3">{run.verifyBefore.checked} rows checked</td>
            </tr>
            <tr className="border-t border-white/[0.06]">
              <td className="p-3" colSpan={2}>After editing one stored row</td>
              <td className="p-3 font-semibold text-red-400">{run.verifyAfterTamper.ok ? "ok" : "failed"}</td>
              <td className="p-3">{run.verifyAfterTamper.reason}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-4 max-w-3xl text-xs leading-5 text-neutral-500">
        {run.method} Hardware: {run.hardware}. Recorded {run.recordedAt.slice(0, 10)}. This is a recording of
        a single local run, not a benchmark and not a customer deployment.
      </p>
    </section>
  );
}
