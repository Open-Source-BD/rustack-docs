import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Expressive components are copied from the registry; lint them upstream
    // (or with `npx @grenishrai/expressive diff`) rather than here.
    "components/expressive/**",
    "lib/expressive/**",
    // Generated / vendored output
    "public/pglite/**",
    "app/scheme.css",
  ]),
]);

export default eslintConfig;
