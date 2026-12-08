#!/usr/bin/env node
// Release the fixes that are ready, without the week's features (#853): the
// last release plus every fix since, as the next patch. For a fix that can't
// wait for Sunday.
//
//   node scripts/release-fixes.mjs [--dry-run] [--no-push] [--with <commit>] [--without <commit>]
//
// A fix is a commit whose changelog entries are all under Fixed or Security,
// and are still in Unreleased. Each is copied onto the last release, in a
// folder of its own; one that doesn't apply there, or that came with a
// feature, is left out, and the plan says so. The quality gate runs on the
// result, which becomes "Release X.Y.Z" on `main`, tagged. `develop` then takes
// that in: none of its code changes, but the entries move to the new version
// in its changelog, and `main` stays behind it for Sunday's release. The tag's
// push starts the Release workflow, as ever.
//
//   --dry-run           say what would go out and what wouldn't; change nothing
//   --no-push           do everything but push
//   --with <commit>     copy this one too: something a fix needs, or a fix
//                       redone by hand on the last release (repeatable)
//   --without <commit>  leave this one out (repeatable)
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { isApp } from "./commit-rules.mjs";
import { nameOf } from "./release-checks.mjs";

const REPO_URL = "https://github.com/boostctrl/ctrlcenter";
const FIXES = ["Fixed", "Security"];
const GATE = [["ci"], ["run", "lint"], ["run", "typecheck"], ["test"], ["run", "build"], ["run", "smoke"]];

// --- The changelog -----------------------------------------------------------

const START = "## [Unreleased]\n";

// The changelog around what's in Unreleased.
function split(changelog) {
  const from = changelog.indexOf(START);
  if (from < 0) throw new Error("CHANGELOG.md has no [Unreleased] section.");
  const body = from + START.length;
  const to = changelog.indexOf("\n## ", body - 1) + 1;
  if (to === 0) throw new Error("CHANGELOG.md has nothing after [Unreleased].");
  return { head: changelog.slice(0, body), body: changelog.slice(body, to), rest: changelog.slice(to) };
}

// Unreleased's entries, each under its heading, word for word.
export function unreleased(changelog) {
  const entries = [];
  let heading = "";
  let lines = null;
  for (const line of split(changelog).body.split("\n")) {
    if (line.startsWith("### ")) {
      heading = line.slice(4).trim();
      lines = null;
    } else if (line.startsWith("- ")) entries.push({ heading, lines: (lines = [line]) });
    else lines?.push(line);
  }
  return entries.map(({ heading, lines }) => {
    const text = lines.join("\n").trimEnd();
    const flat = text.slice(2).replace(/\s+/g, " ");
    return { heading, text, name: nameOf(flat), issues: [...flat.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])) };
  });
}

function render(entries) {
  const headings = [...new Set(entries.map((e) => e.heading))];
  return headings.map((h) => `\n### ${h}\n\n${entries.filter((e) => e.heading === h).map((e) => `${e.text}\n`).join("")}`).join("") + "\n";
}

// The changelog with these entries in Unreleased, and nothing else.
export function withUnreleased(changelog, entries) {
  const { head, rest } = split(changelog);
  return head + render(entries) + rest;
}

// The changelog with these entries moved from Unreleased to a version's section.
export function released(changelog, entries, { version, prev, today }) {
  const { head, body, rest } = split(changelog);
  const all = unreleased(changelog);
  // What's moved is re-rendered, so anything that isn't an entry would be lost.
  if (render(all) !== body) throw new Error("CHANGELOG.md's [Unreleased] has something in it besides headings and entries.");
  const kept = all.filter((e) => !entries.some((r) => r.text === e.text));
  const links = `[Unreleased]: ${REPO_URL}/compare/v${version}...HEAD\n[${version}]: ${REPO_URL}/compare/v${prev}...v${version}`;
  return `${head}${render(kept)}## [${version}] - ${today}\n${render(entries)}${rest.replace(/^\[Unreleased\]: .*$/m, links)}`;
}

// What a commit put in Unreleased, or reworded there, as Unreleased has it now:
// its fixes, and whether a feature came with them. An entry that's gone since
// was undone, or is out already.
export function fixesOf(before, after, now) {
  const added = after.filter((e) => !before.some((b) => b.text === e.text));
  const current = (e) => {
    const named = now.filter((n) => n.name === e.name);
    return named.length > 0 ? named : now.filter((n) => n.heading === e.heading && n.issues.some((i) => e.issues.includes(i)));
  };
  return {
    fixes: [...new Set(added.filter((e) => FIXES.includes(e.heading)).flatMap(current))],
    feature: added.some((e) => !FIXES.includes(e.heading)),
  };
}

// --- The release ---------------------------------------------------------------

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};

const run = (cwd, command, args, options = {}) =>
  execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"], ...options });
const gitIn = (cwd) => (...args) => run(cwd, "git", args).trim();

function parse(args) {
  const options = { dryRun: false, noPush: false, with: [], without: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dry-run") options.dryRun = true;
    else if (args[i] === "--no-push") options.noPush = true;
    else if ((args[i] === "--with" || args[i] === "--without") && args[i + 1]) options[args[i].slice(2)].push(args[++i]);
    else stop(`Usage: node scripts/release-fixes.mjs [--dry-run] [--no-push] [--with <commit>] [--without <commit>]`);
  }
  return options;
}

// Copies a commit onto the release being built, with the changelog as it
// should be there rather than as it merges. False if it doesn't apply.
function copy(work, sha, changelog) {
  const git = gitIn(work);
  try {
    git("cherry-pick", "--no-commit", sha);
  } catch {
    const unmerged = git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
    if (unmerged.length === 0 || unmerged.some((f) => f !== "CHANGELOG.md")) {
      git("reset", "--hard", "--quiet");
      return false;
    }
  }
  fs.writeFileSync(path.join(work, "CHANGELOG.md"), changelog);
  git("add", "--all");
  const changed = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
  if (changed.length === 0) return true;
  // The commit rules ask each for a changelog entry or why there's none
  // (scripts/commit-rules.mjs).
  const none = changed.includes("CHANGELOG.md") ? "" : "Changelog: none (its entry is already in)\n";
  const [author, date] = git("log", "-1", "--format=%an <%ae>%n%aI", sha).split("\n");
  const said = git("log", "-1", "--format=%B", sha);
  // After its trailers, or a paragraph of its own.
  const gap = /\n\n(?:.+\n)*[\w-]+: .+$/.test(said) ? "\n" : "\n\n";
  const message = `${said}${gap}${none}(cherry picked from commit ${sha})\n`;
  run(work, "git", ["commit", "--quiet", "--no-verify", `--author=${author}`, `--date=${date}`, "--file=-"], { input: message });
  return true;
}

async function main(args) {
  const options = parse(args);
  const root = gitIn(process.cwd())("rev-parse", "--show-toplevel");
  const git = gitIn(root);
  const show = (sha) => unreleased(git("show", `${sha}:CHANGELOG.md`) + "\n");
  const full = (name) => {
    try {
      return git("rev-parse", "--verify", `${name}^{commit}`);
    } catch {
      return stop(`There's no commit ${name}.`);
    }
  };

  const ready = () => {
    if (git("branch", "--show-current") !== "develop") stop("Releases are cut from 'develop'.");
    if (git("status", "--porcelain")) stop("The working tree isn't clean.");
    git("fetch", "origin", "--quiet", "--tags");
    if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/develop")) stop("'develop' isn't in sync with origin/develop: pull or push first.");
  };
  ready();
  const head = git("rev-parse", "HEAD");

  const last = git("describe", "--tags", "--abbrev=0", "--match", "v*", "--exclude", "*-*", "origin/main");
  if (full(last) !== full("origin/main") || full("main") !== full("origin/main"))
    stop(`'main' isn't at the last release, ${last}. If a release candidate is out, the fix goes in the next one.`);
  if (spawnSync("git", ["merge-base", "--is-ancestor", "main", "HEAD"], { cwd: root }).status !== 0) stop("'main' has commits that aren't on 'develop'.");
  const prev = last.slice(1);
  const version = prev.replace(/\d+$/, (n) => String(Number(n) + 1));
  const tag = `v${version}`;
  if (git("tag", "--list", tag)) stop(`${tag} already exists.`);

  // What to copy, oldest first.
  const now = show("HEAD");
  const asked = options.with.map(full);
  const without = options.without.map(full);
  const picks = [];
  const out = [];
  // Less what an earlier release of fixes copied.
  const done = [...git("log", "--format=%B", "--grep=^(cherry picked from commit ", last).matchAll(/^\(cherry picked from commit (\w+)\)$/gm)].map((m) => m[1]);
  const commits = git("rev-list", "--reverse", "--topo-order", "--no-merges", `${last}..HEAD`).split("\n").filter((s) => s && !done.includes(s));
  const made = (sha) => fixesOf(show(`${sha}^`), show(sha), now);
  // One redone by hand stands in for develop's own.
  const byHand = asked.filter((s) => !commits.includes(s));
  const redone = byHand.flatMap((s) => made(s).fixes);
  for (const sha of [...commits, ...byHand]) {
    const { fixes, feature } = made(sha);
    if (asked.includes(sha)) {
      if (feature) stop(`${sha.slice(0, 7)} adds a feature, which waits for the weekly release.`);
      picks.push({ sha, fixes });
    } else if (fixes.every((e) => redone.includes(e))) continue;
    else if (without.includes(sha)) out.push({ sha, fixes, why: "you asked", meant: true });
    else if (feature) out.push({ sha, fixes, why: "it came with a feature" });
    else picks.push({ sha, fixes });
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-fixes-"));
  try {
    git("worktree", "add", "--quiet", "--detach", work, last);
    const inWork = gitIn(work);
    const base = fs.readFileSync(path.join(work, "CHANGELOG.md"), "utf8");
    // In the order Unreleased has them.
    const going = new Set();
    const ordered = (extra = []) => now.filter((e) => going.has(e) || extra.includes(e));
    const copied = [];
    for (const { sha, fixes } of picks) {
      if (copy(work, sha, withUnreleased(base, ordered(fixes)))) {
        copied.push(sha);
        for (const e of fixes) going.add(e);
      } else if (asked.includes(sha)) stop(`${sha.slice(0, 7)} doesn't apply to ${last}.`);
      else out.push({ sha, fixes, why: `it doesn't apply to ${last} without the rest` });
    }
    const entries = ordered();

    const about = (sha) => `${sha.slice(0, 7)} ${git("log", "-1", "--format=%s", sha)}`;
    console.log(`Fixes only: ${prev} -> ${version}`);
    console.log(`\nGoing out (${entries.length}):`);
    for (const e of entries) console.log(`  ✓ ${e.name} (${e.issues.map((n) => `#${n}`).join(", ") || "no issue"})`);
    console.log(`\nFrom ${copied.length} commits:`);
    for (const sha of copied) console.log(`  ${about(sha)}`);
    // A fix made in several commits, not all of them copied, is half a fix.
    const half = out.filter((o) => !o.meant).flatMap((o) => o.fixes).filter((e) => going.has(e));
    const left = now.filter((e) => FIXES.includes(e.heading) && !going.has(e));
    if (out.length > 0 || left.length > 0) {
      console.log("\nLeft out:");
      for (const { sha, fixes, why } of out) {
        console.log(`  ✋ ${about(sha)}: ${why}`);
        for (const e of fixes) console.log(`      ${e.name}`);
      }
      for (const e of left.filter((e) => !out.some((o) => o.fixes.includes(e)))) console.log(`  ✋ ${e.name}: no commit of its own was found`);
    }
    // One that corrects a fix without a word in the changelog isn't known for a
    // fix: whoever's releasing decides.
    const files = (sha) => git("diff-tree", "--no-commit-id", "--name-only", "-r", sha).split("\n").filter(isApp);
    const issues = entries.flatMap((e) => e.issues);
    const after = commits.filter((sha, i) => {
      if (copied.includes(sha) || without.includes(sha) || out.some((o) => o.sha === sha) || made(sha).feature) return false;
      const earlier = commits.slice(0, i).filter((s) => copied.includes(s)).flatMap(files);
      const named = [...git("log", "-1", "--format=%B", sha).matchAll(/#(\d+)\b/g)].some((m) => issues.includes(Number(m[1])));
      return named || files(sha).some((f) => earlier.includes(f));
    });
    if (after.length > 0) {
      console.log("\nNot copied, but they change what a fix changed, or name its issue. Does the fix need them (--with)?");
      for (const sha of after) console.log(`  ? ${about(sha)}`);
    }
    console.log(`\nStaying for the weekly release: ${now.filter((e) => !FIXES.includes(e.heading)).length} features and changes.`);
    if (half.length > 0) stop(`Only part of "${half[0].name}" would go out. Add the rest (--with), or leave all of it out (--without).`);
    if (entries.length === 0) stop("There are no fixes to release.");
    const today = new Date().toLocaleDateString("en-CA");
    const changelogNow = (text) => released(text, entries, { version, prev, today });
    changelogNow(git("show", "HEAD:CHANGELOG.md") + "\n"); // Refuses now rather than after the gate.
    if (options.dryRun) {
      console.log("Dry run: nothing changed.");
      return;
    }

    // The gate, on exactly what's released.
    for (const step of GATE) {
      console.log(`\n> npm ${step.join(" ")}`);
      if (spawnSync("npm", step, { cwd: work, stdio: "inherit" }).status !== 0) stop(`npm ${step.join(" ")} failed. Nothing has changed.`);
    }
    // Both commits are made here, and the checkout only moves to them: if
    // something fails, or someone's been working in it meanwhile, it's as it was.
    const finish = (message) => {
      const file = path.join(work, "CHANGELOG.md");
      fs.writeFileSync(file, changelogNow(fs.readFileSync(file, "utf8")));
      run(work, "npm", ["version", "--no-git-tag-version", version]);
      inWork("add", "CHANGELOG.md", "package.json", "package-lock.json");
      inWork("commit", "--quiet", "--no-verify", "-m", message);
      return inWork("rev-parse", "HEAD");
    };
    inWork("reset", "--hard", "--quiet"); // Generated files the gate rewrote.
    const release = finish(`Release ${version}`);
    // develop has all of these fixes, some changed since: its own code stands.
    inWork("checkout", "--quiet", "--detach", head);
    inWork("merge", "--quiet", "-s", "ours", "--no-ff", "--no-commit", release);
    const merged = finish(`Merge ${version}, the fixes released ahead of the week's features`);

    ready();
    if (git("rev-parse", "HEAD") !== head) stop("'develop' has moved on since this started. Nothing has changed: run it again.");
    git("merge", "--quiet", "--ff-only", merged);
    git("branch", "--force", "main", release);
    git("tag", tag, release);
  } finally {
    spawnSync("git", ["worktree", "remove", "--force", work], { cwd: root });
    fs.rmSync(work, { recursive: true, force: true });
  }

  const push = ["push", "--atomic", "origin", "develop", "main", tag];
  const later = `To publish:  git ${push.join(" ")}`;
  if (options.noPush) return console.log(`Done locally (--no-push). ${later}`);
  if (process.stdin.isTTY) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question(`Push develop, main and ${tag} to origin (this publishes the release)? [y/N] `);
    ask.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log(`Not pushed. ${later}`);
  }
  run(root, "git", push, { stdio: "inherit" });
  console.log(`✅ ${tag} pushed: the Release workflow takes it from here.\n   ${REPO_URL}/actions`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(`✋ ${e instanceof Stop ? e.message : (e.stderr?.toString().trim() || e.stack)}`);
    process.exitCode = 1;
  }
}
