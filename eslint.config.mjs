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
    // Generated agent tooling (Ruflo, graphify), not app code.
    ".claude/**",
    ".claude-flow/**",
    ".swarm/**",
    "graphify-out/**",
    "mobile/**",
  ]),
]);

export default eslintConfig;
