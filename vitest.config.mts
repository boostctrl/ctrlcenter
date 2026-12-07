import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    // Mirror the "@/*" path alias from tsconfig.json so tests can import the
    // same way application code does.
    alias: { "@": path.resolve(import.meta.dirname, ".") },
  },
  test: {
    // Every test's temporary folders go in one per run, removed at its end
    // (#820).
    globalSetup: ["./vitest.global-setup.ts"],
    // Two projects, one `npm test` (#289): logic and route handlers run in
    // plain Node; component tests (*.test.tsx) get a jsdom document.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          // A scratch CONFIG_PATH for every file (vitest.setup.config.ts).
          setupFiles: ["./vitest.setup.config.ts"],
          include: [
            "lib/**/*.test.ts",
            "app/**/*.test.ts",
            "components/**/*.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["components/**/*.test.tsx", "app/**/*.test.tsx"],
          setupFiles: ["./vitest.setup.config.ts", "./vitest.setup.dom.ts"],
        },
      },
    ],
  },
});
