import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Invite-Only Private Beta",
  description: "Accounts are by invitation during the RaksHex private beta.",
  alternates: {
    canonical: "/login",
  },
  openGraph: {
    title: "Invite-Only Private Beta | RaksHex",
    description: "Accounts are by invitation during the RaksHex private beta.",
    url: "/login",
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
