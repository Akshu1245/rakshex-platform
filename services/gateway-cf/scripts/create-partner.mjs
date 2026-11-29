#!/usr/bin/env node
/**
 * Set up one private-beta partner on the live Budget Lock gateway, through the
 * admin API. Dry run by default; add --yes to write.
 *
 *   RAKSHEX_GATEWAY_URL=https://rakshex-gateway.rakshex.workers.dev \
 *   RAKSHEX_ADMIN_TOKEN=... PARTNER_PROVIDER_KEY=sk-... \
 *   node scripts/create-partner.mjs --name "Acme" --provider openai \
 *     --monthly-cap-usd 50 [--agent support-bot --agent-cap-usd 10] \
 *     [--base-url https://api.groq.com/openai/v1] \
 *     [--webhook-url https://acme.example/hooks/rakshex] [--yes]
 *
 * PARTNER_PROVIDER_KEY and PARTNER_WEBHOOK_SECRET come from env only (never
 * flags), are sent once over HTTPS to the admin API, and are never printed.
 * The gateway key is printed once.
 */

const PROVIDERS = new Set(["openai", "anthropic", "openai_compatible"]);

export function parseArgs(argv) {
  const out = { yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") out.yes = true;
    else if (a.startsWith("--")) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      out[a.slice(2)] = v;
      i++;
    } else throw new Error(`unexpected argument: ${a}`);
  }
  return out;
}

function money(name, raw, required) {
  if (raw === undefined) {
    if (required) throw new Error(`--${name} is required`);
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new Error(`--${name} must be a number above 0`);
  return n;
}

/** Validate inputs and build the plan. Throws with a clear message on bad input. */
export function buildPlan(args, env) {
  const gatewayUrl = (env.RAKSHEX_GATEWAY_URL || "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/]+$/.test(gatewayUrl)) throw new Error("RAKSHEX_GATEWAY_URL must be an https origin");
  if (!env.RAKSHEX_ADMIN_TOKEN) throw new Error("RAKSHEX_ADMIN_TOKEN is not set");
  const providerKey = (env.PARTNER_PROVIDER_KEY || "").trim();
  if (!providerKey) throw new Error("PARTNER_PROVIDER_KEY is not set (env only, never a flag)");

  const name = (args.name || "").trim();
  if (!name || name.length > 120) throw new Error("--name is required (max 120 chars)");
  const provider = args.provider || "openai";
  if (!PROVIDERS.has(provider)) throw new Error("--provider must be openai, anthropic or openai_compatible");
  const baseUrl = args["base-url"];
  if (provider === "openai_compatible" && !baseUrl) throw new Error("--base-url is required for openai_compatible");
  if (provider !== "openai_compatible" && baseUrl) throw new Error("--base-url is only for openai_compatible");

  const monthlyCapUsd = money("monthly-cap-usd", args["monthly-cap-usd"], true);
  const agent = args.agent?.trim();
  const agentCapUsd = money("agent-cap-usd", args["agent-cap-usd"], false);
  if (agentCapUsd !== undefined && !agent) throw new Error("--agent-cap-usd needs --agent");

  const webhookUrl = args["webhook-url"];
  const webhookSecret = env.PARTNER_WEBHOOK_SECRET;
  if (webhookUrl && !webhookSecret) throw new Error("--webhook-url needs PARTNER_WEBHOOK_SECRET in env");

  return {
    gatewayUrl,
    name,
    provider,
    baseUrl,
    monthlyCapUsd,
    agent,
    agentCapUsd,
    webhookUrl,
    lines: [
      `create workspace "${name}"`,
      `issue a gateway key${agent ? ` bound to agent "${agent}"` : ""}`,
      `store the ${provider} key from PARTNER_PROVIDER_KEY (encrypted by the gateway)${baseUrl ? ` for ${baseUrl}` : ""}`,
      `hard cap: workspace $${monthlyCapUsd}/month`,
      ...(agentCapUsd !== undefined ? [`hard cap: agent "${agent}" $${agentCapUsd}/month`] : []),
      ...(webhookUrl ? [`budget alerts to ${webhookUrl} (signed)`] : []),
      "issue an owner token (partner manages caps, keys and webhook themselves)",
    ],
  };
}

async function call(fetchImpl, plan, env, method, path, body) {
  const res = await fetchImpl(`${plan.gatewayUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${env.RAKSHEX_ADMIN_TOKEN}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page */
  }
  if (res.status >= 300) {
    const code = json?.error ?? `http_${res.status}`;
    throw new Error(`${method} ${path.replace(/ws_[A-Za-z0-9]+/, "<workspace>")} failed: ${code}`);
  }
  return json;
}

/** Apply the plan against the admin API. Returns what the operator must hand over. */
export async function applyPlan(plan, env, fetchImpl = fetch) {
  const ws = await call(fetchImpl, plan, env, "POST", "/admin/v1/workspaces", { name: plan.name });
  const id = ws.id;
  const key = await call(fetchImpl, plan, env, "POST", `/admin/v1/workspaces/${id}/keys`, {
    name: "beta",
    ...(plan.agent ? { agentId: plan.agent } : {}),
  });
  await call(fetchImpl, plan, env, "PUT", `/admin/v1/workspaces/${id}/providers/${plan.provider}`, {
    apiKey: env.PARTNER_PROVIDER_KEY.trim(),
    ...(plan.baseUrl ? { baseUrl: plan.baseUrl } : {}),
  });
  await call(fetchImpl, plan, env, "PUT", `/admin/v1/workspaces/${id}/caps`, {
    scope: "workspace",
    scopeId: null,
    limitUsd: plan.monthlyCapUsd,
  });
  if (plan.agentCapUsd !== undefined) {
    await call(fetchImpl, plan, env, "PUT", `/admin/v1/workspaces/${id}/caps`, {
      scope: "agent",
      scopeId: plan.agent,
      limitUsd: plan.agentCapUsd,
    });
  }
  if (plan.webhookUrl) {
    await call(fetchImpl, plan, env, "PUT", `/admin/v1/workspaces/${id}/webhook`, {
      url: plan.webhookUrl,
      secret: env.PARTNER_WEBHOOK_SECRET,
    });
  }
  const owner = await call(fetchImpl, plan, env, "POST", `/admin/v1/workspaces/${id}/owner-tokens`, {
    name: "owner",
  });
  return {
    workspaceId: id,
    keyId: key.keyId,
    rawKey: key.rawKey,
    ownerTokenId: owner.tokenId,
    ownerToken: owner.rawToken,
  };
}

export function summary(plan, result) {
  const sdk =
    plan.provider === "anthropic"
      ? [`  base_url = "${plan.gatewayUrl}"`, `  api_key  = "<the gateway key above>"   (sent as x-api-key)`]
      : [`  base_url = "${plan.gatewayUrl}/v1"`, `  api_key  = "<the gateway key above>"`];
  return [
    "Partner ready.",
    "",
    `workspace   ${result.workspaceId}`,
    `gateway key ${result.rawKey}   <- shown ONCE, send over a secure channel`,
    `key id      ${result.keyId}   (use this id to revoke)`,
    `owner token ${result.ownerToken}   <- shown ONCE, for the account owner only, never put it in an app`,
    `            Manage caps, keys, provider key and webhook: ${plan.gatewayUrl}/v1/rakshex/workspace`,
    "",
    "SDK change (2 lines):",
    ...sdk,
    ...(plan.provider === "openai_compatible" ? ['  also send header  x-rakshex-provider: openai_compatible'] : []),
    ...(plan.agent ? [`  send header  x-rakshex-agent-id: ${plan.agent}`] : []),
    "",
    "Caps apply only to calls routed through the RaksHex gateway.",
  ].join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = buildPlan(args, process.env);
  if (!args.yes) {
    console.log("DRY RUN - nothing written. Re-run with --yes to apply.\n");
    for (const l of plan.lines) console.log(`  - ${l}`);
    return;
  }
  const result = await applyPlan(plan, process.env);
  console.log(summary(plan, result));
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  main().catch((err) => {
    // Messages never include the provider key, webhook secret or admin token.
    console.error(`create-partner failed: ${err instanceof Error ? err.message : "unknown error"}`);
    process.exit(1);
  });
}
