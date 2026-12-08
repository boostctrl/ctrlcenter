#!/usr/bin/env node
// What a release asks of the features in it (#848), agreed with the
// maintainer on 2026-12-07 after two shipped that nobody had really tried:
//
// - each new or changed feature (an entry under Added or Changed in the
//   changelog's Unreleased) has been tried, by an agent given only its release
//   note and the running app. The try-out skill leaves the result on the
//   entry's issue, as the maintainer's account, in a comment that opens
//   "Tried";
// - none landed in the 24 hours before the release. Fixes may.
//
//   node scripts/release-checks.mjs [--at <when>]
//
// lists them and says what's missing, exiting 1 if anything is. --at is when
// the release goes out, if not now. scripts/release.sh runs it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const REPO = "boostctrl/ctrlcenter";
const OWNER = REPO.split("/")[0];
const DAY_MS = 86_400_000;

// The entries under Added and Changed in what isn't released yet: Unreleased,
// and, with `candidates`, the release candidates under it, whose entries are
// folded back into it before the release.
export function features(changelog, { candidates = false } = {}) {
  const entries = [];
  let heading = "";
  let entry = null;
  for (const line of changelog.split("\n")) {
    if (line.startsWith("## ")) {
      const version = /^## \[([^\]]+)\]/.exec(line)?.[1] ?? "";
      if (version !== "Unreleased" && !(candidates && version.includes("-"))) {
        if (entries.length > 0 || version !== "") break;
      }
      heading = "";
      entry = null;
    } else if (line.startsWith("### ")) {
      heading = line.slice(4).trim();
      entry = null;
    } else if (heading === "Added" || heading === "Changed") {
      if (line.startsWith("- ")) entries.push((entry = { text: line.slice(2).trim() }));
      else if (entry && line.startsWith("  ")) entry.text += ` ${line.trim()}`;
      else entry = null;
    }
  }
  return entries.map(({ text }) => ({ name: nameOf(text), issues: [...text.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])) }));
}

// An entry's own words for itself: its bold opening, or its first sentence.
export function nameOf(text) {
  const bold = /^\*\*(.+?)\*\*/.exec(text)?.[1];
  return (bold ?? text.split(/(?<=[.:])\s/)[0]).replace(/[.,:]+$/, "");
}

// The features that weren't in the changelog at the cutoff: by their issues,
// so a reworded entry isn't a new one.
export function late(now, then) {
  return now.filter((f) => !then.some((t) => t.name === f.name || t.issues.some((n) => f.issues.includes(n))));
}

// Whether a comment is a try-out's result: by the maintainer's account, since
// the last release.
export const isResult = (comment, since) =>
  comment.user === OWNER && Date.parse(comment.at) > since && /^\W*Tried\b/.test(comment.body);

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();

function comments(issue) {
  const out = execFileSync(
    "gh",
    ["api", "--paginate", `repos/${REPO}/issues/${issue}/comments?per_page=100`, "--jq", ".[] | {user: .user.login, at: .created_at, body} | @json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }
  );
  return out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

function main(args) {
  const flag = args.indexOf("--at");
  const at = flag < 0 ? Date.now() : Date.parse(args[flag + 1] ?? "");
  if (Number.isNaN(at)) {
    console.error("--at needs a time, such as 2026-12-13T10:23-05:00.");
    return 2;
  }
  const now = features(fs.readFileSync("CHANGELOG.md", "utf8"));
  if (now.length === 0) {
    console.log("Features to check: none.");
    return 0;
  }

  const cutoff = new Date(at - DAY_MS).toISOString();
  const commit = git("rev-list", "-1", "--first-parent", `--before=${cutoff}`, "HEAD");
  const tooLate = new Set(late(now, commit ? features(git("show", `${commit}:CHANGELOG.md`), { candidates: true }) : []));
  // Since the last release that wasn't a candidate, nor only fixes: one of
  // those is merged into develop, so it isn't a first parent (#853).
  const since = Date.parse(git("log", "-1", "--format=%cI", git("describe", "--first-parent", "--tags", "--abbrev=0", "--match", "v*", "--exclude", "*-*")));

  let missing = 0;
  console.log(`Features to check (${now.length}):`);
  for (const f of now) {
    const problems = [];
    if (tooLate.has(f)) problems.push("landed in the last 24 hours before the release");
    if (f.issues.length === 0) problems.push("names no issue, so there's nowhere to look for its try-out");
    else {
      let found = false;
      try {
        found = f.issues.some((n) => comments(n).some((c) => isResult(c, since)));
        if (!found) problems.push("not tried yet (the try-out skill)");
      } catch {
        problems.push("couldn't ask GitHub whether it's been tried");
      }
    }
    if (problems.length > 0) missing++;
    console.log(`  ${problems.length > 0 ? "✋" : "✓"} ${f.name} (${f.issues.map((n) => `#${n}`).join(", ") || "no issue"})`);
    for (const p of problems) console.log(`      ${p}`);
  }
  return missing > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main(process.argv.slice(2));
