import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { PublicHeader } from "@/components/PublicHeader";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

const publicFiles = [
  path.resolve(__dirname, "../app/page.tsx"),
  path.resolve(__dirname, "../app/HomePageClient.tsx"),
  path.resolve(__dirname, "../app/layout.tsx"),
  path.resolve(__dirname, "../components/layout/Footer.tsx"),
  path.resolve(__dirname, "../components/PublicHeader.tsx"),
];

const forbiddenCopy = [
  /Agent Firewall/i,
  /AI Action Control Plane/i,
  /governs the action/i,
  /competitors govern the session/i,
  /Activate Anti-Gravity/i,
  /Platform Statistics/,
  /Get started free/i,
  /Start free trial/i,
  /1,000\+ tests passing/,
  /14-day free trial/,
];

describe("homepage and public shell", () => {
  it("contains none of the forbidden legacy positioning or fabricated claims", () => {
    const violations: string[] = [];
    for (const file of publicFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const pattern of forbiddenCopy) {
        if (pattern.test(source)) {
          violations.push(
            `${path.relative(path.resolve(__dirname, ".."), file)} matched ${pattern}`,
          );
        }
      }
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("renders the hero, 3-step strip with baseURL snippet, 3 part cards, honest limits, and free CLI checks", async () => {
    const { default: Home } = await import("@/app/HomePageClient");
    render(<Home />);

    expect(
      screen.getByRole("heading", { level: 1, name: /Put a hard limit on\s*API spend/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Request private beta/i })[0]).toHaveAttribute(
      "href",
      "/waitlist",
    );
    expect(screen.getAllByRole("link", { name: /Explore the demo/i })[0]).toHaveAttribute(
      "href",
      "/demo",
    );
    expect(screen.getAllByText(/x-rakshex-agent-id/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Private beta/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/^Prototype$/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/^Partly live$/).length).toBeGreaterThanOrEqual(1);
    // Accuracy guards: the CLI scans exist, and an old CLI version is on npm.
    expect(screen.queryByText(/Planned CLI scans/i)).toBeNull();
    expect(screen.queryByText(/not yet published to npm/i)).toBeNull();
    // The hero illustration must stay labelled as simulated.
    expect(screen.getAllByText(/Simulated/i).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/Only calls routed through the RaksHex gateway are capped/i).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/rakshex retirements/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/rakshex secrets --bundle/).length).toBeGreaterThanOrEqual(1);
  });

  it("keeps the public header to Product · Demo · Docs · Pricing · Trust + Request access", () => {
    render(<PublicHeader />);

    expect(screen.getByRole("link", { name: "Product" })).toHaveAttribute("href", "/features");
    expect(screen.getByRole("link", { name: "Demo" })).toHaveAttribute("href", "/demo");
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
    expect(screen.getByRole("link", { name: "Trust" })).toHaveAttribute("href", "/trust");
    expect(screen.getByRole("link", { name: /^Request access$/i })).toHaveAttribute(
      "href",
      "/waitlist",
    );
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
  });

  it("uses accurate homepage metadata and generated brand images", () => {
    const homepage = fs.readFileSync(path.resolve(__dirname, "../app/page.tsx"), "utf8");
    const layout = fs.readFileSync(path.resolve(__dirname, "../app/layout.tsx"), "utf8");
    const logo = fs.readFileSync(
      path.resolve(__dirname, "../components/common/RaksHexLogo.tsx"),
      "utf8",
    );

    expect(homepage).toMatch(/canonical: "\/"/);
    expect(homepage).toMatch(/RaksHex: Spend Limits and Change Safety for Your APIs/);
    expect(layout).toMatch(/RaksHex: Spend Limits and Change Safety for Your APIs/);
    expect(layout).not.toMatch(/og-image\.png/);
    expect(layout).not.toMatch(/fonts\.googleapis\.com/);
    expect(logo).not.toMatch(/logo\.png/);
    expect(fs.existsSync(path.resolve(__dirname, "../app/opengraph-image.tsx"))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, "../app/icon.png"))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, "../app/favicon.ico"))).toBe(true);
  });

  it("ships 404, safer error state, mobile overflow guardrails, and reduced-motion support", () => {
    const notFound = fs.readFileSync(path.resolve(__dirname, "../app/not-found.tsx"), "utf8");
    const errorPage = fs.readFileSync(path.resolve(__dirname, "../app/error.tsx"), "utf8");
    const betaCss = fs.readFileSync(path.resolve(__dirname, "../app/investor-beta.css"), "utf8");

    expect(notFound).toMatch(/404 · Route not found/);
    expect(notFound).toMatch(/Request access/);
    expect(errorPage).toMatch(/Internal exception details are intentionally not exposed/);
    expect(betaCss).toMatch(/overflow-x: clip/);
    expect(betaCss).toMatch(/prefers-reduced-motion: reduce/);
    expect(betaCss).toMatch(/max-width: 1280px/);
  });

  it("keeps waitlist and docs on distinct canonical public routes", () => {
    const waitlist = fs.readFileSync(path.resolve(__dirname, "../app/waitlist/layout.tsx"), "utf8");
    const docs = fs.readFileSync(path.resolve(__dirname, "../app/docs/page.tsx"), "utf8");

    expect(waitlist).toMatch(/canonical: "\/waitlist"/);
    expect(docs).toMatch(/canonical: "\/docs"/);
    expect(docs).toMatch(/title: "Docs"/);
  });
});
