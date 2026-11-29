import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/layout/Footer", () => ({ Footer: () => null }));

async function renderPage() {
  vi.resetModules();
  const { default: WaitlistPage } = await import("../app/waitlist/page");
  render(<WaitlistPage />);
  fireEvent.change(screen.getByPlaceholderText(/company\.com/i), { target: { value: "dev@team.io" } });
  fireEvent.click(screen.getByRole("button", { name: /request access/i }));
}

describe("Request access form", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("hands off to email when no access API is configured, instead of showing an error", async () => {
    vi.stubEnv("NEXT_PUBLIC_ACCESS_API_URL", "");
    const location = { href: "" };
    vi.stubGlobal("location", location);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await renderPage();

    expect(await screen.findByText(/send the email to finish/i)).toBeInTheDocument();
    expect(location.href).toMatch(/^mailto:rakshex@gmail\.com\?subject=/);
    expect(decodeURIComponent(location.href)).toContain("Email: dev@team.io");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("posts to the access API when configured and shows the queued state", async () => {
    vi.stubEnv("NEXT_PUBLIC_ACCESS_API_URL", "https://access.example/");
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 201 });
    vi.stubGlobal("fetch", fetchSpy);

    await renderPage();

    expect(await screen.findByText(/you are in the beta queue/i)).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://access.example/v1/access-requests");
    expect(JSON.parse(init.body)).toEqual({ email: "dev@team.io", plan: "Pro", website: "" });
  });

  it("shows the email fallback when the API fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_ACCESS_API_URL", "https://access.example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await renderPage();

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/couldn.t send your request/i));
  });
});
