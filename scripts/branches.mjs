// The runs' branches whose work has landed (CLAUDE.md, Who decides), deleted:
// - a gate/ branch once develop has its commit (#1119), or has each commit
//   on it under another hash, as when it was rebased before landing (#1388);
// - a wip/<issue> branch, words after the number or not, once its issue is
//   closed as completed, after the branch's last commit, and no open pull
//   request uses it.
// Nothing else is touched.
//
//   node scripts/branches.mjs            says what it would delete, and why
//   node scripts/branches.mjs --delete   deletes it
//
// Run by .github/workflows/branches.yml each time CI passes on develop. It
// compares commits in this clone, which it fetches the gate/ branches into.
import { execFileSync } from "node:child_process";
import { closingRefs, gh, REPO } from "./claims.mjs";

// The issue a wip/ branch is named for: its number, alone or with words
// after it (wip/1094-theme-names), but not a version's or a date's.
export function issueOf(branch) {
  const n = branch.match(/^wip\/(\d+)(?:[-_][a-z].*)?$/i)?.[1];
  return n ? Number(n) : null;
}

const run = (cwd, args, input) => execFileSync("git", args, { cwd, input, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });

// The commits `to` has and `from` doesn't, newest first, each with its
// patch's id: the same for the same change on another base. A merge, or a
// commit that changes nothing, has none.
function commits(cwd, from, to) {
  const ids = new Map(
    run(cwd, ["patch-id", "--stable"], run(cwd, ["log", "-p", "--no-merges", "--no-color", "--no-ext-diff", `${from}..${to}`]))
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(" ").reverse())
  );
  return run(cwd, ["log", "-z", "--format=%H%x1f%ct%x1f%at%x1f%s%x1f%B", `${from}..${to}`])
    .split("\0")
    .filter(Boolean)
    .map((l) => {
      const [sha, at, written, subject, message] = l.split("\x1f");
      return { sha, at: Number(at), written, subject, closes: closingRefs(message), patch: ids.get(sha) ?? null };
    });
}

// Where each commit of `sha` that `develop` lacks is in `develop`: one with
// the same patch, or else the same commit reworked, as a rebase that met a
// conflict or an amend leaves it: the same subject, committed since, and
// written at the same moment or closing an issue the other does. The subject
// alone could be another's ("Fix the smoke"), whose work never landed. One of
// develop's stands for one of them only. `by` is null for one it hasn't.
export function counterparts(sha, develop, cwd = process.cwd()) {
  const found = commits(cwd, develop, sha).map((c) => ({ ...c, by: null, how: null }));
  let since = found.length ? commits(cwd, sha, develop) : [];
  const match = (how, same) => {
    for (const c of found) {
      const d = c.by ? null : since.find((other) => same(c, other));
      if (!d) continue;
      Object.assign(c, { by: d.sha, how });
      since = since.filter((other) => other !== d);
    }
  };
  match("the same patch", (c, d) => c.patch !== null && d.patch === c.patch);
  match("reworked", (c, d) => d.subject === c.subject && d.at >= c.at && (d.written === c.written || c.closes.some((n) => d.closes.includes(n))));
  return found;
}

// What becomes of a gate/ branch, from where its commits are in develop.
export function gateVerdict(sha, found) {
  const missing = found.filter((c) => !c.by).map((c) => `${c.sha.slice(0, 7)} "${c.subject}"`);
  if (missing.length)
    return { gone: false, why: `develop doesn't have ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}` };
  if (found.length === 0) return { gone: true, why: `develop has ${sha.slice(0, 7)}` };
  return { gone: true, why: `develop has it as ${found.map((c) => `${c.by.slice(0, 7)} for ${c.sha.slice(0, 7)} (${c.how})`).join(", ")}` };
}

// What becomes of a wip/ branch, from its issue, the number of open pull
// requests that use it and when its last commit was made: one made after the
// issue closed is something else's (wip/3-way-merge isn't #3's).
export function wipVerdict(issue, pulls, last) {
  if (!issue) return { gone: false, why: "not named for an issue" };
  if (issue.state === "closed" && !(Date.parse(last) <= Date.parse(issue.closed_at)))
    return { gone: false, why: `its last commit came after #${issue.number} closed` };
  const done = issue.state === "closed" && issue.state_reason === "completed";
  const state = issue.state === "closed" ? `closed as ${issue.state_reason ?? "nothing said"}` : issue.state;
  return { gone: done && pulls === 0, why: `#${issue.number} is ${state}${pulls ? `, with ${pulls} open pull request${pulls === 1 ? "" : "s"}` : ""}` };
}

function main(args) {
  if (args.some((a) => a !== "--delete")) {
    console.error("Usage: branches.mjs [--delete]");
    return 2;
  }
  const really = args.includes("--delete");
  // Asked for without the trailing slash, which a cloud session's proxy
  // refuses, and so filtered by name: heads/gate also matches a branch
  // named gatekeeper.
  const refs = (prefix) =>
    gh(`${REPO}/git/matching-refs/heads/${prefix}`)
      .map((r) => ({ name: r.ref.replace("refs/heads/", ""), sha: r.object.sha }))
      .filter((r) => r.name.startsWith(`${prefix}/`));

  let failed = 0;
  const settle = (name, judge) => {
    let verdict;
    try {
      verdict = judge();
    } catch (e) {
      failed = 1;
      console.log(`Kept ${name}: couldn't be looked at: ${String(e.stderr || e.message).trim().split("\n")[0]}`);
      return;
    }
    if (!verdict.gone) return console.log(`Kept ${name}: ${verdict.why}`);
    if (!really) return console.log(`Would delete ${name}: ${verdict.why}`);
    try {
      execFileSync("gh", ["api", "-X", "DELETE", `${REPO}/git/refs/heads/${name}`], { stdio: ["ignore", "ignore", "pipe"] });
      console.log(`Deleted ${name}: ${verdict.why}`);
    } catch (e) {
      failed = 1;
      console.log(`Couldn't delete ${name}: ${String(e.stderr || e.message).trim().split("\n")[0]}`);
    }
  };

  const gates = refs("gate");
  const develop = gh(`${REPO}/git/ref/heads/develop`).object.sha;
  if (gates.length) run(undefined, ["fetch", "--quiet", "origin", develop, ...gates.map((g) => g.sha)]);
  for (const { name, sha } of gates) settle(name, () => gateVerdict(sha, counterparts(sha, develop)));
  for (const { name, sha } of refs("wip"))
    settle(name, () => {
      const n = issueOf(name);
      if (!n) return wipVerdict(null);
      return wipVerdict(gh(`${REPO}/issues/${n}`), gh(`${REPO}/pulls?head=boostctrl:${name}&state=open`).length, gh(`${REPO}/commits/${sha}`).commit.committer.date);
    });
  return failed;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
