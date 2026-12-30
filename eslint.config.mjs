import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Figures and dates are written in English everywhere, like the words around
  // them. Left to the browser's language, a page drawn on the server says
  // "1,204" and the browser "1.204", and React draws the page again.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["[arguments.length=0]", "[arguments.0.type='Identifier'][arguments.0.name='undefined']"].map((which) => ({
          selector: `CallExpression${which}[callee.property.name=/^toLocale(Date|Time)?String$/]`,
          message: 'Name the language: toLocaleString("en-US").',
        })),
      ],
    },
  },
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
