// CLAUDE.md's mechanical rules for a commit, checked rather than remembered
// (#809):
//
// - A commit that changes the app also changes CHANGELOG.md, or says why
//   not with a `Changelog: none` trailer (a refactor, a comment, a test).
//   The app is app/, components/, lib/, public/, the Dockerfile and Next's
//   config, tests aside.
// - A commit with a new or changed feature (a new entry under Added or Changed
//   in the changelog) also changes what documents it (#856), or says why not
//   with a `Docs: none` trailer. The documentation is the site's own pages,
//   the in-app Help and the integrations' facts, which the site is made from.
// - Each closing keyword names one issue. "Closes #12, #34" closes only #12,
//   so it's refused; "Closes #12, Closes #34" passes.
// - A closing keyword starts its line. GitHub reads one anywhere, so "after
//   #991 fixed #978" in a sentence closes #978 (#1006).
// - CHANGELOG.md's [Unreleased] keeps the shape the release scripts write
//   back (#1001): a note, then each heading with its entries together under
//   it, no blank line between them. A release of fixes alone moves entries
//   out of it by writing it out again, and would lose anything else.
// - Each entry under [Unreleased] is 50 words at most (2026-12-20): the
//   release notes had grown so long nobody could tell what changed. What
//   each option does belongs in the Help and on the site.
//
// Three ways in, one set of rules:
//
//   node scripts/commit-rules.mjs --message-file <file>
//       the commit-msg hook (.githooks/commit-msg): the message about to be
//       used, and the files staged for it (with an amend's earlier change)
//   node scripts/commit-rules.mjs <base>..<head>
//       CI on a push: every commit in the range, merges aside; an outside
//       pull request landed by a merge ("Land #N …") as the pull request
//   node scripts/commit-rules.mjs --pull-request
//       pr-rules.yml on a pull request (#1017): an outside one as it would
//       land, from the merge checked out, with its title and body
//       (PR_TITLE, PR_BODY); the project's own and Dependabot's, which land
//       commit by commit, each commit (PR_AUTHOR, PR_ASSOCIATION)
//
// Exits 1 with what to change when a rule is broken.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { features, unreleased, withUnreleased } from "./changelog.mjs";

// The most words an entry under [Unreleased] may have: a bold line saying
// what changed and a sentence more. About 30 is usual.
export const MAX_ENTRY_WORDS = 50;

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

// The app: what a person running CtrlCenter sees or depends on.
const APP = [/^app\//, /^components\//, /^lib\//, /^public\//, /^Dockerfile$/, /^next\.config\.[cm]?[jt]s$/, /^proxy\.ts$/, /^middleware\.ts$/];
// Not what they see: tests and their fixtures.
const NOT_APP = [/\.test\.[cm]?[jt]sx?$/, /(^|\/)__fixtures__\//, /(^|\/)__tests__\//, /\.snap$/];
export const isApp = (file) => APP.some((r) => r.test(file)) && !NOT_APP.some((r) => r.test(file));

const DOCS = [/^site\/src\//, /^app\/help\//, /^lib\/help-topics\.ts$/, /^lib\/services\/(ids\.ts|catalog\/)/, /^(README|SECURITY)\.md$/];
const isDocs = (file) => DOCS.some((r) => r.test(file)) && !NOT_APP.some((r) => r.test(file));

const SAYS_NONE = /^Changelog:\s*none\b/im;
const SAYS_NO_DOCS = /^Docs:\s*none\b/im;
// A keyword, then an issue, then more issues with no keyword of their own.
const KEYWORD = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)`;
const LISTED = new RegExp(String.raw`${KEYWORD}:?\s+#(\d+)((?:\s*(?:,|and|&)\s*#\d+)+)`, "gi");
// A keyword and the issue it names, and what may stand before one on its
// line: nothing, or a list item's dash, or other references with theirs
// ("Refs #847, Closes #849").
const NAMED = new RegExp(String.raw`${KEYWORD}:?\s+#(\d+)`, "gi");
const REFERENCE = String.raw`(?:${KEYWORD}|refs?|references?|see(?: also)?|part of|related to)`;
const LEADING = new RegExp(String.raw`^\s*(?:[-*]\s+)?(?:${REFERENCE}:?\s+#\d+\s*(?:,|and|&)?\s*)*$`, "i");

// The issues a message closes when it lands, as GitHub reads it: each
// keyword's issue, wherever it stands.
export const closes = (message) => [...message.matchAll(NAMED)].map((m) => Number(m[1]));

// `added` is what the commit adds under Added and Changed in the changelog;
// `closing` is the text GitHub reads closing keywords from, the message
// itself unless told otherwise.
export function problems(message, files, added = [], closing = message) {
  const out = [];
  // What git drops from a message: its comment lines.
  const text = message
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n");
  const app = files.filter(isApp);
  if (app.length > 0 && !files.includes("CHANGELOG.md") && !SAYS_NONE.test(text)) {
    const some = app.slice(0, 3).join(", ") + (app.length > 3 ? `, and ${app.length - 3} more` : "");
    out.push(
      `It changes the app (${some}) but not CHANGELOG.md. Add a line under [Unreleased] for the people who run it, ` +
        `or, if they won't notice, say why in a trailer: "Changelog: none (a refactor)".`
    );
  }
  if (app.length > 0 && added.length > 0 && !files.some(isDocs) && !SAYS_NO_DOCS.test(text)) {
    out.push(
      `It adds or changes a feature ("${added[0].name}") but not the documentation: site/src/, or the Help in app/help/, ` +
        `which the site shows too. If there's nothing to say there, say why in a trailer: "Docs: none (the page explains itself)".`
    );
  }
  const read = closing === message ? text : closing;
  for (const m of read.matchAll(LISTED)) {
    const rest = [...m[2].matchAll(/#(\d+)/g)].map((r) => r[1]);
    out.push(
      `"${m[0].trim()}" closes only #${m[1]}: GitHub reads one issue per keyword. ` +
        `Write ${[m[1], ...rest].map((n) => `Closes #${n}`).join(", ")}.`
    );
  }
  // GitHub acts on a keyword wherever it stands (#1006): "after #991 fixed
  // #978" closed #978 though the sentence was about the past. One that's
  // meant starts its line, as "Closes #12, Closes #34" does.
  for (const line of read.split("\n")) {
    for (const m of line.matchAll(NAMED)) {
      if (LEADING.test(line.slice(0, m.index))) continue;
      out.push(
        `"${m[0]}" closes #${m[1]} when it lands, though it's in a sentence. ` +
          `If it should, put "Closes #${m[1]}" on a line of its own; if not, reword it ("fixed in …", "#${m[1]}'s fix").`
      );
    }
  }
  return out;
}

// Where CHANGELOG.md isn't in the shape the release scripts keep (#1001),
// named by its first line they'd write differently, and what to do. They
// read Unreleased's note, headings and entries, and write them back; the
// round trip leaves a changelog in this shape as it was.
export function changelogProblems(changelog) {
  let kept;
  try {
    kept = withUnreleased(changelog, unreleased(changelog));
  } catch (e) {
    return [e.message];
  }
  const was = changelog.split("\n");
  const now = kept.split("\n");
  const at = (i) => `CHANGELOG.md, line ${i + 1}`;
  const quote = (line) => `"${line.length > 60 ? `${line.slice(0, 57)}...` : line}"`;
  const stray = (i) =>
    `${at(i)}, ${quote(was[i])}, isn't part of an entry, so a release would drop it or take it for the entry above. Under a heading, each entry starts ` +
    `with "- " and its later lines are indented; a word for everyone upgrading goes at the top of [Unreleased], above its first heading.`;
  // What the round trip keeps but reads another way, or would mistake.
  const top = was.indexOf("## [Unreleased]");
  const seen = new Set();
  for (let i = top + 1; i < was.length && !was[i].startsWith("## "); i++) {
    const line = was[i];
    if (line.startsWith("### ")) {
      // A heading twice: its entries are written back under the first.
      if (seen.has(line.trim())) return [`${at(i)}: a second ${quote(line.trim())} under [Unreleased]. A heading's entries go together under it: move these up to the first.`];
      seen.add(line.trim());
    } else if (line.startsWith("#")) return [`${at(i)}, ${quote(line)}: only "### " headings go under [Unreleased] ("### Added", "### Fixed", …).`];
    else if (line.startsWith("- ") && seen.size === 0)
      return [`${at(i)}, ${quote(line)}, is an entry above [Unreleased]'s first heading: move it under its heading ("### Added", "### Fixed", …).`];
    else if (seen.size > 0 && line.trim() !== "" && !line.startsWith("- ") && !/^\s/.test(line)) return [stray(i)];
  }
  if (kept === changelog) return tooLong(changelog, was, top);
  let i = 0;
  while (was[i] === now[i]) i++;
  const line = was[i];
  const before = was.slice(0, i).findLast((l) => l.trim() !== "") ?? "";
  if (line === "" && now[i]?.startsWith("- ") && !before.startsWith("#"))
    return [`${at(i)} is a blank line between two entries. Entries under a heading sit together, with no blank line between them: remove it.`];
  if (line.trim() === "") return [`${at(i)} is a blank line too many. One blank line goes above and below a heading, and none between entries: remove it.`];
  if (now[i] === "") return [`${at(i)}, ${quote(line)}, needs a blank line above it: one goes above and below a heading.`];
  if (line.trimEnd() === now[i]) return [`${at(i)} ends in spaces: remove them.`];
  if (line.startsWith("### ")) return [`${at(i)}: ${quote(line)} has no entries under it. Remove it, or add its entries.`];
  if (!line.startsWith("- ") && !line.startsWith(" ")) return [stray(i)];
  return [`${at(i)}, ${quote(line)}: a release would write ${quote(now[i] ?? "")} there. Under [Unreleased], a heading has a blank line above and below, and its entries sit together under it.`];
}

// The entries under [Unreleased] longer than MAX_ENTRY_WORDS, each by its
// first line, with how to shorten it.
function tooLong(changelog, was, top) {
  const out = [];
  for (const { text } of unreleased(changelog)) {
    const words = text.replace(/^- /, "").split(/\s+/).filter(Boolean).length;
    if (words <= MAX_ENTRY_WORDS) continue;
    const first = text.split("\n")[0];
    const i = was.indexOf(first, top);
    const lead = first.length > 60 ? `${first.slice(0, 57)}...` : first;
    out.push(
      `CHANGELOG.md, line ${i + 1}, "${lead}", is an entry of ${words} words. An entry says what changed in ${MAX_ENTRY_WORDS} words at most: ` +
        `a bold line and a sentence. What each option does goes in the Help and on the site, and a fix says what went wrong, not how it was found (CLAUDE.md, Changelog).`
    );
  }
  return out;
}

// The changelog's shape as a commit leaves it, if it changes the changelog.
function shapeAt(rev, files) {
  if (!files.includes("CHANGELOG.md")) return [];
  try {
    return changelogProblems(git("show", `${rev}:CHANGELOG.md`));
  } catch {
    return []; // the commit took the changelog away: nothing to keep in shape
  }
}

// The entries under Added and Changed that one version of the changelog has
// and the one before it doesn't. Each is named as git show names a file.
function newFeatures(before, after) {
  const at = (rev) => {
    try {
      return features(execFileSync("git", ["show", rev], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }));
    } catch {
      return []; // no such commit, or no changelog in it
    }
  };
  // By name: two features can share an issue.
  const had = new Set(at(before).map((f) => f.name));
  return at(after).filter((f) => !had.has(f.name));
}

// A pull request is squash-merged with a message we write (#1017), so what
// it lands is what counts: its whole change against the branch it goes into,
// a trailer such as "Changelog: none" in its title, its body or any of its
// commits, and closing keywords in its title and body, which GitHub reads at
// the merge. A commit of its own that broke a rule on the way never lands,
// and isn't held against it.
/** @param {{ title?: string, body?: string, commits?: string[], files?: string[], added?: { name: string, issues: number[] }[] }} pr */
export function pullRequestProblems({ title = "", body = "", commits = [], files = [], added = [] }) {
  const said = [title, body, ...commits].join("\n\n");
  return problems(said, files, added, `${title}\n\n${body}`);
}

// What the commit about to be made is a change from (#1086): HEAD, or for
// `git commit --amend` the commit before it, since an amend makes one
// commit of that one and what's staged. git doesn't tell a hook it's
// amending, so it's read from the command that ran the hook; amending the
// first commit compares with nothing at all (the empty tree).
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/**
 * @param {string} args the git command's own arguments, as ps shows them
 * @param {(rev: string) => boolean} [exists] whether a commit is there
 */
export function commitBase(args, exists = () => true) {
  if (!args.split(/\s+/).includes("--amend")) return "HEAD";
  return exists("HEAD~1") ? "HEAD~1" : EMPTY_TREE;
}
// The hook's node replaces its shell (exec), so its parent is the git
// command. Where ps can't say, it's judged as a new commit, as before.
function parentArgs() {
  try {
    return execFileSync("ps", ["-o", "args=", "-p", String(process.ppid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

function report(where, found) {
  if (found.length === 0) return 0;
  console.error(`✋ ${where}:`);
  for (const p of found) console.error(`   - ${p}`);
  return 1;
}

function main(args) {
  const fileFlag = args.indexOf("--message-file");
  if (fileFlag >= 0) {
    // A merge being concluded carries the merged commits' own changes.
    const gitDir = git("rev-parse", "--git-dir").trim();
    if (fs.existsSync(`${gitDir}/MERGE_HEAD`)) return 0;
    const message = fs.readFileSync(args[fileFlag + 1], "utf8");
    const base = commitBase(parentArgs(), (rev) => {
      try {
        execFileSync("git", ["rev-parse", "--verify", "--quiet", rev], { stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    });
    const staged = git("diff", "--cached", "--name-only", base).split("\n").filter(Boolean);
    const found = [...problems(message, staged, newFeatures(`${base}:CHANGELOG.md`, ":CHANGELOG.md")), ...shapeAt("", staged)];
    const bad = report("This commit breaks CLAUDE.md's rules", found);
    if (bad) console.error('   (git commit --no-verify skips this, for a real exception.)');
    return bad;
  }

  if (args[0] === "--pull-request") {
    // The merge checked out, into the branch the pull request targets as it
    // is now (#1002): HEAD^1 is that branch, HEAD^2 the pull request.
    let base, tip;
    const parent = (n) => execFileSync("git", ["rev-parse", `HEAD^${n}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    try {
      base = parent(1);
      tip = parent(2);
    } catch {
      console.error("--pull-request needs the merge commit CI checks out, with two parents.");
      return 2;
    }
    // The project's own pull requests and Dependabot's land commit by
    // commit, so each commit is checked, as on a push.
    const own = ["OWNER", "MEMBER", "COLLABORATOR"].includes(process.env.PR_ASSOCIATION ?? "");
    if (own || process.env.PR_AUTHOR === "dependabot[bot]") return commitsInRange(base, tip);
    const title = process.env.PR_TITLE ?? "";
    const files = git("diff", "--name-only", base, "HEAD").split("\n").filter(Boolean);
    const commits = git("rev-list", "--no-merges", `${base}..${tip}`)
      .split("\n")
      .filter(Boolean)
      .map((sha) => git("log", "-1", "--format=%B", sha));
    const added = newFeatures(`${base}:CHANGELOG.md`, "HEAD:CHANGELOG.md");
    const found = [...pullRequestProblems({ title, body: process.env.PR_BODY ?? "", commits, files, added }), ...shapeAt("HEAD", files)];
    const bad = report(`The pull request "${title}", as it would land`, found);
    if (!bad) console.log("ok    the pull request, as it would land, keeps CLAUDE.md's commit rules");
    return bad;
  }

  const range = args[0];
  if (!range || !range.includes("..")) {
    console.error("Usage: commit-rules.mjs --message-file <file> | <base>..<head> | --pull-request");
    return 2;
  }
  const [base, head] = range.split("..");
  return commitsInRange(base, head);
}

// A merge that lands an outside pull request: "Land #12 …" (contributions
// skill, step 4).
export const LANDING = /^Land #\d+\b/;

// Each commit in base..head, merges aside, but for an outside pull
// request's landed by a merge, judged as the pull request.
function commitsInRange(base, head) {
  // A new branch, or a force push whose old head this clone hasn't got:
  // the head commit alone.
  const known = (sha) => {
    try {
      git("cat-file", "-e", `${sha}^{commit}`);
      return true;
    } catch {
      return false;
    }
  };
  const commits = /^0+$/.test(base) || !known(base) ? [head] : git("rev-list", "--no-merges", `${base}..${head}`).split("\n").filter(Boolean);
  let bad = 0;
  // An outside pull request brought up to date and landed by a merge of its
  // head (contributions skill, step 4): its own commits
  // are judged together, as the pull request (#1017), with the merge's
  // message for its title and body, not one by one, as squash-merging it
  // would have judged them.
  const landed = new Set();
  // With no base to go from (a new branch, a force push), a head that is a
  // landing is still judged as one.
  const landings =
    /^0+$/.test(base) || !known(base)
      ? LANDING.test(git("log", "-1", "--format=%B", head)) && git("rev-list", "--parents", "-n", "1", head).trim().split(" ").length > 2
        ? [head]
        : []
      : git("rev-list", "--merges", `${base}..${head}`).split("\n").filter(Boolean);
  for (const merge of landings.reverse()) {
    const message = git("log", "-1", "--format=%B", merge);
    if (!LANDING.test(message)) continue;
    const own = git("rev-list", `${merge}^1..${merge}^2`).split("\n").filter(Boolean);
    for (const sha of own) landed.add(sha);
    const [title, ...rest] = message.split("\n");
    const files = git("diff", "--name-only", `${merge}^1`, merge).split("\n").filter(Boolean);
    const found = [
      ...pullRequestProblems({
        title,
        body: rest.join("\n"),
        commits: own.map((sha) => git("log", "-1", "--format=%B", sha)),
        files,
        added: newFeatures(`${merge}^1:CHANGELOG.md`, `${merge}:CHANGELOG.md`),
      }),
      ...shapeAt(merge, files),
    ];
    bad |= report(`${merge.slice(0, 7)} ${title}`, found);
  }
  for (const sha of commits.reverse()) {
    if (landed.has(sha)) continue;
    if (git("rev-list", "--parents", "-n", "1", sha).trim().split(" ").length > 2) continue;
    // Dependabot's bumps can't write a changelog line; one that matters to
    // people running CtrlCenter (an advisory, a new Node) gets its line by
    // hand, as before.
    if (/dependabot\[bot\]@users\.noreply\.github\.com$/.test(git("log", "-1", "--format=%ae", sha).trim())) continue;
    const message = git("log", "-1", "--format=%B", sha);
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha).split("\n").filter(Boolean);
    const found = [...problems(message, files, newFeatures(`${sha}^:CHANGELOG.md`, `${sha}:CHANGELOG.md`)), ...shapeAt(sha, files)];
    bad |= report(`${sha.slice(0, 7)} ${message.split("\n")[0]}`, found);
  }
  if (!bad) console.log(`ok    ${commits.length} commit${commits.length === 1 ? " keeps" : "s keep"} CLAUDE.md's commit rules`);
  return bad;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
