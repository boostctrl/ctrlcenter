// Wait for CI on a commit, within one command's time.
//
//   node scripts/wait-ci.mjs [<commit>] [--branch <name>] [--max <seconds>]
//
// Looks at CI's own runs on the commit (HEAD by default): the ci.yml
// workflow's, not every workflow's, which the Assign workflow's runs crowd
// out (#1106); and, once CI has passed, code scanning's, where it ran. --branch narrows them to one branch's. It checks every 20
// seconds for at most --max seconds, 540 by default: a command stops at 10
// minutes, and CI takes about 6. Exits:
//   0  CI passed
//   1  CI failed: each failed job, the step it failed at, and the lines of
//      its log that say why. A step that sets up the machine (checkout,
//      npm ci, installing a browser) failing is the runner, not the code:
//      re-run the failed jobs once before looking further.
//   3  still running, or not started yet: run it again
// A request that GitHub refuses for want of a server, or that never got
// there, says nothing of CI: it's asked again, and at the end that's a 3.
//
// So a run waits in the foreground, a few minutes at a time, and isn't woken
// by a background task (land skill, step 9).
import { execFileSync } from "node:child_process";

const REPO = "repos/boostctrl/ctrlcenter";

// The run to go by: the newest of CI's own runs on the commit.
export function pickRun(runs, branch) {
  const ours = runs
    .filter((r) => r.path === ".github/workflows/ci.yml" && (!branch || r.head_branch === branch))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return ours[0] ?? null;
}

// Code scanning, which GitHub runs apart from CI (its "Analyze" runs, and
// the "CodeQL" check that says whether they found new alerts): CI passing
// said nothing of it, and Proxmox VE's pull request landed with two new
// alerts unseen (#1142). None on the commit is nothing to wait for.
export function codeScanning(checkRuns) {
  const runs = checkRuns.filter((c) => c.name === "CodeQL" || /^Analyze \(/.test(c.name ?? ""));
  if (runs.length === 0) return { state: "none" };
  if (runs.some((c) => c.status !== "completed")) return { state: "running" };
  const failed = runs.filter((c) => !["success", "neutral", "skipped"].includes(c.conclusion));
  if (failed.length > 0) return { state: "failed", says: failed.map((c) => `${c.name}: ${c.output?.title || c.conclusion}`) };
  return { state: "passed" };
}

// Steps that set up the runner rather than test the code: when one of these
// fails, the code wasn't reached.
export function isSetupStep(name) {
  return /^(Set up job|Run actions\/checkout|Run actions\/setup-node|Run npm ci|Run npx playwright-core install|Run scripts\/install-browser\.sh|Post |Complete job)/.test(name ?? "");
}

// A job's log, line by line, without its timestamps and colours.
export const plainLines = (log) =>
  String(log)
    .split("\n")
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "").replace(/\x1b\[[0-9;]*m/g, "").trimEnd());

// The lines of a job's log that say why it failed, without timestamps and
// colours: test and check failures, TypeScript and build errors, and the
// runner's own errors, at most `max` of them; the log's last lines if none
// match.
export function whyFailed(log, max = 25) {
  const lines = plainLines(log);
  const telling = /(^|\s)(FAIL|✗|×)\s|error TS\d+|\bError:|^E: |Type error|Failed to compile|##\[error\]|AssertionError|expected .+ to /;
  const hits = lines.filter((l) => telling.test(l) && !/^##\[error\]Process completed with exit code/.test(l));
  const picked = hits.length ? hits : lines.filter((l) => l && !l.startsWith("##[")).slice(-max);
  return [...new Set(picked)].slice(0, max);
}

// Whether what `gh` said of a request that failed is about the moment, not the
// request.
export const passesOver = (said) => /HTTP (429|5\d\d)|error connecting|timeout|timed out|connection re(set|fused)|no such host|unexpected EOF/i.test(said ?? "");

const gh = (path, json = true) => {
  const out = execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return json ? JSON.parse(out) : out;
};
// Null for one to ask again.
const ask = (path) => {
  try {
    return gh(path);
  } catch (e) {
    if (!passesOver(e.stderr)) throw e;
    return null;
  }
};
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

function failures(run) {
  const jobs = gh(`${REPO}/actions/runs/${run.id}/jobs?per_page=100`).jobs;
  let setupOnly = true;
  // Jobs that failed for the same reason (a type error fails the build in
  // every smoke shard) are said once.
  const byWhy = new Map();
  for (const job of jobs.filter((j) => j.conclusion === "failure" || j.conclusion === "timed_out")) {
    const step = (job.steps ?? []).find((s) => s.conclusion === "failure");
    if (!step || !isSetupStep(step.name)) setupOnly = false;
    let why;
    try {
      why = whyFailed(gh(`${REPO}/actions/jobs/${job.id}/logs`, false)).map((l) => (l.length > 300 ? `${l.slice(0, 300)}…` : l));
    } catch {
      why = ["(its log couldn't be read)"];
    }
    const key = why.join("\n");
    if (!byWhy.has(key)) byWhy.set(key, []);
    byWhy.get(key).push(`${job.name}${step ? ` at "${step.name}"` : ""} ${job.html_url}`);
  }
  for (const [why, where] of byWhy) {
    console.log(`\nFAIL  ${where.join("\n      ")}`);
    for (const line of why.split("\n")) console.log(`      ${line}`);
  }
  if (setupOnly)
    console.log(
      `\nOnly steps that set up the runner failed: re-run the failed jobs once (gh api -X POST ${REPO}/actions/runs/${run.id}/rerun-failed-jobs), then wait again.`
    );
}

async function main(args) {
  let sha = "HEAD";
  let branch = null;
  let max = 540;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--branch") branch = args[++i];
    else if (args[i] === "--max") max = Number(args[++i]);
    else if (args[i].startsWith("-")) {
      console.error("Usage: wait-ci.mjs [<commit>] [--branch <name>] [--max <seconds>]");
      return 2;
    } else sha = args[i];
  }
  // A pull request's head may not be in this clone: a whole commit id is
  // taken as it is.
  if (!/^[0-9a-f]{40}$/.test(sha)) sha = execFileSync("git", ["rev-parse", sha], { encoding: "utf8" }).trim();
  const short = sha.slice(0, 7);
  const until = Date.now() + max * 1000;
  for (;;) {
    const answer = ask(`${REPO}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=20`);
    const run = answer && pickRun(answer.workflow_runs, branch);
    if (run?.status === "completed") {
      const attempt = run.run_attempt > 1 ? ` (attempt ${run.run_attempt})` : "";
      if (run.conclusion === "success") {
        const checks = ask(`${REPO}/commits/${sha}/check-runs?per_page=100`);
        const scan = checks ? codeScanning(checks.check_runs ?? []) : { state: "running" };
        if (scan.state === "failed") {
          console.log(`FAIL  CI passed on ${short}${attempt}, but code scanning didn't:`);
          for (const line of scan.says) console.log(`      ${line}`);
          return 1;
        }
        if (scan.state !== "running") {
          console.log(`ok    CI passed on ${short}${attempt}${scan.state === "passed" ? ", and code scanning" : ""}: ${run.html_url}`);
          return 0;
        }
      } else {
        console.log(`FAIL  CI ${run.conclusion} on ${short}${attempt}: ${run.html_url}`);
        failures(run);
        return 1;
      }
    }
    if (Date.now() >= until) {
      console.log(
        !answer
          ? `wait  GitHub isn't answering just now, so nothing is known of CI on ${short}: run this again.`
          : run
            ? `wait  ${run.status === "completed" ? "Code scanning" : "CI"} on ${short} is still running after ${max} s: run this again. ${run.html_url}`
            : `wait  CI hasn't started on ${short} after ${max} s: run this again (was ${short} pushed?)`
      );
      return 3;
    }
    await sleep(Math.min(20, Math.max(1, (until - Date.now()) / 1000)));
  }
}

if (import.meta.filename === process.argv[1]) process.exit(await main(process.argv.slice(2)));
