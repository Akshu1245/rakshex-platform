import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.rakshex.in";

const routes = [
  "",
  "/features",
  "/demo",
  "/docs",
  "/docs/quickstart",
  "/docs/budget-lock",
  "/docs/self-repair",
  "/docs/leaked-keys",
  "/docs/cli",
  "/docs/faq",
  "/pricing",
  "/trust",
  "/security",
  "/about",
  "/faq",
  "/waitlist",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
  "/legal",
  "/legal/dpa",
  "/legal/sla",
  "/legal/aup",
  "/legal/refund",
  "/legal/subprocessors",
  "/legal/ai-transparency",
  "/dpa",
  "/login",
  "/register",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return routes.map((route) => ({
    url: `${SITE_URL}${route}`,
    lastModified: new Date().toISOString(),
    changeFrequency: "monthly",
    priority: route === "" ? 1.0 : 0.7,
  }));
}
