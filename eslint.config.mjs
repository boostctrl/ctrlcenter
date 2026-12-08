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
    // Claude Code agent worktrees: separate checkouts, linted on their own.
    ".claude/worktrees/**",
    // The documentation site's dependencies and what it builds.
    "site/node_modules/**",
    "site/dist/**",
    "site/.astro/**",
    "site/src/generated/**",
  ]),
]);

export default eslintConfig;
