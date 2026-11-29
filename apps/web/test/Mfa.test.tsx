import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";

const mutate = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/trpc", () => ({
  trpc: { auth: { verify2FALogin: { useMutation: () => ({ mutate, isPending: false }) } } },
}));

import MfaPage from "@/app/mfa/page";

describe("MFA page", () => {
  beforeEach(() => {
    mutate.mockReset();
    sessionStorage.clear();
  });

  it("asks the user to sign in again when there is no token", async () => {
    render(<MfaPage />);
    await waitFor(() => expect(screen.getByText(/sign in again/i)).toBeInTheDocument());
  });

  it("submits the stored mfa token with the code and never sends a user id", async () => {
    sessionStorage.setItem("rx_mfa_token", "tok_abcdefghijklmnopqrstuvwxyz");
    render(<MfaPage />);
    const input = await screen.findByPlaceholderText("000000");
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.submit(input.closest("form")!);
    expect(mutate).toHaveBeenCalledWith({
      mfaToken: "tok_abcdefghijklmnopqrstuvwxyz",
      code: "123456",
      useRecoveryCode: false,
    });
  });
});
