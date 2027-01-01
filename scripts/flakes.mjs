// CI runs that failed on code that also passed (#1464): a test that fails now
// and then, or the machine.
//
//   node scripts/flakes.mjs [--since <ISO time>]
//
// Looks at CI's runs on develop, a gate/ branch or a pull request. One that
// failed, or that somebody stopped after it hung, and passed when it was run
// again, or in another run of the same files, failed by chance. Each is named
// by its test, or by its step where no test failed, with the job and the run,
// for those whose second run was since --since (a day ago, by default). Then
// the issue labelled `ci` that names it, open or closed since, or the title to
// file one under.
// health.mjs runs it for the daily run. Reads only. Exits 1 when one has no
// issue.
//
// It says so and nothing more: a skip or a retry in CI would hide one.
import { execFileSync } from "node:child_process";
import { gh, REPO } from "./claims.mjs";
import { isSetupStep, plainLines } from "./wait-ci.mjs";

const MIB = 1024 * 1024;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// How long before --since a run may have started and count: one that failed
// on a Friday can be run again on Monday.
const BACK = 4 * DAY;
// CI's longest job takes some 9 minutes. One stopped before that made way for
// a newer push; one stopped later had hung.
const HUNG = 15 * MIN;

const pull = (run) => /^pull_request/.test(run.event);
const ours = (run) => pull(run) || /^(develop$|gate\/)/.test(run.head_branch ?? "");

// The tries that failed and whose code passed in another, before or after.
// `tries` are { run, tree, pull, conclusion, at }, one for each time a run was
// tried. A pull request's is tested merged with develop as it was then, so one
// that failed needs its own run to pass: its files alone passing says nothing
// of the two together. Those known before `since` were an earlier day's.
export function byChance(tries, since) {
  return tries.filter((t) => {
    if (!["failure", "timed_out", "cancelled"].includes(t.conclusion)) return false;
    const passed = tries.filter((p) => p.conclusion === "success" && (p.run === t.run || (!t.pull && p.tree === t.tree)));
    // Known once it had both failed and passed.
    return passed.length > 0 && Math.max(t.at, Math.min(...passed.map((p) => p.at))) >= since;
  });
}

// The jobs of a try that failed or hung.
export const failedJobs = (jobs) =>
  jobs.filter((j) => ["failure", "timed_out"].includes(j.conclusion) || (j.conclusion === "cancelled" && Date.parse(j.completed_at) - Date.parse(j.started_at) >= HUNG));

// A test's name as it can go in an issue's title and on a command line,
// quoted either way: an outside pull request's is its author's words.
const ODD = /[^\p{L}\p{N} .,:;/’()<>_+=#%&?[\]-]+/gu;
export const plainName = (s) => s.replaceAll("'", "’").replace(ODD, " ").replace(/ {2,}/g, " ").trim().slice(0, 160);

// What failed in a job, a name each: the tests its log names, else the test
// file that was running at an error outside any test, else its step.
export function whatFailed(job, log) {
  const lines = plainLines(log);
  const found = new Set();
  for (const l of lines) {
    // Vitest's: " FAIL   node  lib/a.test.ts > a group > the test".
    const test = l.match(/^\s*FAIL\s+(?:\S+\s+)?(\S+\.test\.tsx?)(?: > (.+))?/);
    if (test) found.add(test[2] ? `${test[1]}: ${test[2].split(" > ").at(-1)}` : test[1]);
    else {
      // The smoke's: "FAIL  accounts: the welcome was offered again".
      const smoke = l.match(/^FAIL {2}(\S.*)$/);
      if (smoke) found.add(`smoke, ${smoke[1]}`);
    }
  }
  if (found.size === 0) for (const l of lines) {
    const file = l.match(/^This error originated in "([^"]+)" test file/);
    if (file) found.add(`${file[1]}: an error outside its tests`);
  }
  if (found.size) return [...new Set([...found].map(plainName))];
  // A pull request can rename a step or a job too.
  const step = (job.steps ?? []).find((s) => ["failure", "timed_out", "cancelled"].includes(s.conclusion));
  const name = step?.name.replace(/^Run /, "");
  return [`${name ? `${plainName(name)}, in ` : ""}${plainName(job.name)}${job.conclusion === "cancelled" ? ", hung" : step && isSetupStep(step.name) ? " (the machine's setup)" : ""}`];
}

// The issue that names it, by the test's own name, or by the file or step
// it's known by when it has none: an open one, or one closed since it failed,
// as a fix landed.
export function issueFor(what, at, issues) {
  const plain = (s) => String(s ?? "").replace(/[`"“”'’]/g, "").replace(ODD, " ").replace(/\s+/g, " ").toLowerCase();
  const name = plain(what.match(/^smoke, (.+)$/)?.[1] ?? what.match(/^\S+\.test\.tsx?: (?!an error outside)(.+)$/)?.[1] ?? what.split(/, in |: | \(|, hung/)[0]);
  const named = issues.filter((i) => plain(`${i.title}\n${i.body}`).includes(name));
  return named.find((i) => i.state === "open") ?? named.find((i) => Date.parse(i.closed_at) >= at) ?? null;
}

// One line for each thing that failed by chance, most often first. `found` are
// { what, at, url }.
export function report(found, issues) {
  const by = new Map();
  for (const f of found) by.set(f.what, [...(by.get(f.what) ?? []), f]);
  return [...by]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([what, times]) => {
      const issue = issueFor(what, Math.max(...times.map((t) => t.at)), issues);
      const says = !issue ? `file it, labelled ci: "Fails now and then in CI: ${what}"` : issue.state === "open" ? `#${issue.number} has it` : `#${issue.number} mended it since`;
      return { filed: !!issue, text: `${what}: failed by chance ${times.length === 1 ? "once" : `${times.length} times`}; ${says}. ${times.map((t) => t.url).join(" ")}` };
    });
}

// The above, from GitHub.
export function flakes(since) {
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const some = gh(`${REPO}/actions/workflows/ci.yml/runs?created=%3E%3D${new Date(since - BACK).toISOString().slice(0, 19)}Z&per_page=100&page=${page}`).workflow_runs;
    runs.push(...some.filter(ours));
    if (some.length < 100) break;
  }
  const tries = [];
  for (const run of runs) {
    const of = (r, n) => ({ run: run.id, n, tree: run.head_commit?.tree_id, pull: pull(run), conclusion: r.conclusion, at: Date.parse(r.updated_at) });
    if (run.status === "completed") tries.push(of(run, run.run_attempt));
    // GitHub's list has only a run's last try.
    for (let n = 1; n < run.run_attempt; n++) tries.push(of(gh(`${REPO}/actions/runs/${run.id}/attempts/${n}`), n));
  }
  const found = [];
  for (const { run, n, at } of byChance(tries, since))
    for (const job of failedJobs(gh(`${REPO}/actions/runs/${run}/attempts/${n}/jobs?per_page=100`).jobs)) {
      let log = "";
      try {
        log = execFileSync("gh", ["api", `${REPO}/actions/jobs/${job.id}/logs`], { encoding: "utf8", maxBuffer: 256 * MIB, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        // GitHub keeps logs for 90 days, and its step is known without one.
      }
      for (const what of whatFailed(job, log)) found.push({ what, at, url: job.html_url });
    }
  return report(found, found.length ? gh(`${REPO}/issues?labels=ci&state=all&per_page=100`) : []);
}

function main(args) {
  const since = args[0] === "--since" ? Date.parse(args[1] ?? "") : Date.now() - DAY;
  if (Number.isNaN(since) || (args.length && args[0] !== "--since")) {
    console.error("Usage: flakes.mjs [--since <ISO time>]");
    return 2;
  }
  const lines = flakes(since);
  if (lines.length === 0) console.log("ok    no CI run failed by chance");
  for (const l of lines) console.log(`${l.filed ? "ok  " : "LOOK"}  ${l.text}`);
  return lines.some((l) => !l.filed) ? 1 : 0;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
