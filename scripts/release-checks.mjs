#!/usr/bin/env node
// What a release asks of the features in it (#848), agreed with the
// maintainer on 2026-12-07 after two shipped that nobody had really tried:
//
// - each new or changed feature (an entry under Added or Changed in the
//   changelog's Unreleased) has been tried, by an agent given only its release
//   note and the running app. The try-out skill leaves the result on the
//   entry's issue, as the maintainer's account, in a comment that opens
//   "Tried". An issue added to an entry later is a change of its own, tried
//   since it was added (#961);
// - none landed in the 24 hours before the release. Fixes may. Only the
//   maintainer can set this aside, for one week's release: SUSPENDED below.
//
//   node scripts/release-checks.mjs [--at <when>]
//
// lists them and says what's missing, exiting 1 if anything is. --at is when
// the release goes out, if not now. scripts/release.sh runs it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { features } from "./changelog.mjs";

const REPO = "boostctrl/ctrlcenter";
const OWNER = REPO.split("/")[0];
const DAY_MS = 86_400_000;

// The releases the maintainer let keep what landed in their last 24 hours,
// by the day each goes out in New York, with who decided and when. Each is
// one week's release alone: the rule is back for the next.
export const SUSPENDED = new Map([
  ["2026-12-13", "the maintainer, 2026-12-12: 3.7.0 keeps everything that landed, View as (#786) among it"],
]);

// Why the 24-hour rule doesn't hold for a release going out at `at`, if it doesn't.
export function suspension(at, suspended = SUSPENDED) {
  return suspended.get(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(at));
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

// When each issue an entry names was added to it (#961), from `history`,
// the changelog's features after each commit since the last release, oldest
// first. The issues it named when it was first written count from the last
// release, `since`; one added later, from when the commit that added it was
// written, as `{ at, sha }`. The entry is found in each by its name, or else
// by the issues they share, as a reworded one is.
export function joined(entry, history, since) {
  const when = new Map();
  let first = true;
  for (const { at, sha, features: then } of history) {
    const named = then.filter((f) => f.name === entry.name);
    const same = named.length > 0 ? named : then.filter((f) => f.issues.some((n) => entry.issues.includes(n)));
    if (same.length === 0) continue;
    for (const n of same.flatMap((f) => f.issues)) {
      if (entry.issues.includes(n) && !when.has(n)) when.set(n, first ? { at: since, sha: "" } : { at, sha });
    }
    first = false;
  }
  // Not in any commit yet: as written now.
  for (const n of entry.issues) if (!when.has(n)) when.set(n, first ? { at: since, sha: "" } : { at: Infinity, sha: "" });
  return when;
}

// The issues an entry names that its try-outs don't cover (#961). Each needs
// a result of its own, or one on any of the entry's issues from after it was
// added to it: a result from before covers only what the entry said then.
// `results` holds the times of each issue's results.
export function untried(entry, results, added) {
  const all = entry.issues.flatMap((n) => results.get(n) ?? []);
  return entry.issues.filter((n) => !(results.get(n)?.length > 0) && !all.some((t) => t > (added.get(n)?.at ?? 0)));
}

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

  const suspended = suspension(at);
  const cutoff = new Date(at - DAY_MS).toISOString();
  const commit = suspended ? "" : git("rev-list", "-1", "--first-parent", `--before=${cutoff}`, "HEAD");
  const tooLate = new Set(suspended ? [] : late(now, commit ? features(git("show", `${commit}:CHANGELOG.md`), { candidates: true }) : []));
  // Since the last release that wasn't a candidate, nor only fixes: one of
  // those is merged into develop, so it isn't a first parent (#853).
  const last = git("describe", "--first-parent", "--tags", "--abbrev=0", "--match", "v*", "--exclude", "*-*");
  const since = Date.parse(git("log", "-1", "--format=%cI", last));
  // The changelog after each commit since then, to tell when each issue was
  // added to its entry (#961).
  const history = git("log", "--reverse", "--topo-order", "--format=%H %aI", `${last}..HEAD`, "--", "CHANGELOG.md")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, at] = line.split(" ");
      return { sha, at: Date.parse(at), features: features(git("show", `${sha}:CHANGELOG.md`), { candidates: true }) };
    });

  let missing = 0;
  if (suspended) console.log(`The 24-hour rule is set aside for this release (${suspended}).`);
  console.log(`Features to check (${now.length}):`);
  for (const f of now) {
    const problems = [];
    if (tooLate.has(f)) problems.push("landed in the last 24 hours before the release");
    if (f.issues.length === 0) problems.push("names no issue, so there's nowhere to look for its try-out");
    else {
      try {
        const results = new Map(f.issues.map((n) => [n, comments(n).filter((c) => isResult(c, since)).map((c) => Date.parse(c.at))]));
        const added = joined(f, history, since);
        if (![...results.values()].some((r) => r.length > 0)) problems.push("not tried yet (the try-out skill)");
        else
          for (const n of untried(f, results, added)) {
            const { sha } = added.get(n);
            problems.push(`#${n} was added to it${sha ? ` in ${sha.slice(0, 7)}` : ""} after its last try-out: not tried since (the try-out skill)`);
          }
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
