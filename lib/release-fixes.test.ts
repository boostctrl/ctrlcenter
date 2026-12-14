import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { released, unreleased, withUnreleased } from "../scripts/changelog.mjs";
import { fixesOf } from "../scripts/release-fixes.mjs";

// A release of fixes alone (#853): scripts/release-fixes.mjs.
const LINKS = `[Unreleased]: https://github.com/boostctrl/ctrlcenter/compare/v3.6.0...HEAD
[3.6.0]: https://github.com/boostctrl/ctrlcenter/compare/v3.5.0...v3.6.0
`;
const changelog = (body: string) => `# Changelog

## [Unreleased]
${body}
## [3.6.0] - 2026-12-06

### Added

- **An ambient view.** (#649)

${LINKS}`;

const FEATURE = "- **Thirteen more services.** Pi-hole and\n  others. (#755)";
const BACKUPS = "- **Backups carry their date.** Saved as\n  `config-2026.json`. (#787)";
const MENU = "- **A theme's menu opens over the others.** (#845)";
const BOTH = changelog(`
### Added

${FEATURE}

### Fixed

${BACKUPS}
${MENU}
`);

describe("a changelog for fixes alone (#853)", () => {
  it("reads Unreleased's entries whole, with their headings", () => {
    expect(unreleased(BOTH).map((e) => [e.heading, e.text, e.issues])).toEqual([
      ["Added", FEATURE, [755]],
      ["Fixed", BACKUPS, [787]],
      ["Fixed", MENU, [845]],
    ]);
  });

  it("puts only the fixes on the last release, and leaves the rest on develop", () => {
    const fixes = unreleased(BOTH).filter((e) => e.heading === "Fixed");
    const to = { version: "3.6.1", prev: "3.6.0", today: "2026-12-08" };
    const section = `## [Unreleased]
KEPT
## [3.6.1] - 2026-12-08

### Fixed

${BACKUPS}
${MENU}

## [3.6.0] - 2026-12-06
`;
    const onMain = released(withUnreleased(changelog(""), fixes), fixes, to);
    expect(onMain).toContain(section.replace("KEPT\n", "\n"));
    const onDevelop = released(BOTH, fixes, to);
    expect(onDevelop).toContain(section.replace("KEPT", `\n### Added\n\n${FEATURE}\n`));
    for (const out of [onMain, onDevelop])
      expect(out).toContain(`[Unreleased]: https://github.com/boostctrl/ctrlcenter/compare/v3.6.1...HEAD
[3.6.1]: https://github.com/boostctrl/ctrlcenter/compare/v3.6.0...v3.6.1
[3.6.0]: `);
  });

  it("won't lose something in Unreleased that isn't an entry", () => {
    expect(() => released(changelog(`\n### Fixed\n\nA word about this one.\n${MENU}\n`), [], { version: "3.6.1", prev: "3.6.0", today: "" })).toThrow(/besides/);
  });

  // A note at the top, for everyone upgrading, is about the release to come:
  // it stays in Unreleased and never goes out with a patch of fixes.
  it("keeps the note above Unreleased's headings with Unreleased", () => {
    const note = "Going back to 3.6 needs a step: see [Upgrading](https://example.test/).";
    const noted = BOTH.replace("## [Unreleased]\n", `## [Unreleased]\n\n${note}\n`);
    const fixes = unreleased(noted).filter((e) => e.heading === "Fixed");
    expect(unreleased(noted)).toEqual(unreleased(BOTH));
    expect(withUnreleased(noted, unreleased(noted))).toBe(noted);
    const onDevelop = released(noted, fixes, { version: "3.6.1", prev: "3.6.0", today: "2026-12-08" });
    expect(onDevelop).toContain(`## [Unreleased]\n\n${note}\n\n### Added\n\n${FEATURE}\n\n## [3.6.1] - 2026-12-08\n\n### Fixed\n`);
    expect(onDevelop.split(note)).toHaveLength(2);
  });

  it("can move the changelog's own Unreleased without losing any of it", () => {
    const own = fs.readFileSync("CHANGELOG.md", "utf8");
    expect(withUnreleased(own, unreleased(own))).toBe(own);
  });
});

describe("the fixes in a commit (#853)", () => {
  const now = unreleased(BOTH);
  const [feature, backups, menu] = now;

  it("are the ones it added", () => {
    expect(fixesOf([feature], [feature, backups], now)).toEqual({ fixes: [backups], feature: false });
  });

  it("are as Unreleased has them now, when they've been reworded", () => {
    const first = { ...menu, text: "- **A menu opens.** (#845)", name: "A menu opens" };
    expect(fixesOf([], [first], now).fixes).toEqual([menu]);
  });

  it("aren't any that were undone, or are out already", () => {
    expect(fixesOf([], [backups], [feature, menu]).fixes).toEqual([]);
  });

  it("are told from a feature's, even in the same commit", () => {
    expect(fixesOf([], [feature], now)).toEqual({ fixes: [], feature: true });
    expect(fixesOf([], [feature, menu], now)).toEqual({ fixes: [menu], feature: true });
  });
});

describe("the release (#853)", () => {
  let dir = "";
  let repo = "";
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "a",
    GIT_AUTHOR_EMAIL: "a@example.invalid",
    GIT_COMMITTER_NAME: "a",
    GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  const exec = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const git = (...args: string[]) => exec("git", ...args);
  const script = path.resolve("scripts/release-fixes.mjs");
  const commit = (message: string, files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(repo, name), text);
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const version = (ref: string) => JSON.parse(git("show", `${ref}:package.json`)).version;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-fixes-"));
    repo = path.join(dir, "repo");
    fs.mkdirSync(repo);
    execFileSync("git", ["init", "--quiet", "--bare", path.join(dir, "origin.git")], { env });
    git("init", "--quiet", "--initial-branch=develop");
    git("remote", "add", "origin", path.join(dir, "origin.git"));
    const ok = "node -e 0";
    const pkg = { name: "app", version: "3.6.0", scripts: { lint: ok, typecheck: ok, test: ok, build: ok, smoke: ok } };
    const lock = { name: "app", version: "3.6.0", lockfileVersion: 3, requires: true, packages: { "": { name: "app", version: "3.6.0" } } };
    commit("Release 3.6.0", {
      "package.json": JSON.stringify(pkg, null, 2) + "\n",
      "package-lock.json": JSON.stringify(lock, null, 2) + "\n",
      "CHANGELOG.md": changelog(""),
      "backup.txt": "undated\n",
      "menu.txt": "behind\n",
    });
    git("tag", "v3.6.0");
    git("branch", "main");
    // A feature, a fix that stands alone, and a fix to what the feature changed.
    commit("Add services", { "CHANGELOG.md": changelog(`\n### Added\n\n${FEATURE}\n`), "menu.txt": "services, behind\n" });
    commit("Date backups", { "CHANGELOG.md": changelog(`\n### Added\n\n${FEATURE}\n\n### Fixed\n\n${BACKUPS}\n`), "backup.txt": "dated\n" });
    commit("Raise the menu", { "CHANGELOG.md": BOTH, "menu.txt": "services, in front\n" });
    commit("Date backups in the reader's zone (#787)", { "zone.txt": "theirs\n" });
    git("push", "--quiet", "origin", "develop", "main", "v3.6.0");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("says what would go out, and changes nothing", { timeout: 30_000 }, () => {
    const before = git("for-each-ref");
    const plan = exec("node", script, "--dry-run");
    expect(plan).toMatch(/3\.6\.0 -> 3\.6\.1[^]*Going out \(1\):\s+✓ Backups carry their date \(#787\)/);
    expect(plan).toMatch(/✋ \w{7} Raise the menu: it doesn't apply to v3\.6\.0/);
    expect(plan).toMatch(/Does the fix need them[^]*\? \w{7} Date backups in the reader's zone/);
    expect(git("for-each-ref")).toBe(before);
    expect(git("status", "--porcelain")).toBe("");
  });

  it("won't take a feature along", { timeout: 30_000 }, () => {
    expect(() => exec("node", script, "--dry-run", "--with", git("rev-parse", "HEAD~3"))).toThrow(/adds a feature/);
  });

  it("leaves everything alone when it can't go ahead", { timeout: 60_000 }, () => {
    const before = git("for-each-ref");
    fs.writeFileSync(path.join(repo, "notes.txt"), "half-written");
    expect(() => exec("node", script)).toThrow(/isn't clean/);
    fs.rmSync(path.join(repo, "notes.txt"));
    const feature = git("rev-parse", "HEAD~3");
    expect(() => exec("node", script, "--without", "nonsense", "--with", feature)).toThrow(/no commit nonsense/);
    expect(git("for-each-ref")).toBe(before);
    expect(git("status", "--porcelain")).toBe("");
    expect(git("worktree", "list").split("\n")).toHaveLength(1);
  });

  it("goes out on main, and develop takes it in", { timeout: 60_000 }, () => {
    const develop = git("rev-parse", "HEAD");
    exec("node", script);

    // main: the last release and the fix, and not the feature.
    expect(git("log", "--format=%s", "v3.6.0..v3.6.1")).toBe("Release 3.6.1\nDate backups");
    expect(git("show", "v3.6.1:backup.txt")).toBe("dated");
    expect(git("show", "v3.6.1:menu.txt")).toBe("behind");
    expect(git("show", "v3.6.1:CHANGELOG.md")).not.toContain("services");
    expect(version("v3.6.1")).toBe("3.6.1");

    // develop: its own code, with the release behind it.
    expect(git("diff", "--name-only", develop, "HEAD").split("\n")).toEqual(["CHANGELOG.md", "package-lock.json", "package.json"]);
    expect(version("HEAD")).toBe("3.6.1");
    expect(unreleased(git("show", "HEAD:CHANGELOG.md") + "\n").map((e) => e.text)).toEqual([FEATURE, MENU]);
    git("merge-base", "--is-ancestor", "v3.6.1", "HEAD");
    expect(git("status", "--porcelain")).toBe("");
    expect(git("worktree", "list").split("\n")).toHaveLength(1);

    // Pushed, and the weekly release still counts from 3.6.0.
    expect(git("ls-remote", "origin", "refs/heads/main", "refs/tags/v3.6.1").match(/^\w+/gm)).toEqual(Array(2).fill(git("rev-parse", "v3.6.1")));
    expect(git("rev-parse", "origin/develop")).toBe(git("rev-parse", "HEAD"));
    expect(git("describe", "--first-parent", "--tags", "--abbrev=0")).toBe("v3.6.0");
  });

  it("goes out again, with only the fixes since", { timeout: 60_000 }, () => {
    // The one that didn't apply, redone by hand on the last release.
    git("checkout", "--quiet", "-b", "by-hand", "v3.6.1");
    const byHand = commit("Raise the menu", { "menu.txt": "in front\n", "CHANGELOG.md": withUnreleased(git("show", "HEAD:CHANGELOG.md") + "\n", unreleased(BOTH).slice(2)) });
    git("checkout", "--quiet", "develop");
    exec("node", script, "--with", byHand);
    expect(git("show", "v3.6.2:menu.txt")).toBe("in front");
    expect(git("show", "HEAD:menu.txt")).toBe("services, in front");
    expect(unreleased(git("show", "HEAD:CHANGELOG.md") + "\n").map((e) => e.text)).toEqual([FEATURE]);

    // Nothing's left to send, and what went isn't sent again.
    expect(() => exec("node", script, "--dry-run")).toThrow(/no fixes to release/);
  });
});
