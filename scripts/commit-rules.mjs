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
//
// Two ways in, one set of rules:
//
//   node scripts/commit-rules.mjs --message-file <file>
//       the commit-msg hook (.githooks/commit-msg): the message about to be
//       used, and the files staged for it
//   node scripts/commit-rules.mjs <base>..<head>
//       CI: every commit in the range, merges aside
//
// Exits 1 with what to change when a rule is broken.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { features } from "./release-checks.mjs";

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

// `added` is what the commit adds under Added and Changed in the changelog.
export function problems(message, files, added = []) {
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
  for (const m of text.matchAll(LISTED)) {
    const rest = [...m[2].matchAll(/#(\d+)/g)].map((r) => r[1]);
    out.push(
      `"${m[0].trim()}" closes only #${m[1]}: GitHub reads one issue per keyword. ` +
        `Write ${[m[1], ...rest].map((n) => `Closes #${n}`).join(", ")}.`
    );
  }
  return out;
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
    const staged = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
    const bad = report("This commit breaks CLAUDE.md's rules", problems(message, staged, newFeatures("HEAD:CHANGELOG.md", ":CHANGELOG.md")));
    if (bad) console.error('   (git commit --no-verify skips this, for a real exception.)');
    return bad;
  }

  const range = args[0];
  if (!range || !range.includes("..")) {
    console.error("Usage: commit-rules.mjs --message-file <file> | <base>..<head>");
    return 2;
  }
  let [base, head] = range.split("..");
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
  for (const sha of commits.reverse()) {
    if (git("rev-list", "--parents", "-n", "1", sha).trim().split(" ").length > 2) continue;
    // Dependabot's bumps can't write a changelog line; one that matters to
    // people running CtrlCenter (an advisory, a new Node) gets its line by
    // hand, as before.
    if (/dependabot\[bot\]@users\.noreply\.github\.com$/.test(git("log", "-1", "--format=%ae", sha).trim())) continue;
    const message = git("log", "-1", "--format=%B", sha);
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha).split("\n").filter(Boolean);
    bad |= report(`${sha.slice(0, 7)} ${message.split("\n")[0]}`, problems(message, files, newFeatures(`${sha}^:CHANGELOG.md`, `${sha}:CHANGELOG.md`)));
  }
  if (!bad) console.log(`ok    ${commits.length} commit${commits.length === 1 ? " keeps" : "s keep"} CLAUDE.md's commit rules`);
  return bad;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
