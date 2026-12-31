import { describe, it, expect } from "vitest";
import { codeScanning, passesOver, pickRun, isSetupStep, whyFailed } from "../scripts/wait-ci.mjs";

// scripts/wait-ci.mjs: a run waits for CI on its push in the foreground and
// reads why it failed in a few lines (land skill, step 9).
describe("waiting for CI", () => {
  const run = (over: Record<string, unknown>) => ({
    path: ".github/workflows/ci.yml",
    head_branch: "develop",
    created_at: "2026-12-16T01:00:00Z",
    ...over,
  });

  it("goes by CI's own newest run, not another workflow's (#1106)", () => {
    const runs = [
      run({ id: 1 }),
      run({ id: 2, path: ".github/workflows/assign.yml", created_at: "2026-12-16T03:00:00Z" }),
      run({ id: 3, created_at: "2026-12-16T02:00:00Z" }),
    ];
    expect(pickRun(runs, null)?.id).toBe(3);
    expect(pickRun([run({ id: 4, head_branch: "main", created_at: "2026-12-16T04:00:00Z" }), ...runs], "develop")?.id).toBe(3);
    expect(pickRun([], null)).toBeNull();
  });

  // #1142 landed with two new CodeQL alerts that CI's pass didn't show.
  it("waits for code scanning where it ran, and fails on what it found", () => {
    const check = (name: string, status: string, conclusion: string | null, title = "") => ({ name, status, conclusion, output: { title } });
    expect(codeScanning([check("verify", "completed", "success")])).toEqual({ state: "none" });
    expect(codeScanning([check("Analyze (actions)", "in_progress", null)])).toEqual({ state: "running" });
    expect(codeScanning([check("Analyze (actions)", "completed", "success"), check("CodeQL", "completed", "success")])).toEqual({ state: "passed" });
    expect(codeScanning([check("CodeQL", "completed", "failure", "2 new alerts including 2 high severity security vulnerabilities")])).toEqual({
      state: "failed",
      says: ["CodeQL: 2 new alerts including 2 high severity security vulnerabilities"],
    });
  });

  it("tells a step that sets up the runner from one that tests the code", () => {
    expect(isSetupStep("Run npx playwright-core install --with-deps chromium")).toBe(true);
    expect(isSetupStep("Run scripts/install-browser.sh webkit")).toBe(true);
    expect(isSetupStep("Run npm ci")).toBe(true);
    expect(isSetupStep("Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1")).toBe(true);
    expect(isSetupStep("Run npm run smoke -- --shard 2/4")).toBe(false);
    expect(isSetupStep("Run npm test")).toBe(false);
    expect(isSetupStep(undefined)).toBe(false);
  });

  it("keeps the lines of a log that say why, without timestamps or colours", () => {
    const log = [
      "2026-12-16T01:51:14.2873197Z ##[group]Run npm test",
      "2026-12-16T01:51:15.0000000Z \x1b[32m✓\x1b[39m lib/a.test.ts (3 tests)",
      "2026-12-16T01:51:16.0000000Z  FAIL  node lib/config.test.ts > comment-preserving write",
      "2026-12-16T01:51:16.1000000Z AssertionError: expected 'a' to be 'b'",
      "2026-12-16T01:51:17.0000000Z ##[error]Process completed with exit code 1.",
    ].join("\n");
    expect(whyFailed(log)).toEqual([
      " FAIL  node lib/config.test.ts > comment-preserving write",
      "AssertionError: expected 'a' to be 'b'",
    ]);
  });

  it("falls back to the log's last lines when nothing in it says why", () => {
    const log = Array.from({ length: 40 }, (_, i) => `2026-12-16T01:00:00.0000000Z line ${i}`).join("\n");
    const why = whyFailed(log, 5);
    expect(why).toEqual(["line 35", "line 36", "line 37", "line 38", "line 39"]);
  });
});

// One refused request ended the wait with a 1, which says that CI failed.
describe("passesOver", () => {
  it("is true of GitHub having no server or the network being out, and not of a request that's wrong", () => {
    for (const said of ["gh: No server is currently available to service your request. (HTTP 503)", "error connecting to api.github.com", "read tcp: connection reset by peer"]) expect(passesOver(said), said).toBe(true);
    for (const said of ["gh: Not Found (HTTP 404)", "gh: Bad credentials (HTTP 401)", undefined]) expect(passesOver(said), said).toBe(false);
  });
});
