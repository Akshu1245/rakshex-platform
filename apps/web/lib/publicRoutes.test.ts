import { describe, expect, it } from "vitest";
import {
  isProtectedAppPath,
  isPublicPath,
  needsBackendSession,
  PUBLIC_PATH_PREFIXES,
} from "./publicRoutes";

describe("isPublicPath", () => {
  it("treats the legal center, DPA, and nested legal documents as public", () => {
    expect(PUBLIC_PATH_PREFIXES).toContain("/legal");
    expect(PUBLIC_PATH_PREFIXES).toContain("/dpa");
    expect(isPublicPath("/legal")).toBe(true);
    expect(isPublicPath("/legal/dpa")).toBe(true);
    expect(isPublicPath("/legal/dpa")).toBe(true);
    expect(isPublicPath("/legal/aup")).toBe(true);
    expect(isPublicPath("/legal/refund")).toBe(true);
    expect(isPublicPath("/legal/subprocessors")).toBe(true);
    expect(isPublicPath("/legal/ai-transparency")).toBe(true);
    expect(isPublicPath("/dpa")).toBe(true);
    expect(isPublicPath("/privacy")).toBe(true);
    expect(isPublicPath("/terms")).toBe(true);
    expect(isPublicPath("/cookies")).toBe(true);
    expect(isPublicPath("/trust")).toBe(true);
  });

  it("lets a logged-out stranger read public docs", () => {
    expect(PUBLIC_PATH_PREFIXES).toContain("/docs");
    expect(isPublicPath("/docs")).toBe(true);
    expect(isPublicPath("/docs/quickstart")).toBe(true);
    expect(isPublicPath("/docs/budget-lock")).toBe(true);
    expect(PUBLIC_PATH_PREFIXES).not.toContain("/documentation");
  });

  it("keeps /get-started invite-gated as the in-app start", () => {
    expect(PUBLIC_PATH_PREFIXES).not.toContain("/get-started");
    expect(isPublicPath("/get-started")).toBe(false);
  });

  it("keeps evaluation marketing and invite paths public", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/pricing")).toBe(true);
    expect(isPublicPath("/waitlist")).toBe(true);
    expect(isPublicPath("/privacy")).toBe(true);
    expect(isPublicPath("/login")).toBe(true);
  });

  it("does not make authenticated dashboard routes public", () => {
    expect(isPublicPath("/dashboard")).toBe(false);
    expect(isPublicPath("/compliance")).toBe(false);
    expect(isPublicPath("/billing")).toBe(false);
    expect(isPublicPath("/collections")).toBe(false);
    expect(isPublicPath("/onboarding")).toBe(false);
    expect(isPublicPath("/api-keys")).toBe(false);
  });

  it("only enables backend session checks on protected app routes and /invite", () => {
    expect(needsBackendSession("/")).toBe(false);
    expect(needsBackendSession("/features")).toBe(false);
    expect(needsBackendSession("/demo")).toBe(false);
    expect(needsBackendSession("/docs")).toBe(false);
    expect(needsBackendSession("/pricing")).toBe(false);
    expect(needsBackendSession("/trust")).toBe(false);
    expect(needsBackendSession("/security")).toBe(false);
    expect(needsBackendSession("/login")).toBe(false);
    expect(needsBackendSession("/register")).toBe(false);
    expect(needsBackendSession("/waitlist")).toBe(false);
    expect(needsBackendSession("/changelog")).toBe(false);
    expect(isProtectedAppPath("/changelog")).toBe(false);

    expect(isProtectedAppPath("/dashboard")).toBe(true);
    expect(isProtectedAppPath("/api-keys")).toBe(true);
    expect(isProtectedAppPath("/billing")).toBe(true);
    expect(isProtectedAppPath("/billing/success")).toBe(false);
    expect(needsBackendSession("/dashboard")).toBe(true);
    expect(needsBackendSession("/invite/abc")).toBe(true);
  });
});
