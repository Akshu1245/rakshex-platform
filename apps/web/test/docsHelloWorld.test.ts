import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(__dirname, "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(webRoot, rel), "utf8");
}

describe("public docs around Budget Lock, Self-Repair, and leaked keys", () => {
  it("leads /docs and quickstart with Budget Lock and gateway baseURL, not Agent Firewall", () => {
    const overview = read("app/docs/page.tsx");
    const docsData = read("app/docs/docsData.ts");
    const docsChrome = read("app/docs/DocsChrome.tsx");

    expect(overview).toContain("Budget Lock");
    expect(overview).toContain("Self-Repair");
    expect(overview).toContain("rakshex secrets --bundle");
    expect(overview).toContain("rakshex retirements");

    expect(docsData).toContain("/v1/rakshex/workspace/caps");
    expect(docsData).toContain("an agent can never raise its own cap");
    expect(docsData).not.toContain("rakshex budgets set");
    expect(docsData).toContain("rakshex_budget_blocked");
    expect(docsData).toContain("budget.threshold");
    expect(docsData).toContain("rakshex repair");

    expect(docsChrome).toContain("/docs/quickstart");
    expect(docsChrome).toContain("/docs/budget-lock");
    expect(docsChrome).toContain("/docs/self-repair");
    expect(docsChrome).toContain("/docs/leaked-keys");
    expect(docsChrome).toContain("/docs/cli");
    expect(docsChrome).toContain("/docs/faq");
  });

  it("does not contain legacy Agent Firewall, private-repo build instructions, or removed surfaces in docs", () => {
    const docsDir = path.join(webRoot, "app/docs");
    const files = collectSource(docsDir);
    const violations: string[] = [];

    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      const rel = path.relative(webRoot, file);
      if (/Agent Firewall|AI Action Control Plane|governs the action|competitors govern the session/i.test(source)) {
        violations.push(`${rel} contains forbidden legacy copy`);
      }
      if (/npm install @rakshex\/sdk|npm install -g @rakshex\/cli/i.test(source)) {
        violations.push(`${rel} documents unpublished npm install`);
      }
      if (/SOC 2 audit in progress|1000\+\s+server tests/i.test(source)) {
        violations.push(`${rel} claims unverified certification or test count`);
      }
      if (/Kill Switch|Thinking Tokens|Shadow API|MCP Governance|VS Code extension/i.test(source)) {
        violations.push(`${rel} still includes removed legacy docs section`);
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("redirects /docs/agent-firewall to /docs and does not redirect fake routes like /changelog or /blog", () => {
    const nextConfig = read("next.config.js");
    const agentFirewallDoc = read("app/docs/agent-firewall/page.tsx");

    expect(agentFirewallDoc).toContain('redirect("/docs")');
    expect(nextConfig).toMatch(/source:\s*"\/docs\/agent-firewall"/);
    expect(nextConfig).not.toMatch(/source:\s*"\/changelog"/);
    expect(nextConfig).not.toMatch(/source:\s*"\/blog"/);
    expect(nextConfig).not.toMatch(/source:\s*"\/integrations"/);
    expect(nextConfig).not.toMatch(/source:\s*"\/status"/);
    expect(nextConfig).not.toMatch(/source:\s*"\/get-started"/);
  });

  it("still proxies API health and tRPC to the Node backend", () => {
    const nextConfig = read("next.config.js");
    expect(nextConfig).toMatch(/async rewrites\(\)/);
    expect(nextConfig).toMatch(/source:\s*"\/api\/health"/);
    expect(nextConfig).toMatch(/source:\s*"\/api\/trpc\/:path\*"/);
  });
});

function collectSource(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectSource(target);
    if (!/\.(ts|tsx)$/.test(entry.name)) return [];
    return [target];
  });
}
