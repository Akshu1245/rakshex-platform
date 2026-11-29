import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import HomeV2 from "@/app/HomeV2";

describe("homepage v2", () => {
  it("renders the hero, real links, and labels sample data as illustration", () => {
    render(<HomeV2 />);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /Every AI call,\s*under a hard limit/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Request access/i })[0],
    ).toHaveAttribute("href", "/waitlist");
    expect(
      screen.getByRole("link", { name: /Read the quickstart/i }),
    ).toHaveAttribute("href", "/docs/quickstart");
    expect(screen.getByText(/^illustration$/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Sample data for illustration/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Talk to the founder/i }),
    ).toHaveAttribute("href", "mailto:akshay@rakshex.in");
  });

  it("states only what is live, with the honest limits", () => {
    render(<HomeV2 />);
    for (const ep of [
      "/v1/chat/completions",
      "/v1/responses",
      "/v1/embeddings",
      "/v1/messages",
    ]) {
      expect(screen.getByText(ep)).toBeInTheDocument();
    }
    expect(screen.getByText(/Partly live/)).toBeInTheDocument();
    expect(
      screen.getByText(/Calls that skip the gateway are not capped/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/SOC ?2/i)).toBeNull();
    expect(screen.queryByText(/not yet published to npm/i)).toBeNull();
  });

  it("switches the code sample tabs and shows the exact base URLs", () => {
    render(<HomeV2 />);
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "rakshex.workers.dev/v1",
    );
    fireEvent.click(screen.getByRole("tab", { name: "Anthropic" }));
    expect(screen.getByRole("tab", { name: "Anthropic" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const code = screen.getByRole("tabpanel").textContent ?? "";
    expect(code).toContain(
      'baseURL: "https://rakshex-gateway.rakshex.workers.dev"',
    );
    expect(code).not.toContain("workers.dev/v1");
  });
});
