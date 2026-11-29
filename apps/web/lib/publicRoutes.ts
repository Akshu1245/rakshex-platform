/** Routes accessible without authentication. Prefix matching for nested paths. */
export const PUBLIC_PATH_PREFIXES = [
  "/",
  "/login",
  "/register",
  "/reset-password",
  "/forgot-password",
  "/verify-email",
  "/invite",
  "/mfa",
  // findings/collections require auth — not listed
  "/privacy",
  "/terms",
  "/cookies",
  "/legal",
  "/dpa",
  "/pricing",
  "/waitlist",
  "/console",
  "/demo",
  "/docs",
  "/features",
  "/about",
  "/faq",
  "/trust",
  "/contact",
  "/security",
  // "/audit-log", // NOT public — requires authentication
  "/billing/success",
  "/billing/failure",
] as const;

export function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_PATH_PREFIXES.some(
    (prefix) =>
      prefix !== "/" &&
      (pathname === prefix || pathname.startsWith(`${prefix}/`)),
  );
}

/** Authenticated application routes that require a backend session. */
export const PROTECTED_APP_PATH_PREFIXES = [
  "/admin",
  "/agent-firewall",
  "/api-keys",
  "/audit-log",
  "/billing",
  "/collections",
  "/compliance",
  "/control-plane",
  "/dashboard",
  "/findings",
  "/get-started",
  "/kill-switch",
  "/notifications",
  "/onboarding",
  "/settings",
  "/team",
  "/workspace",
] as const;

export function isProtectedAppPath(pathname: string): boolean {
  if (isPublicPath(pathname)) return false;
  return PROTECTED_APP_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Public marketing/docs/auth-gate pages must not call /api/auth/* or /api/trpc/*
 * on load. Only authenticated app routes and /invite/* need a live session check.
 */
export function needsBackendSession(pathname: string): boolean {
  return (
    isProtectedAppPath(pathname) ||
    pathname === "/invite" ||
    pathname.startsWith("/invite/")
  );
}
