"use client";

/**
 * Budget Lock console. Talks directly to the live gateway's owner API
 * (/v1/rakshex/workspace/*) with the workspace owner token (rkxo_...).
 *
 * The token is kept in sessionStorage only (cleared when the tab closes) and
 * is never sent anywhere except the gateway. There is no RaksHex app backend
 * behind this page.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, LogOut, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Footer } from "@/components/layout/Footer";

const GATEWAY = (
  process.env.NEXT_PUBLIC_GATEWAY_URL ||
  "https://rakshex-gateway.rakshex.workers.dev"
).replace(/\/$/, "");
const STORAGE_KEY = "rakshex_owner_token";
const TOKEN_RE = /^rkxo_[0-9A-Za-z]{12}_[0-9A-Za-z]{32}$/;

type Cap = {
  id: string;
  scope: "workspace" | "agent" | "key";
  scopeId: string | null;
  limitUsd: number;
  warnPct: number;
  period: string;
  spentUsd: number;
};
type Key = {
  id: string;
  name: string;
  agent_id: string | null;
  created_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
};
type Provider = {
  provider: string;
  base_url: string | null;
  created_at: string;
  rotated_at: string | null;
};
type Workspace = {
  workspace: { id: string; name: string; webhook_url: string | null };
  keys: Key[];
  providers: Provider[];
};
type UsageMetrics = {
  requests: number;
  actualUsd: number;
  decisions: { allowed: number; blocked: number; errored: number };
};
type Usage = {
  totals?: UsageMetrics;
  byModel?: (UsageMetrics & { model: string })[];
  byAgent?: (UsageMetrics & { agentId: string | null })[];
};

function randomSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
type Leak = {
  id: number;
  keyId: string;
  source: string;
  url: string | null;
  reportedAt: string;
};

class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function api<T>(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${GATEWAY}/v1/rakshex/workspace${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok)
    throw new ApiError(
      res.status,
      typeof json?.error === "string" ? json.error : `http_${res.status}`,
    );
  return json as T;
}

const usd = (n: number) =>
  n < 0.01 && n > 0 ? `$${n.toFixed(6)}` : `$${n.toFixed(2)}`;
const card = "rounded-2xl border border-white/[0.09] bg-[#090D14]/75 p-6";
const input =
  "min-h-11 w-full rounded-lg border border-white/10 bg-black/25 px-3 text-sm text-white placeholder:text-neutral-600 focus:border-[#F5B638]/60 focus:outline-none";
const label = "block text-xs font-semibold text-neutral-400";

export default function ConsolePage() {
  const [token, setToken] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [ws, setWs] = useState<Workspace | null>(null);
  const [caps, setCaps] = useState<Cap[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [leaks, setLeaks] = useState<Leak[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const t = sessionStorage.getItem(STORAGE_KEY);
      if (t && TOKEN_RE.test(t)) setToken(t);
    } catch {
      /* storage blocked: sign in each time */
    }
  }, []);

  const signOut = useCallback(() => {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    setToken(null);
    setWs(null);
    setCaps([]);
    setUsage(null);
    setLeaks([]);
    setNewKey(null);
  }, []);

  const load = useCallback(
    async (t: string) => {
      setBusy(true);
      setError(null);
      try {
        const [w, c, u, l] = await Promise.all([
          api<Workspace>(t, "GET", ""),
          api<{ caps: Cap[] }>(t, "GET", "/caps"),
          api<Usage>(t, "GET", "/usage"),
          api<{ leaks: Leak[] }>(t, "GET", "/leaks"),
        ]);
        setWs(w);
        setCaps(c.caps);
        setUsage(u);
        setLeaks(l.leaks);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          signOut();
          setError(
            "That owner token was not accepted. Check it, or ask RaksHex for a new one.",
          );
        } else {
          setError(
            "Could not reach the RaksHex gateway. Try again in a moment.",
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [signOut],
  );

  useEffect(() => {
    if (token) void load(token);
  }, [token, load]);

  const signIn = (e: React.FormEvent) => {
    e.preventDefault();
    const t = draft.trim();
    if (!TOKEN_RE.test(t)) {
      setError(
        "An owner token looks like rkxo_ followed by 12 and 32 letters or digits.",
      );
      return;
    }
    try {
      sessionStorage.setItem(STORAGE_KEY, t);
    } catch {
      /* keep in memory only */
    }
    setDraft("");
    setToken(t);
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
      await load(token);
    } catch (e) {
      setError(
        e instanceof ApiError
          ? `The gateway refused that: ${e.code}`
          : "Request failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  // --- forms ---
  const [capScope, setCapScope] = useState<"workspace" | "agent" | "key">(
    "workspace",
  );
  const [capScopeId, setCapScopeId] = useState("");
  const [capUsd, setCapUsd] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyAgent, setKeyAgent] = useState("");
  const [provider, setProvider] = useState<
    "openai" | "anthropic" | "openai_compatible"
  >("openai");
  const [providerKey, setProviderKey] = useState("");
  const [providerUrl, setProviderUrl] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookSecretShown, setHookSecretShown] = useState<string | null>(null);

  const saveHook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^https:\/\//i.test(hookUrl.trim())) {
      setError("The webhook URL must start with https://");
      return;
    }
    // A fresh secret each time: the old one is never shown again.
    const secret = randomSecret();
    void run(async () => {
      await api(token!, "PUT", "/webhook", { url: hookUrl.trim(), secret });
      setHookSecretShown(secret);
      setHookUrl("");
    }, "Webhook saved. Copy the signing secret below.");
  };

  const testHook = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api<{ delivered: boolean }>(
        token,
        "POST",
        "/webhook/test",
      );
      if (r.delivered)
        setNotice("Test event delivered: your endpoint answered 2xx.");
      else
        setError(
          "The test event was sent but your endpoint did not answer 2xx. Check the URL is public https and returns 200.",
        );
    } catch (e) {
      setError(
        e instanceof ApiError
          ? `The gateway refused that: ${e.code}`
          : "Request failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const setCap = (e: React.FormEvent) => {
    e.preventDefault();
    const limitUsd = Number(capUsd);
    if (!Number.isFinite(limitUsd) || limitUsd <= 0) {
      setError("Enter a monthly cap in US dollars, above 0.");
      return;
    }
    if (capScope !== "workspace" && !capScopeId.trim()) {
      setError(
        capScope === "agent" ? "Enter the agent id." : "Enter the key id.",
      );
      return;
    }
    void run(
      () =>
        api(token!, "PUT", "/caps", {
          scope: capScope,
          scopeId: capScope === "workspace" ? null : capScopeId.trim(),
          limitUsd,
        }),
      "Cap saved. It applies from the next call.",
    ).then(() => setCapUsd(""));
  };

  const createKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) {
      setError("Give the key a name.");
      return;
    }
    void run(async () => {
      const r = await api<{ rawKey: string }>(token!, "POST", "/keys", {
        name: keyName.trim(),
        ...(keyAgent.trim() ? { agentId: keyAgent.trim() } : {}),
      });
      setNewKey(r.rawKey);
      setKeyName("");
      setKeyAgent("");
    }, "Key created. Copy it now: it is shown once.");
  };

  const saveProvider = (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerKey.trim()) {
      setError("Paste your provider API key.");
      return;
    }
    void run(
      () =>
        api(token!, "PUT", `/providers/${provider}`, {
          apiKey: providerKey.trim(),
          ...(provider === "openai_compatible"
            ? { baseUrl: providerUrl.trim() }
            : {}),
        }),
      "Provider key stored, encrypted. It is never shown again.",
    ).then(() => setProviderKey(""));
  };

  return (
    <>
      <main className="min-h-screen bg-transparent px-6 pb-20 pt-32 text-slate-100">
        <div className="mx-auto max-w-5xl">
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                Budget Lock console
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-[-0.02em] text-white">
                {ws ? ws.workspace.name : "Manage your caps"}
              </h1>
              <p className="mt-2 text-sm text-neutral-400">
                Caps apply only to calls routed through the RaksHex gateway.
              </p>
            </div>
            {token && (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rx-btn rx-btn-secondary"
                  onClick={() => token && load(token)}
                  disabled={busy}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
                </button>
                <button
                  type="button"
                  className="rx-btn rx-btn-secondary"
                  onClick={signOut}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
                </button>
              </div>
            )}
          </header>

          {error && (
            <div
              role="alert"
              className="mt-6 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-200"
            >
              {error}
            </div>
          )}
          {notice && !error && (
            <div
              role="status"
              className="mt-6 rounded-lg border border-[#F5B638]/25 bg-[#F5B638]/[0.06] px-4 py-3 text-sm text-[#FFD27A]"
            >
              {notice}
            </div>
          )}

          {!token ? (
            <section className={`${card} mt-8 max-w-xl`}>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                <KeyRound
                  className="h-5 w-5 text-[#F5B638]"
                  aria-hidden="true"
                />{" "}
                Sign in with your owner token
              </h2>
              <p className="mt-2 text-sm leading-6 text-neutral-400">
                Your owner token (<code>rkxo_…</code>) came with your
                private-beta setup. It stays in this browser tab only. Do not
                use a gateway key (<code>rkx_…</code>) here.
              </p>
              <form onSubmit={signIn} className="mt-5 space-y-4">
                <label htmlFor="owner-token" className={label}>
                  Owner token
                </label>
                <input
                  id="owner-token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className={input}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="rkxo_..."
                />
                <button
                  type="submit"
                  className="rx-btn rx-btn-primary rx-btn-block"
                >
                  Open console
                </button>
              </form>
              <p className="mt-5 text-xs text-neutral-500">
                No token yet?{" "}
                <Link href="/waitlist" className="text-[#F5B638]">
                  Request access
                </Link>
                .
              </p>
            </section>
          ) : (
            <div className="mt-8 grid gap-6">
              {/* Caps */}
              <section className={card}>
                <h2 className="text-lg font-semibold text-white">
                  Hard caps this month
                </h2>
                {caps.length === 0 ? (
                  <p className="mt-3 text-sm text-neutral-400">
                    No caps yet. Add one below.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-4">
                    {caps.map((c) => {
                      const pct =
                        c.limitUsd > 0
                          ? Math.min(100, (c.spentUsd / c.limitUsd) * 100)
                          : 100;
                      return (
                        <li key={c.id}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="text-white">
                              {c.scope === "workspace"
                                ? "Workspace"
                                : `${c.scope === "agent" ? "Agent" : "Key"} ${c.scopeId}`}
                            </span>
                            <span className="text-neutral-300">
                              {usd(c.spentUsd)} / {usd(c.limitUsd)} (
                              {pct.toFixed(1)}%)
                              <button
                                type="button"
                                className="ml-3 inline-flex items-center text-neutral-500 hover:text-amber-300"
                                aria-label={`Delete cap ${c.id}`}
                                onClick={() =>
                                  run(
                                    () =>
                                      api(
                                        token,
                                        "DELETE",
                                        `/caps/${encodeURIComponent(c.id)}`,
                                      ),
                                    "Cap deleted.",
                                  )
                                }
                              >
                                <Trash2
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              </button>
                            </span>
                          </div>
                          <div className="mt-2 h-2 rounded-full bg-white/[0.06]">
                            <div
                              className={`h-2 rounded-full ${pct >= 100 ? "bg-amber-400" : pct >= 80 ? "bg-amber-300/80" : "bg-[#F5B638]"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <form
                  onSubmit={setCap}
                  className="mt-6 grid gap-3 sm:grid-cols-4 sm:items-end"
                >
                  <div>
                    <label htmlFor="cap-scope" className={label}>
                      Applies to
                    </label>
                    <select
                      id="cap-scope"
                      className={input}
                      value={capScope}
                      onChange={(e) =>
                        setCapScope(e.target.value as typeof capScope)
                      }
                    >
                      <option value="workspace">Whole workspace</option>
                      <option value="agent">One agent</option>
                      <option value="key">One gateway key</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cap-id" className={label}>
                      {capScope === "key" ? "Key id" : "Agent id"}
                    </label>
                    <input
                      id="cap-id"
                      className={input}
                      disabled={capScope === "workspace"}
                      value={capScopeId}
                      onChange={(e) => setCapScopeId(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="cap-usd" className={label}>
                      Monthly cap (USD)
                    </label>
                    <input
                      id="cap-usd"
                      className={input}
                      inputMode="decimal"
                      value={capUsd}
                      onChange={(e) => setCapUsd(e.target.value)}
                      placeholder="50"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rx-btn rx-btn-primary"
                    disabled={busy}
                  >
                    Save cap
                  </button>
                </form>
              </section>

              {/* Usage */}
              <section className={card}>
                <h2 className="text-lg font-semibold text-white">This month</h2>
                {usage?.totals ? (
                  <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="text-neutral-500">Calls</dt>
                      <dd className="text-xl text-white">
                        {usage.totals.requests}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-neutral-500">Spent</dt>
                      <dd className="text-xl text-white">
                        {usd(usage.totals.actualUsd)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-neutral-500">Allowed</dt>
                      <dd className="text-xl text-white">
                        {usage.totals.decisions.allowed}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-neutral-500">Blocked by a cap</dt>
                      <dd className="text-xl text-white">
                        {usage.totals.decisions.blocked}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-neutral-400">No calls yet.</p>
                )}
                {[
                  {
                    title: "By model",
                    rows: (usage?.byModel ?? []).map((r) => ({
                      name: r.model,
                      ...r,
                    })),
                  },
                  {
                    title: "By agent",
                    rows: (usage?.byAgent ?? []).map((r) => ({
                      name: r.agentId ?? "(no agent)",
                      ...r,
                    })),
                  },
                ].map(
                  (t) =>
                    t.rows.length > 0 && (
                      <div key={t.title} className="mt-6">
                        <h3 className="text-sm font-semibold text-neutral-300">
                          {t.title}
                        </h3>
                        <table className="mt-2 w-full text-left text-sm">
                          <thead className="text-xs text-neutral-500">
                            <tr>
                              <th className="py-1 font-medium">Name</th>
                              <th className="py-1 font-medium">Calls</th>
                              <th className="py-1 font-medium">Blocked</th>
                              <th className="py-1 text-right font-medium">
                                Spent
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06] text-neutral-300">
                            {[...t.rows]
                              .sort((a, b) => b.actualUsd - a.actualUsd)
                              .slice(0, 20)
                              .map((r) => (
                                <tr key={r.name}>
                                  <td className="py-2">
                                    <code className="text-white">{r.name}</code>
                                  </td>
                                  <td className="py-2">{r.requests}</td>
                                  <td className="py-2">
                                    {r.decisions.blocked}
                                  </td>
                                  <td className="py-2 text-right">
                                    {usd(r.actualUsd)}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    ),
                )}
              </section>

              {/* Alerts */}
              <section className={card}>
                <h2 className="text-lg font-semibold text-white">
                  Spend alerts
                </h2>
                <p className="mt-1 text-sm text-neutral-400">
                  RaksHex posts a signed <code>budget.threshold</code> event to
                  your https URL when a cap reaches 50%, 80% and 100%, and a{" "}
                  <code>key.leaked</code> event if a key is found in public
                  code. Verify <code>x-rakshex-signature</code> (HMAC-SHA256 of
                  the body with your secret).
                </p>
                <p className="mt-3 text-sm text-neutral-300">
                  Current URL:{" "}
                  {ws?.workspace.webhook_url ? (
                    <code className="text-white">
                      {ws.workspace.webhook_url}
                    </code>
                  ) : (
                    <span className="text-neutral-500">none</span>
                  )}
                </p>
                {hookSecretShown && (
                  <div className="mt-3 rounded-lg border border-[#F5B638]/30 bg-black/30 p-4">
                    <p className="text-xs font-semibold text-[#FFD27A]">
                      Your signing secret, shown once. Store it in your
                      receiver.
                    </p>
                    <code className="mt-2 block break-all text-sm text-white">
                      {hookSecretShown}
                    </code>
                    <button
                      type="button"
                      className="mt-3 text-xs text-neutral-400 underline"
                      onClick={() => setHookSecretShown(null)}
                    >
                      I stored it, hide it
                    </button>
                  </div>
                )}
                <form
                  onSubmit={saveHook}
                  className="mt-4 grid gap-3 sm:grid-cols-4 sm:items-end"
                >
                  <div className="sm:col-span-3">
                    <label htmlFor="hook-url" className={label}>
                      Webhook URL (https)
                    </label>
                    <input
                      id="hook-url"
                      className={input}
                      value={hookUrl}
                      onChange={(e) => setHookUrl(e.target.value)}
                      placeholder="https://example.com/hooks/rakshex"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rx-btn rx-btn-primary"
                    disabled={busy}
                  >
                    Save URL
                  </button>
                </form>
                {ws?.workspace.webhook_url && (
                  <div className="mt-3 flex gap-4 text-sm">
                    <button
                      type="button"
                      className="text-[#F5B638] hover:text-[#FFD27A]"
                      disabled={busy}
                      onClick={() => void testHook()}
                    >
                      Send test event
                    </button>
                    <button
                      type="button"
                      className="text-amber-300 hover:text-amber-200"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () => api(token, "DELETE", "/webhook"),
                          "Webhook removed.",
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                )}
              </section>

              {/* Keys */}
              <section className={card}>
                <h2 className="text-lg font-semibold text-white">
                  Gateway keys
                </h2>
                <p className="mt-1 text-sm text-neutral-400">
                  Put a gateway key in your app instead of your provider key.
                  Bind a key to an agent to enforce that agent&apos;s cap.
                </p>
                {newKey && (
                  <div className="mt-4 rounded-lg border border-[#F5B638]/30 bg-black/30 p-4">
                    <p className="text-xs font-semibold text-[#FFD27A]">
                      New key, shown once. Copy it now.
                    </p>
                    <code className="mt-2 block break-all text-sm text-white">
                      {newKey}
                    </code>
                    <button
                      type="button"
                      className="mt-3 text-xs text-neutral-400 underline"
                      onClick={() => setNewKey(null)}
                    >
                      I copied it, hide it
                    </button>
                  </div>
                )}
                <ul className="mt-4 divide-y divide-white/[0.06] text-sm">
                  {(ws?.keys ?? []).map((k) => (
                    <li
                      key={k.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <span>
                        <span className="text-white">{k.name}</span>{" "}
                        <code className="text-neutral-500">{k.id}</code>
                        {k.agent_id && (
                          <span className="text-neutral-400">
                            {" "}
                            · agent {k.agent_id}
                          </span>
                        )}
                      </span>
                      {k.revoked_at ? (
                        <span className="text-neutral-500">revoked</span>
                      ) : (
                        <button
                          type="button"
                          className="text-amber-300 hover:text-amber-200"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Revoke key ${k.name}? Apps using it stop working at once.`,
                              )
                            )
                              void run(
                                () =>
                                  api(
                                    token,
                                    "POST",
                                    `/keys/${encodeURIComponent(k.id)}/revoke`,
                                  ),
                                "Key revoked.",
                              );
                          }}
                        >
                          Revoke
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <form
                  onSubmit={createKey}
                  className="mt-4 grid gap-3 sm:grid-cols-3 sm:items-end"
                >
                  <div>
                    <label htmlFor="key-name" className={label}>
                      Key name
                    </label>
                    <input
                      id="key-name"
                      className={input}
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                      placeholder="production"
                    />
                  </div>
                  <div>
                    <label htmlFor="key-agent" className={label}>
                      Bind to agent (optional)
                    </label>
                    <input
                      id="key-agent"
                      className={input}
                      value={keyAgent}
                      onChange={(e) => setKeyAgent(e.target.value)}
                      placeholder="support-bot"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rx-btn rx-btn-primary"
                    disabled={busy}
                  >
                    Create key
                  </button>
                </form>
              </section>

              {/* Provider */}
              <section className={card}>
                <h2 className="text-lg font-semibold text-white">
                  Provider key
                </h2>
                <p className="mt-1 text-sm text-neutral-400">
                  Stored encrypted in the gateway and never shown again.{" "}
                  {(ws?.providers ?? []).length > 0 &&
                    `Configured: ${(ws?.providers ?? []).map((p) => p.provider).join(", ")}.`}
                </p>
                <form
                  onSubmit={saveProvider}
                  className="mt-4 grid gap-3 sm:grid-cols-4 sm:items-end"
                >
                  <div>
                    <label htmlFor="prov" className={label}>
                      Provider
                    </label>
                    <select
                      id="prov"
                      className={input}
                      value={provider}
                      onChange={(e) =>
                        setProvider(e.target.value as typeof provider)
                      }
                    >
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="openai_compatible">
                        OpenAI-compatible (e.g. Groq)
                      </option>
                    </select>
                  </div>
                  {provider === "openai_compatible" && (
                    <div>
                      <label htmlFor="prov-url" className={label}>
                        Base URL (https)
                      </label>
                      <input
                        id="prov-url"
                        className={input}
                        value={providerUrl}
                        onChange={(e) => setProviderUrl(e.target.value)}
                        placeholder="https://api.groq.com/openai/v1"
                      />
                    </div>
                  )}
                  <div
                    className={
                      provider === "openai_compatible" ? "" : "sm:col-span-2"
                    }
                  >
                    <label htmlFor="prov-key" className={label}>
                      API key
                    </label>
                    <input
                      id="prov-key"
                      type="password"
                      autoComplete="off"
                      className={input}
                      value={providerKey}
                      onChange={(e) => setProviderKey(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="rx-btn rx-btn-primary"
                    disabled={busy}
                  >
                    Save key
                  </button>
                </form>
              </section>

              {/* Leaks */}
              <section className={card}>
                <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <ShieldCheck
                    className="h-5 w-5 text-[#F5B638]"
                    aria-hidden="true"
                  />{" "}
                  Leaked-key reports
                </h2>
                {leaks.length === 0 ? (
                  <p className="mt-3 text-sm text-neutral-400">
                    None. A RaksHex key found in public code is revoked
                    automatically once GitHub enrolls RaksHex in secret
                    scanning.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {leaks.map((l) => (
                      <li key={l.id} className="text-neutral-300">
                        Key <code>{l.keyId}</code> found ({l.source}) on{" "}
                        {new Date(l.reportedAt).toLocaleString()} and revoked.
                        {l.url && (
                          <a
                            href={l.url}
                            rel="noopener noreferrer nofollow"
                            target="_blank"
                            className="ml-2 text-[#F5B638]"
                          >
                            source
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
