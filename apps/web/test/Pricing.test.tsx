import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { PricingView } from "../app/pricing/PricingView";
import { EVALUATION_PLANS, parseGetPlansPayload } from "../lib/billingCatalog";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("parseGetPlansPayload", () => {
  it("reads amounts from a tRPC superjson envelope", () => {
    const parsed = parseGetPlansPayload({
      result: {
        data: {
          json: EVALUATION_PLANS,
        },
      },
    });
    expect(parsed?.map((p) => p.usdAmount)).toEqual([0, 9900, 49900]);
    expect(parsed?.find((p) => p.id === "pro")?.amount).toBe(829900);
  });
});

describe("PricingView", () => {
  it("renders static EVALUATION_PLANS without backend calls, shows metering FAQ, and links to waitlist", () => {
    render(<PricingView initialPlans={EVALUATION_PLANS} />);

    expect(screen.queryByText("Loading plans…")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /planned pricing/i })).toBeInTheDocument();
    expect(screen.getByText("$0")).toBeInTheDocument();
    expect(screen.getByText("$99")).toBeInTheDocument();
    expect(screen.getByText("$499")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /what is metered/i })).toBeInTheDocument();

    const ctas = screen.getAllByRole("link", { name: /request access/i });
    expect(ctas).toHaveLength(3);
    for (const cta of ctas) {
      expect(cta).toHaveAttribute("href", "/waitlist");
    }

    expect(screen.queryByRole("button", { name: /upgrade to pro/i })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/register"]')).toBeNull();
  });
});
