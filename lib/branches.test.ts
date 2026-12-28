import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { counterparts, gateVerdict, issueOf, wipVerdict } from "../scripts/branches.mjs";

// The Branches workflow (scripts/branches.mjs) deletes a run's branch once
// its work has landed, and nothing else.
describe("a gate/ branch whose change has landed (#1388)", () => {
  let dir: string;
  let clock = 1_800_000_000;
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      // Not the machine's settings (a signing key, hooks), and a minute
      // between commits, as the script goes by which came later.
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_COMMITTER_DATE: `${(clock += 60)} +0000`, GIT_AUTHOR_DATE: `${clock} +0000` },
    }).trim();
  const commit = (subject: string, files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    git("add", "-A");
    git("commit", "-q", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  // A gate/ branch off develop as it is now, and back to develop.
  const gate = (name: string, build: () => string) => {
    git("checkout", "-q", "-b", `gate/${name}`, "develop");
    const sha = build();
    git("checkout", "-q", "develop");
    return sha;
  };
  const verdict = (sha: string) => gateVerdict(sha, counterparts(sha, "develop", dir));

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "branches-"));
    git("init", "-q", "-b", "develop");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    commit("Start", { a: "1\n", log: "start\n" });
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("goes when develop has its very commit", () => {
    const sha = gate("same", () => commit("Add b", { b: "1\n" }));
    git("merge", "-q", "--ff-only", sha);
    expect(verdict(sha)).toEqual({ gone: true, why: `develop has ${sha.slice(0, 7)}` });
  });

  it("goes when it was rebased before landing, naming where each commit is", () => {
    const sha = gate("rebased", () => {
      commit("Add c", { c: "1\n" });
      return commit("Add d", { d: "1\n" });
    });
    commit("Something else first", { e: "1\n" });
    git("cherry-pick", "gate/rebased~1", "gate/rebased");
    const landed = git("rev-parse", "HEAD");
    const { gone, why } = verdict(sha);
    expect(gone).toBe(true);
    expect(why).toContain(`${landed.slice(0, 7)} for ${sha.slice(0, 7)} (the same patch)`);
  });

  it("goes when its commit landed reworked: amended, or closing the same issue", () => {
    const sha = gate("amended", () => commit("Say it in the log", { log: "first try\n" }));
    git("cherry-pick", sha);
    fs.writeFileSync(path.join(dir, "log"), "what landed\n");
    git("commit", "-q", "-a", "--amend", "--no-edit");
    const landed = git("rev-parse", "HEAD");
    expect(verdict(sha)).toEqual({ gone: true, why: `develop has it as ${landed.slice(0, 7)} for ${sha.slice(0, 7)} (reworked)` });

    const again = gate("rewritten", () => commit("Say more\n\nCloses #12", { log: "one way\n" }));
    commit("Say more\n\nAnother way.\n\nCloses #12", { log: "another\n" });
    expect(verdict(again).gone).toBe(true);
  });

  // Its only copy would go with the branch.
  it("stays when a later commit only shares its subject", () => {
    const sha = gate("red", () => commit("Fix the smoke", { smoke: "one\n" }));
    commit("Fix the smoke", { smoke: "two\n" });
    expect(verdict(sha).gone).toBe(false);
  });

  it("stays while any commit on it hasn't landed", () => {
    const sha = gate("half", () => {
      commit("Add f", { f: "1\n" });
      return commit("Add g", { g: "1\n" });
    });
    git("cherry-pick", "gate/half~1");
    expect(verdict(sha)).toEqual({ gone: false, why: `develop doesn't have ${sha.slice(0, 7)} "Add g"` });
  });

  it("stays when develop's commit of the same subject came first, or stands for another", () => {
    commit("Tidy up", { h: "1\n" });
    const again = gate("again", () => commit("Tidy up", { i: "1\n" }));
    commit("Move on", { j: "1\n" });
    expect(verdict(again).gone).toBe(false);

    const twice = gate("twice", () => {
      commit("Fix it\n\nCloses #13", { k: "1\n" });
      return commit("Fix it\n\nCloses #13", { k: "2\n" });
    });
    commit("Fix it\n\nCloses #13", { k: "3\n" });
    expect(verdict(twice).gone).toBe(false);
  });
});

describe("a wip/ branch whose issue is done", () => {
  it("is named for the number at its start, words after it or not (#1388)", () => {
    expect(issueOf("wip/1094")).toBe(1094);
    expect(issueOf("wip/1094-theme-names")).toBe(1094);
    // Not an issue's number.
    for (const name of ["wip/3.10-plan", "wip/2026-12-27", "wip/theme-names", "wip/", "gate/1094"]) expect(issueOf(name)).toBeNull();
  });

  it("goes once the issue is closed as completed and no open pull request uses it", () => {
    const done = { number: 12, state: "closed", state_reason: "completed", closed_at: "2026-12-20T12:00:00Z" };
    const before = "2026-12-20T11:00:00Z";
    expect(wipVerdict(done, 0, before)).toEqual({ gone: true, why: "#12 is closed as completed" });
    expect(wipVerdict(done, 1, before)).toEqual({ gone: false, why: "#12 is closed as completed, with 1 open pull request" });
    expect(wipVerdict({ number: 12, state: "open", state_reason: null }, 0, before)).toEqual({ gone: false, why: "#12 is open" });
    expect(wipVerdict({ ...done, state_reason: "not_planned" }, 0, before).gone).toBe(false);
    expect(wipVerdict(null).gone).toBe(false);
    // wip/3-way-merge, begun long after #3 closed.
    expect(wipVerdict(done, 0, "2026-12-27T09:00:00Z")).toEqual({ gone: false, why: "its last commit came after #12 closed" });
  });
});
