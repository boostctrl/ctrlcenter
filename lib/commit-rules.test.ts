import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, it, expect } from "vitest";
import { MAX_ENTRY_WORDS, changelogProblems, commitBase, problems, pullRequestProblems } from "../scripts/commit-rules.mjs";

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

// #1001: a release of fixes alone writes [Unreleased] out again from its
// entries, so the commit rules name a line it wouldn't keep, and say what to
// do, rather than a test failing on the whole file.
describe("the changelog's shape", () => {
  const changelog = (unreleased: string) => `# Changelog

## [Unreleased]
${unreleased}
## [3.7.0] - 2026-12-13

### Added

- **Old.** (#1)

- **Older, apart.** (#2)

[Unreleased]: https://github.com/boostctrl/ctrlcenter/compare/v3.7.0...HEAD
`;
  const good = changelog(`
Going back to 3.6 needs a step.

### Added

- **A clock.** It keeps
  time. (#3)
- **A calendar.** (#4)

### Fixed

- **The clock is right.** (#5)
`);

  it("passes a changelog the release scripts keep as it is, and what's released untouched", () => {
    expect(changelogProblems(good)).toEqual([]);
    // As release.sh leaves it.
    expect(changelogProblems(changelog(""))).toEqual([]);
    expect(changelogProblems(fs.readFileSync("CHANGELOG.md", "utf8"))).toEqual([]);
  });

  it("names a blank line between two entries, and says to remove it", () => {
    const apart = good.replace("time. (#3)\n", "time. (#3)\n\n");
    expect(changelogProblems(apart)).toEqual([
      "CHANGELOG.md, line 11 is a blank line between two entries. Entries under a heading sit together, with no blank line between them: remove it.",
    ]);
  });

  it("names whatever else a release wouldn't keep, by its line", () => {
    const at = (text: string) => changelogProblems(text)[0] ?? "";
    expect(at(good.replace("### Fixed\n", "### Fixed\n\n"))).toMatch(/^CHANGELOG.md, line 15 is a blank line too many/);
    expect(at(good.replace("\n### Fixed", "### Fixed"))).toMatch(/^CHANGELOG.md, line 12, "### Fixed", needs a blank line above it/);
    expect(at(good.replace("### Fixed\n\n", "### Fixed\n\nSee the Help.\n"))).toMatch(/^CHANGELOG.md, line 15, "See the Help.", isn't part of an entry/);
    expect(at(good.replace("### Fixed", "### Added"))).toMatch(/^CHANGELOG.md, line 13: a second "### Added" under \[Unreleased\]/);
    expect(at(good.replace("(#5)", "(#5)  "))).toBe("CHANGELOG.md, line 15 ends in spaces: remove them.");
    expect(at(good.replace("### Fixed", "### Removed\n\n### Fixed"))).toMatch(/^CHANGELOG.md, line 13: "### Removed" has no entries under it/);
    expect(at("# Changelog\n")).toMatch(/no \[Unreleased\]/);
    // Kept by the round trip, but read another way.
    expect(at(good.replace("(#5)\n", "(#5)\n\nGoing back needs a step.\n"))).toMatch(/^CHANGELOG.md, line 17, "Going back needs a step.", isn't part of an entry/);
    expect(at(good.replace("Going back to 3.6 needs a step.", "- **A stray.** (#6)"))).toMatch(/^CHANGELOG.md, line 5, .* is an entry above \[Unreleased\]'s first heading/);
    expect(at(good.replace("### Fixed\n\n", "### Fixed\n\n#### Small\n\n"))).toMatch(/^CHANGELOG.md, line 15, "#### Small": only "### " headings/);
  });
});

describe("an entry's length", () => {
  const withEntry = (entry: string) => `# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- **Short.** (#1)\n${entry}\n\n## [3.8.0] - 2026-12-20\n\n### Added\n\n- ${"Long, but released. ".repeat(40)}(#2)\n`;
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

  it(`passes an entry of ${MAX_ENTRY_WORDS} words, and leaves a released section alone`, () => {
    expect(changelogProblems(withEntry(`- **Fifty.** ${words(MAX_ENTRY_WORDS - 2)} (#3)`))).toEqual([]);
  });

  it("names a longer one by its first line, with how many words, across its lines", () => {
    const found = changelogProblems(withEntry(`- **Too long.** ${words(30)}\n  ${words(30)} (#3)`));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^CHANGELOG.md, line 8, "- \*\*Too long.\*\* w0 w1 .*", is an entry of 63 words\. An entry says what changed in 50 words at most/);
  });
});

// An outside pull request the app can't bring up to date on its fork is
// landed by a merge of its head, "Land #N …" (contributions skill, step 4): its own commits
// are judged together, as the pull request, not one by one.
describe("an outside pull request landed by a merge", () => {
  const script = path.resolve("scripts/commit-rules.mjs");
  const CHANGELOG = "# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- **Old.** (#1)\n\n## [3.7.0] - 2026-12-13\n";
  function repo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-landing-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "develop");
    git("config", "user.email", "dev@example.test");
    git("config", "user.name", "Dev");
    git("config", "commit.gpgsign", "false");
    fs.mkdirSync(path.join(dir, "lib"));
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), CHANGELOG);
    fs.writeFileSync(path.join(dir, "lib", "a.ts"), "export const a = 1;\n");
    git("add", "-A");
    git("commit", "-qm", "Start\n\nChangelog: none (the start)");
    const base = git("rev-parse", "HEAD");
    // Theirs: a fix with no changelog line, then the line in a commit of
    // its own, as contributors often do.
    git("checkout", "-qb", "theirs");
    fs.writeFileSync(path.join(dir, "lib", "a.ts"), "export const a = 2;\n");
    git("commit", "-qam", "fix: a is two");
    fs.writeFileSync(path.join(dir, "CHANGELOG.md"), CHANGELOG.replace("- **Old.** (#1)", "- **A is two.** (#5)\n- **Old.** (#1)"));
    git("commit", "-qam", "docs: changelog");
    git("checkout", "-q", "develop");
    const run = (message: string) => {
      git("merge", "-q", "--no-ff", "-m", message, "theirs");
      try {
        execFileSync(process.execPath, [script, `${base}..HEAD`], { cwd: dir, encoding: "utf8", stdio: "pipe" });
        return 0;
      } catch (e) {
        return (e as { status: number }).status;
      }
    };
    return { dir, run };
  }

  it("judges a landed pull request's commits together", () => {
    const { dir, run } = repo();
    try {
      expect(run("Land #7 from a contributor: a is two\n\nCloses #5")).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("still judges a plain merge's commits one by one", () => {
    const { dir, run } = repo();
    try {
      expect(run("Merge branch 'theirs'")).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses a landing whose closing keyword sits inside a sentence", () => {
    const { dir, run } = repo();
    try {
      expect(run("Land #7 from a contributor: a is two, which closes #5")).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
