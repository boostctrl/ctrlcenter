#!/usr/bin/env node
// What a release asks before it goes out. Of the features in it (#848),
// agreed with the maintainer on 2026-12-07 after two shipped that nobody had
// really tried:
//
// - each new or changed feature (an entry under Added or Changed in the
//   changelog's Unreleased) has been tried, by an agent given only its release
//   note and the running app. The try-out skill leaves the result on the
//   entry's issue, as the maintainer's account, in a comment that opens
//   "Tried". An issue added to an entry later is a change of its own, tried
//   since it was added (#961);
// - none landed in the 24 hours before the release. Fixes may, and so may
//   what the week's candidate showed was needed (the maintainer,
//   2026-12-26): a feature after the candidate whose issues are in the
//   week's milestone. Only the maintainer can set the rest aside, for one
//   week's release: SUSPENDED below.
//
//   node scripts/release-checks.mjs [X.Y.Z] [--at <when>]
//
// lists them and says what's missing, exiting 1 if anything is. --at is when
// the release goes out, if not now. With a final's version, it first checks
// that a candidate of it went out, if it needs one (#1010): when its notes
// start with a word for whoever goes back (going back needs a step), when it
// migrates the config, or when DIRECTION.md's plan has a candidate of it.
// The features include a candidate's, which a final takes in. And it checks
// that a security review has read everything in it (#1280, the maintainer,
// 2026-12-27): the reviews move the security-reviewed branch as far as they've
// read, and a final holds while something past it isn't docs or a test.
// And that one that changes what a config can hold comes with the config it
// writes, lib/__fixtures__/config-X.Y.yaml, for every release after it to be
// tested on (#1446).
//
//   node scripts/release-checks.mjs --plan X.Y.Z [--at <when>]
//
// says what DIRECTION.md's weeks table plans for that day in New York, and
// exits 0 only when it's this release, for the release run to cut: not a
// hold, not by hand, not out already (#1010). Without a terminal,
// scripts/release.sh pushes only then.
//
//   node scripts/release-checks.mjs --closed
//
// lists the issues closed since the last release, by the closing keywords
// of the commits since, that the changelog doesn't name (#810): each is
// either missing from the notes, or needed no line (a script, a test). It
// exits 0 either way. scripts/release.sh runs all three.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { features, unreleasedNote } from "./changelog.mjs";
import { closes, isApp } from "./commit-rules.mjs";

const REPO = "boostctrl/ctrlcenter";
const OWNER = REPO.split("/")[0];
const DAY_MS = 86_400_000;

// The releases the maintainer let keep what landed in their last 24 hours,
// by the day each goes out in New York, with who decided and when. Each is
// one week's release alone: the rule is back for the next.
export const SUSPENDED = new Map([
  ["2026-12-13", "the maintainer, 2026-12-12: 3.7.0 keeps everything that landed, View as (#786) among it"],
]);

// The day a time falls on in New York, as 2026-12-20.
const dayIn = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(at);

// Why the 24-hour rule doesn't hold for a release going out at `at`, if it doesn't.
export function suspension(at, suspended = SUSPENDED) {
  return suspended.get(dayIn(at));
}

// --- The plan (#1010) ------------------------------------------------------------

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RELEASE = new RegExp(String.raw`^(candidate|final|hold)\b\s*([^\s,]*)\s*,\s*(${WEEKDAYS.join("|")})[a-z]*\s+(${MONTHS.join("|")})[a-z]*\s+(\d{1,2})\b(.*)$`);

// The releases DIRECTION.md's weeks table plans, from its Release column:
// each as its kind, version and day, then what's said of it, a semicolon
// between two ("final 3.7.1, Wed Dec 16, by hand, fixes alone (…); final
// 3.8.0, Sun Dec 20"). The year is the one, near `at`, whose date falls on
// that weekday. A release written any other way isn't read: it plans nothing.
export function plan(direction, at) {
  const releases = [];
  let column = null;
  for (const line of direction.split("\n")) {
    if (!line.trimStart().startsWith("|")) {
      column = null;
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (column === null) {
      column = cells.indexOf("Release");
      continue;
    }
    for (const item of (cells[column] ?? "").split(";").map((i) => i.trim())) {
      const m = RELEASE.exec(item);
      if (column < 0 || !m) continue;
      const [, kind, version, weekday, month, date, said] = m;
      const year = Number(dayIn(at).slice(0, 4));
      const days = [year - 1, year, year + 1]
        .map((y) => new Date(Date.UTC(y, MONTHS.indexOf(month), Number(date), 12)))
        .filter((d) => d.getUTCDate() === Number(date) && WEEKDAYS[d.getUTCDay()] === weekday)
        .sort((a, b) => Math.abs(a.getTime() - at) - Math.abs(b.getTime() - at));
      if (days.length === 0) continue;
      // The week's theme, the bold opening of what's in it, which names its
      // milestone until it's renamed for the release.
      const theme = /\*\*(.+?)\*\*/.exec(cells[column + 1] ?? "")?.[1].replace(/[.:]+$/, "") ?? "";
      releases.push({ kind, version, day: days[0].toISOString().slice(0, 10), byHand: /\bby hand\b/.test(said), out: /\(out\b/.test(said), text: item, theme });
    }
  }
  return releases;
}

// Whether the plan has the release run cut `version` on the day `at` falls
// on in New York, and what it says of that day.
export function planned(releases, version, at) {
  const day = dayIn(at);
  const today = releases.filter((r) => r.day === day);
  const quote = (r) => `"${r.text}"`;
  const held = today.find((r) => r.kind === "hold" && (r.version === "" || r.version === version));
  if (held) return { go: false, why: `it holds: ${quote(held)}` };
  const mine = today.find((r) => r.version === version && r.kind !== "hold");
  if (!mine) return { go: false, why: today.length > 0 ? `it plans ${today.map(quote).join(" and ")}, not ${version}` : "it plans no release that day" };
  if ((mine.kind === "candidate") !== version.includes("-")) return { go: false, why: `${quote(mine)} isn't a ${version.includes("-") ? "candidate" : "final"}` };
  if (mine.out) return { go: false, why: `${quote(mine)} is out already` };
  if (mine.byHand) return { go: false, why: `${quote(mine)}: the maintainer cuts it` };
  return { go: true, why: quote(mine) };
}

// --- A candidate first (#1010) --------------------------------------------------

// The config's migration steps, each `{ to, appliesTo, run }` in
// lib/config-migrate.ts's MIGRATIONS as its text, and its schema version
// (lib/schema/config.ts).
function stepsOf(source) {
  const list = /export const MIGRATIONS\b[^=]*=\s*\[([^]*?)\n\];/.exec(source.replace(/\/\/.*$/gm, ""))?.[1] ?? "";
  const steps = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "{" && depth++ === 0) from = i;
    else if (list[i] === "}" && --depth === 0) steps.push(list.slice(from, i + 1).replace(/\s+/g, " "));
  }
  return steps;
}
const schemaOf = (source) => Number(/CONFIG_SCHEMA_VERSION\s*=\s*(\d+)/.exec(source)?.[1] ?? 0);

// How the config migrates between two releases, given each one's
// lib/config-migrate.ts and lib/schema/config.ts: the steps added, by the
// function each runs (or its text, for one written in place), and a new
// schema version. A step changed counts as one added.
export function migrates(before, after) {
  const had = stepsOf(before.migrate);
  const out = stepsOf(after.migrate)
    .filter((step) => !had.includes(step))
    .map((step) => /\brun:\s*([\w.]+)\s*,?\s*\}$/.exec(step)?.[1] ?? step);
  if (schemaOf(after.schema) !== schemaOf(before.schema)) out.push(`schema ${schemaOf(before.schema)} to ${schemaOf(after.schema)}`);
  return out;
}

// Why a final needs a candidate out before it, if it does: going back from
// it needs a step (its notes start with a word on it, above their first
// heading), the config migrates, or the plan has a candidate of it.
/** @param {{ note?: string, migrations?: string[], planned?: string[] }} release */
export function needsCandidate({ note = "", migrations = [], planned = [] }) {
  const why = [];
  if (note) why.push(`its notes start with a word for whoever goes back: "${note.replace(/\s+/g, " ").slice(0, 70)}…"`);
  if (migrations.length > 0) why.push(`it migrates the config: ${migrations.join(", ")} (lib/config-migrate.ts)`);
  for (const p of planned) why.push(`the plan has one: "${p}"`);
  return why;
}

// --- Read by a security review (#1280) ------------------------------------------

const REVIEWED = "origin/security-reviewed";

// All a release's own commit changes (scripts/release.sh).
const VERSION_FILES = ["CHANGELOG.md", "package.json", "package-lock.json"];

// Of what `log` lists (commits as "\0<subject>\n<files>"), the files a
// security review has yet to read: docs, tests, the site's pages and the
// skills' text need none, nor does a release's own commit, as long as the
// version files are all it changes (#1471). The hooks, the settings and the
// scripts under .claude/ and site/ run, so they're read.
export function unreviewed(log) {
  const files = log
    .split("\0")
    .map((c) => c.split("\n").filter(Boolean))
    .filter(([subject, ...changed]) => subject && !(/^Release \d+\.\d+\.\d+/.test(subject) && changed.every((f) => VERSION_FILES.includes(f))))
    .flatMap(([, ...changed]) => changed)
    .filter((f) => !/^docs\/|^site\/src\/content\/.+\.mdx?$|^\.claude\/skills\/.+\.md$|^[^/]+\.md$|(^|\/)__tests__\/|\.test\.\w+$/.test(f));
  return [...new Set(files)].sort();
}

// A release that changes what a config can hold (lib/schema/) needs the
// config it writes among the tests' fixtures, made or remade since the last
// final (#1446). Of the files changed since then: the fixture that's
// missing, and what asks for it; null when nothing is.
export function missingFixture(version, changed) {
  const shapes = changed.filter((f) => /^lib\/schema\/.+\.ts$/.test(f) && !/\.test\.ts$/.test(f));
  const fixture = `lib/__fixtures__/config-${version.split(".").slice(0, 2).join(".")}.yaml`;
  return shapes.length > 0 && !changed.includes(fixture) ? { fixture, shapes } : null;
}

// The features that weren't in the changelog at the cutoff: by their issues,
// so a reworded entry isn't a new one. One that was there is late too when
// it names an issue no entry named then (#1090): a change folded into an
// existing entry ("…, and it now also … (#1, #2)") is as new as an entry of
// its own. An entry folded in from another keeps its issues, so it isn't.
export function late(now, then) {
  return now.filter((f) => !then.some((t) => t.name === f.name || t.issues.some((n) => f.issues.includes(n))) || addedSince(f, then).length > 0);
}

// The issues `feature` names that no feature named at the cutoff.
export function addedSince(feature, then) {
  const named = new Set(then.flatMap((t) => t.issues));
  return feature.issues.filter((n) => !named.has(n));
}

// Whether a milestone is `version`'s: named for it ("3.9.0", or "3.7.1: the
// bug backlog", as the Release workflow finds it to close it), or for its
// week's theme in the plan, as it's named until the release.
export const weeksMilestone = (title, version, themes = []) =>
  !!title && (title === version || title.startsWith(`${version}:`) || themes.includes(title));

// Whether a late feature was added for the week's candidate, which the 24
// hours don't hold back (the maintainer, 2026-12-26): what the candidate
// showed was needed goes into the final, unless it's unrelated to the
// week's work. It came after a candidate of the version, its entry under
// Unreleased, and each issue it brought is in the version's milestone.
// `milestoneOf` gives an issue's milestone's title.
/** @param {{ candidate: boolean, unreleased: boolean, issues: number[], milestoneOf: (n: number) => string, version: string, themes?: string[] }} o */
export function forCandidate({ candidate, unreleased, issues, milestoneOf, version, themes }) {
  return candidate && unreleased && issues.length > 0 && issues.every((n) => weeksMilestone(milestoneOf(n), version, themes));
}

// Whether a comment is a try-out's result: by the maintainer's account, since
// the last release.
export const isResult = (comment, since) =>
  comment.user === OWNER && Date.parse(comment.at) > since && /^\W*Tried\b/.test(comment.body);

// When each issue an entry names was added to it (#961), from `history`,
// the changelog's features after each commit since the last release, oldest
// first, and `now`, the changelog's features as they are. Each entry is
// followed from commit to commit: by its name, or, when it was reworded, as
// the entry whose name went with that commit and shared the most issues
// with it, or by its name again after a commit that took it out (a release
// undone, as 3.7.0's first was). The issues it named when it was first written count from the
// last release, `since`; one added later, from when the commit that added it
// was written, as `{ at, sha }`, or Infinity if no commit has it yet. Another
// entry that shares an issue with it, as many share the engine's (#755),
// isn't it.
export function joined(entry, history, since, now = [entry]) {
  let entries = [];
  const seen = new Map();
  const next = (features, at, sha) => {
    const names = new Set(features.map((f) => f.name));
    const gone = entries.filter((e) => !names.has(e.name));
    return features.map((f) => {
      const shared = (e) => e.issues.filter((n) => f.issues.includes(n)).length;
      const was = entries.find((e) => e.name === f.name) ?? gone.filter((e) => shared(e) > 0).sort((a, b) => shared(b) - shared(a))[0] ?? seen.get(f.name);
      const added = new Map([...(was?.added ?? [])].filter(([n]) => f.issues.includes(n)));
      for (const n of f.issues) if (!added.has(n)) added.set(n, was ? { at, sha } : { at: since, sha: "" });
      const now = { name: f.name, issues: f.issues, added };
      seen.set(f.name, now);
      return now;
    });
  };
  for (const { at, sha, features } of history) entries = next(features, at, sha);
  const all = now.some((f) => f.name === entry.name) ? now : [...now, entry];
  return next(all, Infinity, "").find((e) => e.name === entry.name)?.added ?? new Map();
}

// The issues an entry names that its try-outs don't cover (#961). Each needs
// a result of its own, or one on any of the entry's issues from after it was
// added to it: a result from before covers only what the entry said then.
// `results` holds the times of each issue's results.
export function untried(entry, results, added) {
  const all = entry.issues.flatMap((n) => results.get(n) ?? []);
  return entry.issues.filter((n) => !(results.get(n)?.length > 0) && !all.some((t) => t > (added.get(n)?.at ?? 0)));
}

// The issues these commits close that the changelog doesn't name (#810),
// each with the first commit that closes it. `changelog` is what's been
// written since the last release: Unreleased and the sections above that
// release's.
export function unmentioned(commits, changelog) {
  const named = new Set([...changelog.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])));
  const out = new Map();
  for (const commit of commits) for (const n of closes(commit.message)) if (!named.has(n) && !out.has(n)) out.set(n, commit);
  return [...out].map(([issue, commit]) => ({ issue, ...commit }));
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const fileAt = (rev, file) => {
  try {
    return execFileSync("git", ["show", `${rev}:${file}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
const readPlan = (at) => plan(fs.existsSync("docs/DIRECTION.md") ? fs.readFileSync("docs/DIRECTION.md", "utf8") : "", at);
const byVersion = (a, b) => {
  const [x, y] = [a, b].map((v) => v.slice(1).split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// The last release that wasn't a candidate, by its tag.
const lastFinal = () =>
  git("tag", "--merged", "HEAD", "--list", "v*")
    .split("\n")
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .sort(byVersion)
    .at(-1);

function comments(issue) {
  const out = execFileSync(
    "gh",
    ["api", "--paginate", `repos/${REPO}/issues/${issue}/comments?per_page=100`, "--jq", ".[] | {user: .user.login, at: .created_at, body} | @json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }
  );
  return out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

function milestoneOf(issue) {
  return execFileSync("gh", ["api", `repos/${REPO}/issues/${issue}`, "--jq", ".milestone.title // \"\""], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

// Whether the plan has the release run cut this release on the day (#1010).
function checkPlan(version, at) {
  const { go, why } = planned(readPlan(at), version, at);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(at);
  console.log(go ? `DIRECTION.md plans it for ${day}: ${why}.` : `DIRECTION.md doesn't plan it for ${day}: ${why}.`);
  return go ? 0 : 1;
}

// Whether a final that needs a candidate out first has had one (#1010).
function checkCandidate(version, at, changelog) {
  const out = git("tag", "--merged", "HEAD", "--list", `v${version}-*`).split("\n").filter(Boolean);
  if (out.length > 0) {
    console.log(`Its candidate went out first: ${out.join(", ")}.`);
    return 0;
  }
  // The config as the last release people run has it.
  const last = lastFinal();
  const files = (rev) => ({ migrate: fileAt(rev, "lib/config-migrate.ts"), schema: fileAt(rev, "lib/schema/config.ts") });
  const why = needsCandidate({
    note: unreleasedNote(changelog),
    migrations: last ? migrates(files(last), files("HEAD")) : [],
    planned: readPlan(at)
      .filter((r) => r.kind === "candidate" && r.version.startsWith(`${version}-`))
      .map((r) => r.text),
  });
  if (why.length === 0) {
    console.log("It needs no candidate first: going back needs no step, the config doesn't migrate, and the plan has none.");
    return 0;
  }
  console.log(`✋ It needs a candidate out first, and no v${version}-rc.N has gone out (CLAUDE.md, Releases):`);
  for (const w of why) console.log(`      ${w}`);
  return 1;
}

// Whether a final that changes the config has its own among the fixtures (#1446).
function checkFixture(version) {
  const last = lastFinal();
  const missing = last && missingFixture(version, git("diff", "--name-only", "--diff-filter=d", `${last}..HEAD`).split("\n"));
  if (!missing) {
    console.log("The configs the tests upgrade have all this one needs.");
    return 0;
  }
  const more = missing.shapes.length - 3;
  console.log(`✋ It changes what a config can hold (${missing.shapes.slice(0, 3).join(", ")}${more > 0 ? ` and ${more} more` : ""}), and there's no ${missing.fixture} from it.`);
  console.log(`      Make it from the release's candidate, or the week's nightly (lib/__fixtures__/README.md):`);
  console.log(`      node scripts/release-home.mjs ${version.split(".").slice(0, 2).join(".")} --image ghcr.io/boostctrl/ctrlcenter:nightly`);
  return 1;
}

// Whether a security review has read all of a final (#1280).
function checkReviewed() {
  let from;
  let files;
  try {
    from = git("rev-parse", "--verify", "--quiet", REVIEWED);
    files = unreviewed(git("log", "--first-parent", "-m", "--format=%x00%s", "--name-only", `${from}..HEAD`));
  } catch {
    console.log("✋ Can't tell whether a security review has read it: there's no security-reviewed branch here (git fetch origin).");
    return 1;
  }
  if (files.length === 0) {
    console.log("A security review has read all of it.");
    return 0;
  }
  console.log(`✋ No security review has read ${files.length} file${files.length === 1 ? "" : "s"} changed since ${from.slice(0, 7)} (the security-pass skill, Each day):`);
  for (const f of files.slice(0, 8)) console.log(`      ${f}`);
  if (files.length > 8) console.log(`      and ${files.length - 8} more`);
  return 1;
}

// The issues closed since the last release that the changelog doesn't name
// (#810).
function checkClosed() {
  // The last release that wasn't a candidate, nor only fixes, as for the
  // features below: a release of fixes alone's are in its own section.
  const last = git("describe", "--first-parent", "--tags", "--abbrev=0", "--match", "v*", "--exclude", "*-*");
  const changelog = fs.readFileSync("CHANGELOG.md", "utf8");
  const from = changelog.indexOf("## [Unreleased]");
  const to = changelog.indexOf(`\n## [${last.slice(1)}]`);
  const commits = git("log", "--no-merges", "--format=%H%x1f%s%x1f%B%x1e", `${last}..HEAD`)
    .split("\x1e")
    .map((c) => c.trim().split("\x1f"))
    .filter(([sha]) => sha)
    .map(([sha, subject, message]) => ({ sha, subject, message }));
  const missing = unmentioned(commits, changelog.slice(from, to < 0 ? undefined : to));
  if (missing.length === 0) {
    console.log(`Issues closed since ${last}: the changelog names each one.`);
    return 0;
  }
  console.log(`Issues closed since ${last} that the changelog doesn't name (${missing.length}): add a line for each people will notice.`);
  // Those whose commit changed the app first: the rest are the project's own.
  const listed = missing.map((m) => ({ ...m, app: git("diff-tree", "--no-commit-id", "--name-only", "-r", m.sha).split("\n").some(isApp) }));
  for (const { issue, sha, subject, app } of [...listed.filter((m) => m.app), ...listed.filter((m) => !m.app)])
    console.log(`  #${issue}  ${sha.slice(0, 7)} ${subject}${app ? "" : "  (no change to the app)"}`);
  return 0;
}

function main(args) {
  let at = Date.now();
  let version = "";
  let onlyPlan = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--at") at = Date.parse(args[++i] ?? "");
    else if (args[i] === "--closed" && args.length === 1) return checkClosed();
    else if (args[i] === "--plan") onlyPlan = true;
    else if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(args[i]) && !version) version = args[i];
    else {
      console.error("Usage: node scripts/release-checks.mjs [X.Y.Z] [--at <when>] | --plan X.Y.Z [--at <when>] | --closed");
      return 2;
    }
  }
  if (Number.isNaN(at)) {
    console.error("--at needs a time, such as 2026-12-13T10:23-05:00.");
    return 2;
  }
  if (onlyPlan) {
    if (version) return checkPlan(version, at);
    console.error("--plan needs the version, such as --plan 3.8.0.");
    return 2;
  }
  const changelog = fs.readFileSync("CHANGELOG.md", "utf8");
  const first = version && !version.includes("-") ? checkCandidate(version, at, changelog) | checkReviewed() | checkFixture(version) : 0;
  return checkFeatures(changelog, at, version) | first;
}

// Whether each feature has been tried, and had a day (#848).
function checkFeatures(changelog, at, version = "") {
  const now = features(changelog, { candidates: true });
  if (now.length === 0) {
    console.log("Features to check: none.");
    return 0;
  }

  const suspended = suspension(at);
  const cutoff = new Date(at - DAY_MS).toISOString();
  const commit = suspended ? "" : git("rev-list", "-1", "--first-parent", `--before=${cutoff}`, "HEAD");
  const then = commit ? features(git("show", `${commit}:CHANGELOG.md`), { candidates: true }) : [];
  const tooLate = new Set(suspended ? [] : late(now, then));
  // A final's candidate, and its week's milestone, for what was added for it.
  const final = /^\d+\.\d+\.\d+$/.test(version) ? version : "";
  const candidate = !!final && git("tag", "-l", `v${final}-rc.*`) !== "";
  const unreleased = new Set(features(changelog).map((f) => f.name));
  const themes = final ? readPlan(at).filter((r) => r.version === final || r.version.startsWith(`${final}-`)).map((r) => r.theme).filter(Boolean) : [];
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
    const notes = [];
    if (tooLate.has(f)) {
      const added = addedSince(f, then);
      // An entry that was there, given an issue since (#1090).
      const was = then.some((t) => t.name === f.name || t.issues.some((n) => f.issues.includes(n)));
      let forIt = false;
      try {
        forIt = forCandidate({ candidate, unreleased: unreleased.has(f.name), issues: was ? added : f.issues, milestoneOf, version: final, themes });
      } catch {
        notes.push("couldn't ask GitHub for its issues' milestone");
      }
      if (forIt) notes.push("landed after the candidate, for it: its issues are in the week's milestone");
      else problems.push(
        was && added.length > 0
          ? `${added.map((n) => `#${n}`).join(", ")} joined it in the last 24 hours before the release`
          : "landed in the last 24 hours before the release"
      );
    }
    if (f.issues.length === 0) problems.push("names no issue, so there's nowhere to look for its try-out");
    else {
      try {
        const results = new Map(f.issues.map((n) => [n, comments(n).filter((c) => isResult(c, since)).map((c) => Date.parse(c.at))]));
        const added = joined(f, history, since, now);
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
    for (const p of [...notes, ...problems]) console.log(`      ${p}`);
  }
  return missing > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main(process.argv.slice(2));
