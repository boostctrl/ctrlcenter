import { readdirSync, readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

// A browser's install stalled on Ubuntu's mirror and held a pull request for
// half an hour, of the six hours GitHub gives a job that sets no limit (#1334).
it("gives every CI job a time limit, and a browser's install one of its own", () => {
  const none: string[] = [];
  for (const file of readdirSync(".github/workflows")) {
    const text = readFileSync(`.github/workflows/${file}`, "utf8");
    const { jobs } = parse(text) as { jobs: Record<string, { "runs-on"?: string; "timeout-minutes"?: number }> };
    // One that only calls another workflow has its jobs' limits.
    for (const [name, job] of Object.entries(jobs)) if (job["runs-on"] && !((job["timeout-minutes"] ?? 0) > 0)) none.push(`${file}: ${name}`);
    expect(text, file).not.toContain("playwright-core install");
  }
  expect(none).toEqual([]);
});

// A tag reads develop's cache, which every workflow run on develop can write, so
// a release installs from the registry and builds its image from nothing.
it("builds a release from no cache another workflow could have written", () => {
  type Job = { uses?: string; with?: Record<string, unknown>; steps?: { uses?: string; with?: Record<string, unknown> }[] };
  const { jobs } = parse(readFileSync(".github/workflows/release.yml", "utf8")) as { jobs: Record<string, Job> };
  let images = 0;
  for (const [name, job] of Object.entries(jobs)) {
    for (const step of job.steps ?? []) {
      expect(step.uses ?? "", name).not.toMatch(/^actions\/cache\b/);
      if (step.uses?.startsWith("actions/setup-node")) {
        expect(step.with?.["package-manager-cache"], name).toBe(false);
        expect(step.with?.cache, name).toBeUndefined();
      }
    }
    if (job.uses?.endsWith("/image.yml")) {
      images++;
      expect(job.with?.cache, name).toBe(false);
    }
  }
  expect(images).toBe(1);
  const lines = readFileSync(".github/workflows/image.yml", "utf8").split("\n").filter((l) => /^\s*cache-(from|to):/.test(l));
  expect(lines).toHaveLength(2);
  for (const line of lines) expect(line).toContain("inputs.cache && ");
});
