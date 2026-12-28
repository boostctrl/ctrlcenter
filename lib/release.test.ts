import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fold } from "../scripts/changelog.mjs";
import { migrates, needsCandidate, plan, planned, unmentioned, unreviewed } from "../scripts/release-checks.mjs";

// Every character a regular expression treats as its own, backslashes too.
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Each week's release, cut from the plan in DIRECTION.md (#1010):
// scripts/release.sh, with scripts/changelog.mjs and release-checks.mjs.
const URL = "https://github.com/boostctrl/ctrlcenter/compare";

describe("a final's changelog, its candidates folded back in (#1010)", () => {
  const OLDER = `## [3.6.0] - 2026-12-06

### Added

- **Old.** (#9)

`;
  const LINKS = `[Unreleased]: ${URL}/v3.7.0-rc.2...HEAD
[3.7.0-rc.2]: ${URL}/v3.7.0-rc.1...v3.7.0-rc.2
[3.7.0-rc.1]: ${URL}/v3.6.0...v3.7.0-rc.1
[3.6.0]: ${URL}/v3.5.1...v3.6.0
`;
  const RC2 = `## [3.7.0-rc.2] - 2026-12-12

### Changed

- **B changed.** (#3)

### Fixed

- **B fixed.** (#4)

`;
  const RC1 = `## [3.7.0-rc.1] - 2026-12-11

Going back to 3.6 needs a step.

### Added

- **A added.** It does
  things. (#1)

### Fixed

- **A fixed.** (#2)

`;
  const changelog = `# Changelog

## [Unreleased]

### Fixed

- **C fixed.** (#5)

${RC2}${RC1}${OLDER}${LINKS}`;

  it("takes the candidates' notes and entries, oldest first under each heading, and Unreleased's after", () => {
    expect(fold(changelog, "3.7.0")).toBe(`# Changelog

## [Unreleased]

Going back to 3.6 needs a step.

### Added

- **A added.** It does
  things. (#1)

### Changed

- **B changed.** (#3)

### Fixed

- **A fixed.** (#2)
- **B fixed.** (#4)
- **C fixed.** (#5)

${OLDER}[Unreleased]: ${URL}/v3.6.0...HEAD
[3.6.0]: ${URL}/v3.5.1...v3.6.0
`);
  });

  it("leaves a changelog without them as it is", () => {
    expect(fold(changelog, "3.8.0")).toBe(changelog);
    const after = fold(changelog, "3.7.0");
    expect(fold(after, "3.7.0")).toBe(after);
  });

  it("may move a blank line, but won't lose a word", () => {
    const apart = changelog.replace("- **B changed.** (#3)\n", "- **B changed.** (#3)\n\n");
    expect(fold(apart, "3.7.0")).toBe(fold(changelog, "3.7.0"));
    expect(() => fold(changelog.replace("### Added\n\n", "### Added\n\nA word.\n"), "3.7.0")).toThrow(/\[3\.7\.0-rc\.1\] has something in it besides/);
    expect(() => fold(changelog.replace(/^\[3\.7\.0-rc\.1\]: .*\n/m, ""), "3.7.0")).toThrow(/no compare link for 3\.7\.0-rc\.1/);
  });
});

describe("what a security review hasn't read (#1280)", () => {
  it("leaves out docs, tests, the skills and a release's own commit", () => {
    const log = "\0Fix the clock\n\nlib/clock.ts\nlib/clock.test.ts\nCHANGELOG.md\n\0Release 3.10.0-rc.1\n\npackage.json\nCHANGELOG.md\n\0Plan a week\n\ndocs/DIRECTION.md\n.claude/skills/land/SKILL.md\nsite/src/content/docs/index.mdx\n\0Bump zod\n\npackage.json\npackage-lock.json\n\0Set the clock\n\nlib/clock.ts\n.github/workflows/ci.yml";
    expect(unreviewed(log)).toEqual([".github/workflows/ci.yml", "lib/clock.ts", "package-lock.json", "package.json"]);
    expect(unreviewed("")).toEqual([]);
  });

  it("reads a release's commit that changes more than the version files (#1471)", () => {
    const release = (...files: string[]) => `\0Release 3.10.0\n\n${files.join("\n")}`;
    expect(unreviewed(release("CHANGELOG.md", "package.json", "package-lock.json"))).toEqual([]);
    expect(unreviewed(release("CHANGELOG.md", "package.json", "lib/auth.ts"))).toEqual(["lib/auth.ts", "package.json"]);
  });

  it("reads what runs under .claude/ and site/, and leaves out only their text (#1471)", () => {
    const log = "\0Change the runs\n\n.claude/settings.json\n.claude/hooks/session-start.sh\n.claude/skills/persona-audit/browse.mjs\n.claude/skills/land/SKILL.md\nsite/package-lock.json\nsite/scripts/generate.mjs\nsite/src/components/Head.astro\nsite/src/content/docs/index.mdx\nsite/src/content/docs/guide/backup.md";
    expect(unreviewed(log)).toEqual([
      ".claude/hooks/session-start.sh",
      ".claude/settings.json",
      ".claude/skills/persona-audit/browse.mjs",
      "site/package-lock.json",
      "site/scripts/generate.mjs",
      "site/src/components/Head.astro",
    ]);
  });
});

describe("the plan in DIRECTION.md (#1010)", () => {
  const DIRECTION = `# Where it's going

| Week of | Release | What's in it |
| --- | --- | --- |
| Dec 7 | 3.6.0 (out December 6); candidate 3.7.0-rc.1, Sun Dec 13 (out); final 3.7.0, Sun Dec 13, by hand (out) | **Integrations.** |
| Dec 14 | final 3.7.1, Wed Dec 16, by hand, fixes alone (\`scripts/release-fixes.mjs\`); final 3.8.0, Sun Dec 20 | The long tail. |
| Dec 21 | hold 3.9.0, Sun Dec 27 | Theming. |
| Dec 28 | candidate 3.10.0-rc.1, Sun Jan 3; final 3.10.0, Tue Jan 5; final 3.10.1, Sat Jan 5 | The rest. |
`;
  const at = (time: string) => Date.parse(time);
  const releases = plan(DIRECTION, at("2026-12-14T12:00:00-05:00"));
  const verdict = (version: string, time: string) => planned(releases, version, at(time));

  it("reads each release's kind, version and day, and what's said of it", () => {
    expect(releases.map((r) => [r.kind, r.version, r.day, r.byHand, r.out])).toEqual([
      ["candidate", "3.7.0-rc.1", "2026-12-13", false, true],
      ["final", "3.7.0", "2026-12-13", true, true],
      ["final", "3.7.1", "2026-12-16", true, false],
      ["final", "3.8.0", "2026-12-20", false, false],
      ["hold", "3.9.0", "2026-12-27", false, false],
      ["candidate", "3.10.0-rc.1", "2027-01-03", false, false],
      // January 5, 2027 is a Tuesday: a Saturday January 5 is no day of it.
      ["final", "3.10.0", "2027-01-05", false, false],
    ]);
  });

  it("carries its week's theme, which names the milestone until the release (2026-12-26)", () => {
    expect(releases.map((r) => r.theme)).toEqual(["Integrations", "Integrations", "", "", "", "", ""]);
  });

  it("goes for the release it plans that day in New York", () => {
    expect(verdict("3.8.0", "2026-12-20T10:23:00-05:00")).toEqual({ go: true, why: '"final 3.8.0, Sun Dec 20"' });
    // Late on the Sunday in New York is already Monday in UTC.
    expect(verdict("3.8.0", "2026-12-21T03:00:00Z").go).toBe(true);
    expect(verdict("3.10.0-rc.1", "2027-01-03T10:23:00-05:00").go).toBe(true);
  });

  it("goes for nothing else", () => {
    expect(verdict("3.8.0", "2026-12-19T10:23:00-05:00")).toEqual({ go: false, why: "it plans no release that day" });
    expect(verdict("3.7.1", "2026-12-16T10:23:00-05:00").why).toMatch(/: the maintainer cuts it$/);
    expect(verdict("3.9.0", "2026-12-27T10:23:00-05:00").why).toBe('it holds: "hold 3.9.0, Sun Dec 27"');
    expect(verdict("3.7.0", "2026-12-13T10:23:00-05:00").why).toMatch(/is out already$/);
    expect(verdict("3.10.0", "2027-01-03T10:23:00-05:00").why).toBe('it plans "candidate 3.10.0-rc.1, Sun Jan 3", not 3.10.0');
    expect(verdict("3.8.0-rc.1", "2026-12-20T10:23:00-05:00").go).toBe(false);
  });
});

describe("a candidate first (#1010)", () => {
  const steps = (...runs: string[]) =>
    `export const MIGRATIONS: readonly MigrationStep[] = [\n${runs.map((r) => `  // Says run: notThis.\n  { to: 3, appliesTo: (v) => v <= 3, run: ${r} },`).join("\n")}\n];\n`;
  const config = (runs: string[], schema = 3) => ({ migrate: steps(...runs), schema: `export const CONFIG_SCHEMA_VERSION = ${schema};\n` });

  it("knows a release that migrates the config", () => {
    expect(migrates(config(["a", "b"]), config(["a", "b"]))).toEqual([]);
    expect(migrates(config(["a", "b"]), config(["a", "b", "adoptLegacyWebhooks"]))).toEqual(["adoptLegacyWebhooks"]);
    expect(migrates(config(["a"]), config(["a"], 4))).toEqual(["schema 3 to 4"]);
    // A step written in place, with its own braces.
    expect(migrates(config(["a"]), config(["a", "(raw) => { return dropOldKey(raw); }"]))).toEqual([
      "{ to: 3, appliesTo: (v) => v <= 3, run: (raw) => { return dropOldKey(raw); } }",
    ]);
    // The config's own, as lib/config-migrate.ts has them.
    const own = { migrate: fs.readFileSync("lib/config-migrate.ts", "utf8"), schema: fs.readFileSync("lib/schema/config.ts", "utf8") };
    expect(migrates(config([], 0), own)).toEqual(expect.arrayContaining(["migrateV2toV3", "adoptLegacyWebhooks", "schema 0 to 3"]));
  });

  it("is needed when going back needs a step, the config migrates, or the plan has one", () => {
    expect(needsCandidate({})).toEqual([]);
    expect(needsCandidate({ note: "Before going back to 3.6 from here, see Upgrading." })).toEqual([expect.stringMatching(/^its notes start with a word for whoever goes back/)]);
    expect(needsCandidate({ migrations: ["adoptLegacyWebhooks"] })).toEqual([expect.stringMatching(/migrates the config: adoptLegacyWebhooks/)]);
    expect(needsCandidate({ planned: ["candidate 3.8.0-rc.1, Sun Dec 20"] })).toEqual(['the plan has one: "candidate 3.8.0-rc.1, Sun Dec 20"']);
  });
});

describe("issues closed since the last release (#810)", () => {
  it("are listed when a commit's closing keyword names one the changelog doesn't", () => {
    const commits = [
      { sha: "a1", subject: "Raise the menu", message: "Raise the menu\n\nCloses #845" },
      { sha: "b2", subject: "Steady a test", message: "Steady a test\n\nFixes #901, Closes #902" },
      { sha: "c3", subject: "Steady it again", message: "Steady it again\n\nCloses #901" },
      { sha: "d4", subject: "Mention one", message: "Mention one: #903 and #904\n\nRefs #904" },
    ];
    const changelog = "## [Unreleased]\n\n### Fixed\n\n- **The menu opens over the others.** (#845)\n";
    expect(unmentioned(commits, changelog).map((m) => [m.issue, m.sha])).toEqual([
      [901, "b2"],
      [902, "b2"],
    ]);
  });
});

describe("release.sh (#1010, #810)", () => {
  let dir = "";
  let repo = "";
  let env: NodeJS.ProcessEnv = { ...process.env };
  const exec = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const git = (...args: string[]) => exec("git", ...args);
  // Without a terminal, as the release run has it.
  const release = (...args: string[]) => exec("bash", "scripts/release.sh", ...args);
  const commit = (message: string, files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
      fs.writeFileSync(path.join(repo, name), text);
    }
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
    git("push", "--quiet", "origin", "develop");
  };
  // Today in New York, as DIRECTION.md writes a day: "Mon Dec 14".
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).formatToParts(new Date()).map((p) => [p.type, p.value])
  );
  const today = `${parts.weekday} ${parts.month} ${parts.day}`;
  const direction = (releases: string) => `# Where it's going\n\n| Week of | Release | What's in it |\n| --- | --- | --- |\n| This week | ${releases} | Things. |\n`;
  const BACKUPS = "- **Backups carry their date.** (#787)";
  const MENU = "- **A theme's menu opens over the others.** (#845)";
  const NOTE = "Before going back to 3.6 from here, see Upgrading.";
  const changelog = (unreleased: string, rest = "", links = `[Unreleased]: ${URL}/v3.6.0...HEAD\n`) =>
    `# Changelog\n\n## [Unreleased]\n${unreleased}\n${rest}## [3.6.0] - 2026-12-06\n\n### Added\n\n- **An ambient view.** (#649)\n\n${links}[3.6.0]: ${URL}/v3.5.0...v3.6.0\n`;
  const read = (ref: string, file: string) => git("show", `${ref}:${file}`);
  // A security review has read develop as it is (#1280).
  const reviewed = () => {
    git("push", "--quiet", "origin", "HEAD:refs/heads/security-reviewed");
    git("fetch", "--quiet", "origin");
  };
  const atOrigin = () => git("ls-remote", "origin");
  // Where develop, main and a tag are at origin.
  const out = (tag: string) => ["refs/heads/develop", "refs/heads/main", `refs/tags/${tag}`].map((ref) => git("ls-remote", "origin", ref).split(/\s/)[0]);

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-"));
    repo = path.join(dir, "repo");
    const bin = path.join(dir, "bin");
    fs.mkdirSync(repo);
    fs.mkdirSync(bin);
    // GitHub can't be asked here: CI's state is unknown, so the gate runs,
    // and it's stubbed below.
    fs.writeFileSync(path.join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    env = {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_NAME: "a",
      GIT_AUTHOR_EMAIL: "a@example.invalid",
      GIT_COMMITTER_NAME: "a",
      GIT_COMMITTER_EMAIL: "a@example.invalid",
    };
    execFileSync("git", ["init", "--quiet", "--bare", path.join(dir, "origin.git")], { env });
    git("init", "--quiet", "--initial-branch=develop");
    git("remote", "add", "origin", path.join(dir, "origin.git"));
    const ok = "node -e 0";
    const pkg = { name: "app", version: "3.6.0", scripts: { lint: ok, typecheck: ok, test: ok, build: ok, smoke: ok } };
    const lock = { name: "app", version: "3.6.0", lockfileVersion: 3, requires: true, packages: { "": { name: "app", version: "3.6.0" } } };
    const scripts = Object.fromEntries(
      ["release.sh", "release-checks.mjs", "changelog.mjs", "commit-rules.mjs"].map((f) => [`scripts/${f}`, fs.readFileSync(path.resolve("scripts", f), "utf8")])
    );
    for (const [name, text] of Object.entries({
      ...scripts,
      "package.json": JSON.stringify(pkg, null, 2) + "\n",
      "package-lock.json": JSON.stringify(lock, null, 2) + "\n",
      "CHANGELOG.md": changelog(""),
      "docs/DIRECTION.md": direction("final 3.6.0, Sun Dec 6 (out)"),
    })) {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
      fs.writeFileSync(path.join(repo, name), text);
    }
    git("add", "--all");
    git("commit", "--quiet", "-m", "Release 3.6.0");
    git("tag", "v3.6.0");
    git("branch", "main");
    git("push", "--quiet", "origin", "develop", "main", "v3.6.0");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("cuts the candidate the plan has for today, and pushes it whole", { timeout: 60_000 }, () => {
    commit("Date backups", { "CHANGELOG.md": changelog(`\n${NOTE}\n\n### Fixed\n\n${BACKUPS}\n`), "docs/DIRECTION.md": direction(`candidate 3.7.0-rc.1, ${today}`) });
    release("3.7.0-rc.1");
    expect(git("log", "-1", "--format=%s", "v3.7.0-rc.1")).toBe("Release 3.7.0-rc.1");
    expect(out("v3.7.0-rc.1")).toEqual(Array(3).fill(git("rev-parse", "v3.7.0-rc.1")));
  });

  it("won't push without a terminal what the plan doesn't have it cut, and changes nothing", { timeout: 60_000 }, () => {
    commit("Steady a test\n\nCloses #901", { "test.txt": "steady\n" });
    commit("Raise the menu\n\nCloses #845", {
      "CHANGELOG.md": read("HEAD", "CHANGELOG.md").replace("## [Unreleased]\n", `## [Unreleased]\n\n### Fixed\n\n${MENU}\n`),
      "docs/DIRECTION.md": direction(`candidate 3.7.0-rc.1, ${today} (out); final 3.7.0, ${today}, by hand`),
    });
    // Nothing goes out that no security review has read (#1280).
    git("push", "--quiet", "origin", "HEAD~1:refs/heads/security-reviewed");
    commit("Read the dates", { "lib/dates.ts": "export {};\n" });
    expect(() => release("3.7.0", "--dry-run")).toThrow(/Not ready to release/);
    reviewed();
    const [before, there] = [git("for-each-ref"), atOrigin()];
    expect(() => release("3.7.0")).toThrow(/"final 3\.7\.0, \w+ \w+ \d+, by hand": the maintainer cuts it\. Without a terminal it pushes only/);
    // The dry run says so, and goes on.
    expect(release("3.7.0", "--dry-run")).toMatch(/: the maintainer cuts it\.\n {2}✋ So it won't push this\. Without a terminal it pushes only what DIRECTION\.md plans for today/);
    // --no-push asks nothing of the plan.
    const plan = release("3.7.0", "--dry-run", "--no-push");
    expect(plan).toContain("(with its candidates' sections folded into it: 3.7.0-rc.1)");
    expect(plan).toContain("Its candidate went out first: v3.7.0-rc.1.");
    // What the notes might have missed (#810).
    expect(plan).toMatch(/Issues closed since v3\.6\.0 that the changelog doesn't name \(1\)[^]*#901 {2}\w{7} Steady a test {2}\(no change to the app\)/);
    expect([git("for-each-ref"), atOrigin(), git("status", "--porcelain")]).toEqual([before, there, ""]);
  });

  it("folds the candidate into its final, and pushes all of it or none", { timeout: 60_000 }, () => {
    commit("Plan 3.7.0 for today", { "docs/DIRECTION.md": direction(`candidate 3.7.0-rc.1, ${today} (out); final 3.7.0, ${today}`) });
    // GitHub refuses main: nothing goes out, not develop, not the tag.
    const hook = path.join(dir, "origin.git", "hooks", "update");
    fs.writeFileSync(hook, '#!/bin/sh\n[ "$1" != refs/heads/main ]\n', { mode: 0o755 });
    const there = atOrigin();
    expect(() => release("3.7.0")).toThrow();
    expect(atOrigin()).toBe(there);
    fs.rmSync(hook);
    git("push", "--quiet", "--atomic", "origin", "develop", "main", "v3.7.0");

    const notes = read("v3.7.0", "CHANGELOG.md");
    expect(notes).toMatch(new RegExp(`^## \\[Unreleased\\]\\n\\n## \\[3\\.7\\.0\\] - \\d{4}-\\d\\d-\\d\\d\\n\\n${NOTE}\\n\\n### Fixed\\n\\n${escapeRegExp(BACKUPS)}\\n${escapeRegExp(MENU)}\\n\\n## \\[3\\.6\\.0\\]`, "m"));
    expect(notes).not.toContain("3.7.0-rc.1");
    expect(notes).toContain(`[Unreleased]: ${URL}/v3.7.0...HEAD\n[3.7.0]: ${URL}/v3.6.0...v3.7.0\n[3.6.0]: `);
    expect(out("v3.7.0")).toEqual(Array(3).fill(git("rev-parse", "v3.7.0")));
  });
});
