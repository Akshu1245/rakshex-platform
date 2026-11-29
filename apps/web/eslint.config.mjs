// ESLint 9 flat config (replaces .eslintrc.json, which ESLint 9 ignores).
import nextVitals from "eslint-config-next/core-web-vitals";

const config = [
  { ignores: ["node_modules/", ".next/", "out/", "tests/", "next-env.d.ts"] },
  ...nextVitals,
  {
    rules: {
      "@next/next/no-html-link-for-pages": "off",
      "react/no-unescaped-entities": "off",
      "react-hooks/exhaustive-deps": "warn",
      // React Compiler rules new in eslint-plugin-react-hooks 7. They flag 13
      // existing hydration/ref patterns that work today; fix them as backlog
      // (warnings), not as a blind rewrite of live pages.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
    },
  },
];

export default config;
