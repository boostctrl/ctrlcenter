import { describe, expect, it } from "vitest";
import { branchLine, builtImage, ciLine, runsLine, scheduledLine } from "../scripts/health.mjs";
import { ciOf, lastReview, turn } from "../scripts/outside-prs.mjs";
import { checksFor } from "../scripts/check-commits.mjs";

const now = Date.parse("2026-12-25T06:00:00Z");
const run = (over: Record<string, unknown> = {}) => ({ status: "completed", conclusion: "success", event: "schedule", head_branch: "develop", html_url: "url", created_at: "2026-12-24T18:00:00Z", updated_at: "2026-12-24T18:05:00Z", ...over });

// The daily run's health step (#1115): one line a check, and LOOK on what
// needs somebody.
describe("health", () => {
  it("looks at CI that failed or never started, not at one still running", () => {
    expect(ciLine(run(), "abcdef0123").look).toBe(false);
    expect(ciLine(run({ status: "in_progress", conclusion: null }), "abcdef0123")).toMatchObject({ look: false, text: expect.stringContaining("still running") });
    expect(ciLine(run({ conclusion: "failure" }), "abcdef0123").look).toBe(true);
    expect(ciLine(null, "abcdef0123").look).toBe(true);
  });

  it("counts a nightly as built only by its image job", () => {
    expect(builtImage([{ name: "check", conclusion: "success" }, { name: "image", conclusion: "skipped" }])).toBe(false);
    expect(builtImage([{ name: "check", conclusion: "success" }, { name: "image / build (linux/amd64)", conclusion: "success" }])).toBe(true);
  });

  it("names a release that failed since the time given, and none before it", () => {
    const failed = run({ conclusion: "cancelled", head_branch: "v3.8.0" });
    expect(runsLine("Release", [run(), failed], now - 36 * 3_600_000, now)).toMatchObject({ look: true, text: expect.stringContaining("cancelled on v3.8.0") });
    expect(runsLine("Release", [run(), failed], now - 3_600_000, now).look).toBe(false);
  });

  it("looks at a scheduled workflow that's overdue, failed or never ran", () => {
    expect(scheduledLine("claims", [run()], 36, now).look).toBe(false);
    expect(scheduledLine("claims", [run({ created_at: "2026-12-23T06:00:00Z" })], 36, now)).toMatchObject({ look: true, text: expect.stringContaining("overdue") });
    expect(scheduledLine("claims", [run({ conclusion: "failure" })], 36, now).look).toBe(true);
    // A push's run isn't its schedule's.
    expect(scheduledLine("claims", [run({ event: "push" })], 36, now).look).toBe(true);
  });

  it("looks at a wip/ branch whose issue is done", () => {
    expect(branchLine("wip/12", { number: 12, state: "open" }).look).toBe(false);
    expect(branchLine("wip/12", { number: 12, state: "closed", state_reason: "completed" })).toMatchObject({ look: true, text: expect.stringContaining("hasn't taken it") });
    expect(branchLine("wip/12-names", { number: 12, state: "closed", state_reason: "completed" }).look).toBe(true);
    expect(branchLine("wip/x", null).look).toBe(true);
  });
});

describe("where an outside pull request stands (#1115)", () => {
  const day = 24 * 3_600_000;
  const review = (days: number, over = {}) => ({ ours: true, review: true, state: "CHANGES_REQUESTED", commit: "aaaaaaa1", body: "", at: now - days * day, ...over });

  it("goes by our last verdict, and says when it isn't of the head", () => {
    expect(lastReview([], "x")).toBe("not reviewed");
    expect(lastReview([review(3), review(1, { state: "COMMENTED" })], "aaaaaaa1")).toBe("changes asked for at aaaaaaa");
    expect(lastReview([review(3, { state: "APPROVED" })], "bbbbbbb2")).toBe("approved at aaaaaaa, not its head");
  });

  it("tells CI that waits to be started from CI that hasn't run", () => {
    const ci = { path: ".github/workflows/ci.yml", status: "completed", conclusion: "success", created_at: "2026-12-24T18:00:00Z" };
    expect(ciOf([ci])).toBe("success");
    expect(ciOf([{ ...ci, conclusion: "action_required" }])).toBe("waits to be started");
    expect(ciOf([])).toBe("hasn't run");
  });

  it("counts an author's wait from the changes we asked for, and a nudge doesn't start it again", () => {
    const pushed = now - 40 * day;
    expect(turn({ pushed, said: [] }, now)).toBe("ours");
    expect(turn({ pushed, said: [review(3)] }, now)).toBe("its author's, for 3 days: nudge on 2027-01-05");
    expect(turn({ pushed, said: [review(15)] }, now)).toContain("nudge NOW");
    const nudge = { ours: true, body: "Still on it?", at: now - 1 * day };
    expect(turn({ pushed, said: [review(15), nudge] }, now)).toContain("nudged, finish or close it on 2027-01-09");
    expect(turn({ pushed, said: [review(31), nudge] }, now)).toContain("NOW");
    expect(turn({ pushed: now, said: [review(3)] }, now)).toContain("ours");
    expect(turn({ pushed, said: [review(3), { ours: false, body: "done", at: now }] }, now)).toContain("ours");
  });
});

describe("what each commit of a series is checked for (#1114)", () => {
  it("skips docs, type-checks code, and builds what a neighbour could hide", () => {
    expect(checksFor([["M", "docs/RUNS.md"], ["M", ".claude/skills/land/SKILL.md"], ["M", "CHANGELOG.md"]])).toEqual({ install: false, types: false, build: false });
    expect(checksFor([["M", "lib/theme.ts"]])).toEqual({ install: false, types: true, build: false });
    expect(checksFor([["M", "lib/theme.ts"], ["D", "lib/old.ts"]]).build).toBe(true);
    expect(checksFor([["R100", "lib/a.ts", "lib/b.ts"]])).toMatchObject({ types: true, build: true });
    expect(checksFor([["M", "app/globals.css"]]).build).toBe(true);
    expect(checksFor([["M", "package.json"], ["M", "package-lock.json"]])).toEqual({ install: true, types: true, build: true });
    expect(checksFor([["A", "docs/new.md"]]).build).toBe(false);
  });

  it("builds the last whatever it changes", () => {
    expect(checksFor([["M", "CHANGELOG.md"]], true)).toEqual({ install: false, types: false, build: true });
  });
});
