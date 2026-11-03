import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // These pages are prose — a landing page plus privacy, terms and support
      // copy, thick with apostrophes and quoted phrases. React escapes all of
      // it correctly at render time; the rule guards readability of the JSX
      // source, not correctness. Enforcing it here would mean ~30 &rsquo;
      // entities scattered through copy that non-engineers edit.
      "react/no-unescaped-entities": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
