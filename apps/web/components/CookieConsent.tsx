"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { setConsent } from "@/lib/consent";

const COOKIE_KEY = "rakshex-cookie-consent";

/**
 * Cookie-consent banner with accept/reject options. Because RaksHex only sets
 * first-party strictly-necessary cookies (session + CSRF), the informational
 * notice covers the ePrivacy art. 5(3) exemption. If you later add analytics
 * or marketing cookies, they are gated behind the acceptance state.
 */
export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem(COOKIE_KEY);
      if (!stored) setVisible(true);
    } catch {
      // Private-mode browsers: just don't show the banner.
    }
  }, []);

  const accept = () => {
    setConsent(true);
    setVisible(false);
  };

  const reject = () => {
    setConsent(false);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie notice"
      className="fixed inset-x-2 bottom-2 z-50 flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0B0F16] px-3 py-2 text-xs text-neutral-300 shadow-xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:max-w-sm sm:flex-col sm:items-stretch sm:p-4 sm:text-sm"
    >
      <p className="leading-snug">
        Necessary cookies only.{" "}
        <Link href="/cookies" className="text-[#14B8A6] underline">
          Details
        </Link>
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={reject}
          className="rx-btn rx-btn-secondary rx-btn-sm"
        >
          Reject
        </button>
        <button
          type="button"
          onClick={accept}
          className="rx-btn rx-btn-primary rx-btn-sm"
        >
          Accept
        </button>
      </div>
    </div>
  );
}
