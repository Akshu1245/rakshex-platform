try {
  const { AsyncLocalStorage } = require("node:async_hooks");
  if (typeof globalThis !== "undefined" && !globalThis.AsyncLocalStorage) {
    globalThis.AsyncLocalStorage = AsyncLocalStorage;
  }
} catch (e) {}

const path = require("path");

/** @type {import('next').NextConfig} */
const RAILWAY_PRODUCTION_API_URL = "https://api-production-0a2b.up.railway.app";
const TS_BACKEND_URL =
  process.env.RAKSHEX_BACKEND_URL ||
  (process.env.NODE_ENV === "production"
    ? RAILWAY_PRODUCTION_API_URL
    : process.env.NEXT_PUBLIC_TS_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:3000");

const nextConfig = {
  serverExternalPackages: ["async_hooks"],
  // This project sits inside a larger local workspace that has its own lock
  // file. Pin tracing here so production builds never walk the parent tree.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  // Don't advertise Next.js in response headers. Attackers can still
  // fingerprint us via HTML quirks, but no reason to make it trivial.
  poweredByHeader: false,
  // Never emit browser source maps for production. Makes the deployed
  // JS significantly harder to reverse-engineer into original TS.
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  // Enforce TypeScript during production builds. ESLint runs as a separate CI gate.
  typescript: {
    ignoreBuildErrors: false,
  },
  compiler: {
    // SWC drops `console.*` calls (except console.error) from production
    // bundles. Smaller output + zero debug noise leaked to end users.
    removeConsole:
      process.env.NODE_ENV === "production" ? { exclude: ["error"] } : false,
  },
  // Extra hardening headers for every HTML / static asset response.
  // (API requests proxy through to the TS backend where helmet already
  // adds the full suite of headers.)
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-eval' 'unsafe-inline' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://rakshex-gateway.rakshex.workers.dev https://rakshex-access-api.rakshex.workers.dev https://*.sentry.io https://script.google.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests;",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Removed routes (kept out of the product on purpose). 307 so they can be restored.
      { source: "/open-source", destination: "/features", permanent: false },
      {
        source: "/open-source/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/documentation", destination: "/features", permanent: false },
      {
        source: "/documentation/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/api-docs", destination: "/features", permanent: false },
      {
        source: "/api-docs/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/compliance", destination: "/features", permanent: false },
      {
        source: "/compliance/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/enterprise", destination: "/features", permanent: false },
      {
        source: "/enterprise/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/compare", destination: "/features", permanent: false },
      { source: "/compare/:path*", destination: "/features", permanent: false },
      { source: "/solutions", destination: "/features", permanent: false },
      {
        source: "/solutions/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/partners", destination: "/features", permanent: false },
      {
        source: "/partners/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/roi-calculator", destination: "/features", permanent: false },
      {
        source: "/roi-calculator/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/benchmark", destination: "/features", permanent: false },
      {
        source: "/benchmark/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/landing", destination: "/features", permanent: false },
      { source: "/landing/:path*", destination: "/features", permanent: false },
      { source: "/research", destination: "/features", permanent: false },
      {
        source: "/research/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/demo/judge", destination: "/features", permanent: false },
      {
        source: "/demo/judge/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/overview", destination: "/features", permanent: false },
      {
        source: "/overview/:path*",
        destination: "/features",
        permanent: false,
      },
      { source: "/agent-drift", destination: "/dashboard", permanent: false },
      {
        source: "/agent-drift/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/shadow-apis", destination: "/dashboard", permanent: false },
      {
        source: "/shadow-apis/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/red-team", destination: "/dashboard", permanent: false },
      {
        source: "/red-team/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/playbooks", destination: "/dashboard", permanent: false },
      {
        source: "/playbooks/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/token-analytics",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/token-analytics/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/analytics", destination: "/dashboard", permanent: false },
      {
        source: "/analytics/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/metrics", destination: "/dashboard", permanent: false },
      {
        source: "/metrics/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/incidents", destination: "/dashboard", permanent: false },
      {
        source: "/incidents/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/collections", destination: "/dashboard", permanent: false },
      {
        source: "/collections/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/import", destination: "/dashboard", permanent: false },
      { source: "/import/:path*", destination: "/dashboard", permanent: false },
      { source: "/exports", destination: "/dashboard", permanent: false },
      {
        source: "/exports/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/projects", destination: "/dashboard", permanent: false },
      {
        source: "/projects/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/findings", destination: "/dashboard", permanent: false },
      {
        source: "/findings/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/scanning", destination: "/dashboard", permanent: false },
      {
        source: "/scanning/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/quick-scan", destination: "/dashboard", permanent: false },
      {
        source: "/quick-scan/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      { source: "/report", destination: "/dashboard", permanent: false },
      { source: "/report/:path*", destination: "/dashboard", permanent: false },
      {
        source: "/dashboard/github",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/dashboard/github/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/dashboard/github-copilot",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/dashboard/github-copilot/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/dashboard/telemetry",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/dashboard/telemetry/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/settings/openai-billing",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/settings/openai-billing/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/docs/quickstart/vscode",
        destination: "/docs",
        permanent: false,
      },
      // Public aliases and legacy URLs must resolve before auth middleware or
      // stale external links can turn into login bounces / soft 404s.
      {
        source: "/docs/agent-firewall",
        destination: "/docs",
        permanent: false,
      },
      {
        source: "/docs/getting-started",
        destination: "/docs/quickstart",
        permanent: true,
      },
      {
        source: "/dpa",
        destination: "/legal/dpa",
        permanent: true,
      },
      {
        source: "/legal/terms",
        destination: "/terms",
        permanent: true,
      },
      {
        source: "/legal/privacy",
        destination: "/privacy",
        permanent: true,
      },
      {
        source: "/security.txt",
        destination: "/.well-known/security.txt",
        permanent: true,
      },
      {
        source: "/legal/rakshex-terms-of-service.docx",
        destination: "/terms",
        permanent: true,
      },
      {
        source: "/legal/rakshex-refund-cancellation-policy.docx",
        destination: "/legal/refund",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      // All API traffic goes to the Node tRPC backend on Railway. The legacy
      // Python/Vercel backend has been retired; production intentionally uses
      // the known Railway origin unless RAKSHEX_BACKEND_URL explicitly overrides it.
      {
        source: "/api/oauth/:path*",
        destination: `${TS_BACKEND_URL}/api/oauth/:path*`,
      },
      {
        source: "/api/trpc/:path*",
        destination: `${TS_BACKEND_URL}/api/trpc/:path*`,
      },
      {
        source: "/api/health",
        destination: `${TS_BACKEND_URL}/api/health`,
      },
      {
        source: "/api/health/ready",
        destination: `${TS_BACKEND_URL}/api/health/ready`,
      },
      {
        source: "/api/create-order",
        destination: `${TS_BACKEND_URL}/api/create-order`,
      },
      {
        source: "/api/verify-payment",
        destination: `${TS_BACKEND_URL}/api/verify-payment`,
      },
      {
        source: "/api/waitlist",
        destination: `${TS_BACKEND_URL}/api/waitlist`,
      },
      {
        source: "/api/import/:path*",
        destination: `${TS_BACKEND_URL}/api/import/:path*`,
      },
    ];
  },
  // Bundle splitting: extract vendor chunks and enable code splitting
  webpack: (config, { isServer }) => {
    config.module.rules.push({
      test: /\.md$/,
      type: "asset/source",
    });
    if (!isServer) {
      config.optimization.splitChunks = {
        chunks: "all",
        cacheGroups: {
          vendor: {
            test: /[\\/]node_modules[\\/](react|react-dom|next|@trpc|lucide-react|date-fns)[\\/]/,
            name: "vendor-core",
            chunks: "all",
            priority: 20,
          },
          charts: {
            test: /[\\/]node_modules[\\/](recharts|d3|victory)[\\/]/,
            name: "vendor-charts",
            chunks: "async",
            priority: 15,
          },
          commons: {
            name: "commons",
            minChunks: 2,
            priority: 5,
          },
        },
        maxInitialRequests: 25,
        minSize: 20000,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
