import { describe, it, expect } from "vitest";
import { commitBase, problems, pullRequestProblems } from "../scripts/commit-rules.mjs";

const feature = [{ name: "Wall clocks", issues: [1] }];
const app = ["components/Clock.tsx", "CHANGELOG.md"];

describe("the commit rules", () => {
  it("ask for a changelog entry with a change to the app (#809)", () => {
    expect(problems("Add a clock", ["components/Clock.tsx"])).toHaveLength(1);
    expect(problems("Tidy a clock\n\nChangelog: none (a refactor)", ["components/Clock.tsx"])).toEqual([]);
    expect(problems("Test a clock", ["components/Clock.test.tsx"])).toEqual([]);
  });

  it("ask for documentation with a new or changed feature (#856)", () => {
    expect(problems("Add a clock", app, feature)).toEqual([expect.stringContaining('"Wall clocks"')]);
    expect(problems("Add a clock", [...app, "app/help/topics/admin-content.tsx"], feature)).toEqual([]);
    expect(problems("Add a clock", [...app, "site/src/content/docs/reference/config.md"], feature)).toEqual([]);
    expect(problems("Add a clock\n\nDocs: none (it explains itself)", app, feature)).toEqual([]);
    // A test of the Help isn't the Help.
    expect(problems("Add a clock", [...app, "app/help/help.test.tsx"], feature)).toHaveLength(1);
  });

  it("don't ask for it with a fix, or with no change to the app", () => {
    expect(problems("Fix a clock", app)).toEqual([]);
    expect(problems("Reword the changelog", ["CHANGELOG.md"], feature)).toEqual([]);
  });

  it("want a closing keyword for each issue", () => {
    expect(problems("Fix\n\nCloses #12, #34", [])).toHaveLength(1);
    expect(problems("Fix\n\nCloses #12, Closes #34", [])).toEqual([]);
  });

  it("refuse a closing keyword in a sentence, which GitHub acts on all the same (#1006)", () => {
    expect(problems("Settle it\n\nThis waits until after #991 fixed #978.", [])).toEqual([expect.stringContaining('"fixed #978" closes #978')]);
    expect(problems("Fix\n\nCloses #12", [])).toEqual([]);
    expect(problems("Fix\n\n- Fixes: #12\nResolves #3 and Closes #4", [])).toEqual([]);
    expect(problems("Fix #12: the clock", [])).toEqual([]);
    expect(problems("Fix\n\nRefs #847, Closes #849", [])).toEqual([]);
    // Reworded, or with no issue after it, it's just words.
    expect(problems("Settle it\n\nThe fix in #991 closes it, and the prefix #3 stays.", [])).toEqual([]);
  });
});

// #1017: a pull request is squash-merged with a message we write, so it's
// judged by what it lands, not by each of its commits.
describe("the commit rules on a pull request", () => {
  const pr = (o: Parameters<typeof pullRequestProblems>[0]) => pullRequestProblems({ title: "Add a clock", ...o });

  it("take the whole change: a changelog line in a later commit counts", () => {
    expect(pr({ commits: ["Add a clock", "Add the changelog line"], files: app })).toEqual([]);
    expect(pr({ commits: ["Add a clock"], files: ["components/Clock.tsx"] })).toHaveLength(1);
  });

  it("take a trailer from the description or any of its commits", () => {
    const files = ["components/Clock.tsx"];
    expect(pr({ body: "Tidies the clock.\n\nChangelog: none (a refactor)", files })).toEqual([]);
    expect(pr({ commits: ["Tidy a clock\n\nChangelog: none (a refactor)", "Tidy it more"], files })).toEqual([]);
    expect(pr({ commits: ["Add a clock"], files: app, added: feature })).toEqual([expect.stringContaining('"Wall clocks"')]);
    expect(pr({ body: "Docs: none (it explains itself)", files: app, added: feature })).toEqual([]);
  });

  it("read the template's checklist as a checklist, not as a trailer", () => {
    const body = "- [x] A line under `## [Unreleased]` in `CHANGELOG.md`, or a `Changelog: none (…)` line in the commit message saying why not";
    expect(pr({ body, files: ["components/Clock.tsx"] })).toHaveLength(1);
  });

  it("check closing keywords where GitHub reads them at the merge: the title and description", () => {
    expect(pr({ body: "Closes #12, #34", files: [] })).toHaveLength(1);
    expect(pr({ title: "Fix #12, #34", files: [] })).toHaveLength(1);
    expect(pr({ body: "Closes #12, Closes #34", files: [] })).toEqual([]);
    expect(pr({ body: "It builds on #3, which fixes #12.", files: [] })).toHaveLength(1);
    // A commit's own message doesn't land: we write the squash's.
    expect(pr({ commits: ["Fix\n\nCloses #12, #34"], files: [] })).toEqual([]);
  });
});

// #1086: an amend is judged by the whole commit it makes, not by what's
// staged alone.
describe("what the hook compares a commit with", () => {
  it("is HEAD for a new commit", () => {
    expect(commitBase("git commit -m Fix")).toBe("HEAD");
    expect(commitBase("git commit -C HEAD")).toBe("HEAD");
    expect(commitBase("")).toBe("HEAD");
  });
  it("is the commit before for an amend, or nothing when it's the first", () => {
    expect(commitBase("git -c user.name=t commit -q --amend --no-edit")).toBe("HEAD~1");
    expect(commitBase("git commit --amend", () => false)).toBe("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
    expect(commitBase("git commit --amend-ish")).toBe("HEAD");
  });
});
