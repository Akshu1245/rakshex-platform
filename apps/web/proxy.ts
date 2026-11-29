import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isProtectedAppPath } from "@/lib/publicRoutes";

const RETIRED_TO_WAITLIST = [
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/mfa",
  "/invite",
  "/onboarding",
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  // The old account app (email login, dashboard, billing) used an API that is
  // not deployed, so its pages could never work. During the private beta the
  // product surface is the Budget Lock console (owner token, live gateway) and
  // the waitlist. Send visitors there instead of to broken pages.
  if (
    RETIRED_TO_WAITLIST.some(
      (p) => pathname === p || pathname.startsWith(`${p}/`),
    )
  ) {
    return NextResponse.redirect(new URL("/waitlist", request.url));
  }
  if (pathname === "/login" || isProtectedAppPath(pathname)) {
    return NextResponse.redirect(new URL("/console", request.url));
  }

  if (!isProtectedAppPath(pathname)) {
    return NextResponse.next();
  }

  // Accept dual-token access_token, legacy app_session_id, session alias, or NextAuth session cookies
  const session =
    request.cookies.get("access_token")?.value ||
    request.cookies.get("app_session_id")?.value ||
    request.cookies.get("session")?.value ||
    request.cookies.get("next-auth.session-token")?.value ||
    request.cookies.get("__Secure-next-auth.session-token")?.value;
  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
