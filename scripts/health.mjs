// The project's health in one call, for the daily run (#1115).
//
//   node scripts/health.mjs [--since <ISO time>]
//
// One line for each thing the daily-run skill's step 2 asks about: CI on
// develop, the CI runs that failed by chance since --since (flakes.mjs), the
// last nightly that built an image, pull requests open to
// everyone, Dependabot's that wait for a person, the Release and Docs runs
// since --since (36 hours ago, by default), whether the scheduled workflows
// ran, and the wip/ and gate/ branches left. LOOK is one that needs looking
// at, and the skill says what to do about it. Reads only. Exits 1 when any
// does.
import { issueOf } from "./branches.mjs";
import { gh, REPO } from "./claims.mjs";
import { flakes } from "./flakes.mjs";
import { pickRun } from "./wait-ci.mjs";

const HOUR = 3_600_000;
// How long ago each scheduled workflow should have run at most.
const SCHEDULED = { claims: 36, cleanup: 8 * 24, services: 8 * 24 };

const ago = (at, now) => {
  const hours = (now - Date.parse(at)) / HOUR;
  return hours < 48 ? `${hours.toFixed(1)}h ago` : `${Math.floor(hours / 24)} days ago`;
};
const line = (look, what, says) => ({ look, text: `${look ? "LOOK" : "ok  "}  ${what.padEnd(12)}${says}` });

export function ciLine(run, sha) {
  const at = sha.slice(0, 7);
  if (!run) return line(true, "CI", `none has started on develop's ${at}`);
  if (run.status !== "completed") return line(false, "CI", `still running on develop's ${at}: ${run.html_url}`);
  return line(run.conclusion !== "success", "CI", `${run.conclusion} on develop's ${at}: ${run.html_url}`);
}

// Most nightly runs pass having skipped their image, and one whose Firefox job
// failed has built it (#1540), so a run says it did only by its image job.
export const builtImage = (jobs) => jobs.some((j) => /^(image|build|publish)/i.test(j.name) && j.conclusion === "success");

// Release and Docs: what failed or was cancelled since `since`, or how the
// last one went.
export function runsLine(what, runs, since, now) {
  const bad = runs.filter((r) => ["failure", "cancelled", "timed_out", "startup_failure"].includes(r.conclusion) && Date.parse(r.updated_at) >= since);
  if (bad.length) return line(true, what, bad.map((r) => `${r.conclusion} on ${r.head_branch}, ${ago(r.updated_at, now)}: ${r.html_url}`).join("; "));
  return line(false, what, runs[0] ? `none failed; the last was ${ago(runs[0].updated_at, now)}` : "has never run");
}

// A scheduled workflow: its last run on its schedule or by hand, and whether
// that failed or is overdue.
export function scheduledLine(what, runs, hours, now) {
  const last = runs.find((r) => r.event === "schedule" || r.event === "workflow_dispatch");
  if (!last) return line(true, what, "hasn't run on its schedule");
  const overdue = now - Date.parse(last.created_at) > hours * HOUR;
  const failed = last.status === "completed" && last.conclusion !== "success";
  const says = `${last.conclusion ?? last.status}, ${ago(last.created_at, now)}`;
  return line(overdue || failed, what, `${says}${overdue ? `: overdue, start it by hand` : ""}${failed ? `: ${last.html_url}` : ""}`);
}

// A wip/ branch, by the state of the issue it's named for.
export function branchLine(name, issue) {
  if (!issue) return line(true, "branch", `${name}: named for no issue`);
  const done = issue.state === "closed" && issue.state_reason === "completed";
  return line(done, "branch", `${name}: #${issue.number} is ${issue.state}${done ? ", but the Branches workflow hasn't taken it (scripts/branches.mjs says why)" : ""}`);
}

function lastBuilt(now) {
  const runs = gh(`${REPO}/actions/workflows/nightly.yml/runs?per_page=40&status=completed`).workflow_runs;
  for (const run of runs)
    if (builtImage(gh(`${REPO}/actions/runs/${run.id}/jobs?per_page=100`).jobs))
      return line(now - Date.parse(run.created_at) > 48 * HOUR, "nightly", `last built ${run.head_sha.slice(0, 7)}, ${ago(run.created_at, now)}`);
  return line(true, "nightly", `none of its last ${runs.length} runs built an image`);
}

function nightlyFailures(since, now) {
  const failed = gh(`${REPO}/actions/workflows/nightly.yml/runs?per_page=20&status=failure`).workflow_runs.filter((r) => Date.parse(r.created_at) >= since);
  return failed.length ? [line(true, "nightly", failed.map((r) => `failed on ${r.head_sha.slice(0, 7)}, ${ago(r.created_at, now)}: ${r.html_url}`).join("; "))] : [];
}

function branches() {
  const refs = (prefix) => gh(`${REPO}/git/matching-refs/heads/${prefix}`).map((r) => ({ name: r.ref.replace("refs/heads/", ""), sha: r.object.sha }));
  const out = refs("wip").map(({ name }) => {
    const n = issueOf(name);
    return branchLine(name, n ? gh(`${REPO}/issues/${n}`) : null);
  });
  const gates = refs("gate").filter(({ sha }) => !["behind", "identical"].includes(gh(`${REPO}/compare/develop...${sha}?per_page=1`).status));
  if (gates.length) out.push(line(false, "branch", `${gates.length} gate/ that develop doesn't have: ${gates.map((g) => g.name.slice(5, 12)).join(", ")}`));
  return out;
}

function main(args) {
  const now = Date.now();
  const at = args.indexOf("--since");
  const since = at === -1 ? now - 36 * HOUR : Date.parse(args[at + 1] ?? "");
  if (Number.isNaN(since) || (args.length && at !== 0)) {
    console.error("Usage: health.mjs [--since <ISO time>]");
    return 2;
  }
  const workflow = (name, count = 10) => gh(`${REPO}/actions/workflows/${name}.yml/runs?per_page=${count}`).workflow_runs;
  // One that can't be read is said, and the rest still are.
  const checks = {
    CI: () => {
      const sha = gh(`${REPO}/commits/develop`).sha;
      return [ciLine(pickRun(gh(`${REPO}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=20`).workflow_runs, "develop"), sha)];
    },
    // Said when there's none, for the report's CI line to say so.
    "by chance": () => {
      const lines = flakes(since);
      return lines.length ? lines.map((l) => line(!l.filed, "by chance", l.text)) : [line(false, "by chance", "no CI run failed that passed again on the same code")];
    },
    nightly: () => [lastBuilt(now), ...nightlyFailures(since, now)],
    "open to": () => {
      const policy = gh(REPO).pull_request_creation_policy;
      return [line(policy !== "all", "open to", `pull requests are open to ${policy === "all" ? "everyone" : policy}`)];
    },
    Dependabot: () => {
      const pulls = gh(`${REPO}/pulls?state=open&per_page=100`).filter((p) => p.user?.login === "dependabot[bot]");
      return pulls.length ? pulls.map((p) => line(true, "Dependabot", `#${p.number} ${p.title}`)) : [line(false, "Dependabot", "no pull request open")];
    },
    Release: () => [runsLine("Release", workflow("release"), since, now)],
    Docs: () => [runsLine("Docs", workflow("docs"), since, now)],
    ...Object.fromEntries(Object.entries(SCHEDULED).map(([name, hours]) => [name, () => [scheduledLine(name, workflow(name), hours, now)]])),
    branch: branches,
  };
  let look = 0;
  for (const [what, check] of Object.entries(checks)) {
    let lines;
    try {
      lines = check();
    } catch (e) {
      lines = [line(true, what, `couldn't be read: ${String(e.stderr || e.message).trim().split("\n")[0]}`)];
    }
    for (const l of lines) {
      console.log(l.text);
      if (l.look) look = 1;
    }
  }
  return look;
}

if (import.meta.filename === process.argv[1]) process.exit(main(process.argv.slice(2)));
