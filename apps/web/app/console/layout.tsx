import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Console",
  description: "Manage Budget Lock caps, gateway keys and your provider key.",
  robots: { index: false, follow: false },
  alternates: { canonical: "/console" },
};

export default function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
