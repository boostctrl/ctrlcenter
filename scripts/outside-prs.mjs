// The open pull requests from outside the project, oldest first, for the
// contributions and triage runs (#1115).
//
//   node scripts/outside-prs.mjs
//
// For each: its head and labels, the issues it closes, our last review and
// whether that's of its head, its CI and whether it waits to be started,
// whether it merges, whose turn it is, and when a nudge or the end of the
// wait is due. `claims.mjs --waiting` says what waits on us; this says where
// each one stands. Reads only.
import { REPO, answers, gh, outsidePulls, pushedAt, saidOn } from "./claims.mjs";

const DAY = 24 * 3_600_000;
// The contributions skill, step 4: a friendly nudge, and then finishing or
// closing it.
const NUDGE = 14;
const END = 30;

// How our last review stands, one with a verdict before a remark: `said` is claims.mjs's.
export function lastReview(said, head) {
  const reviews = said.filter((s) => s.ours && s.review).sort((a, b) => a.at - b.at);
  const review = reviews.findLast((r) => r.state !== "COMMENTED") ?? reviews.at(-1);
  if (!review) return "not reviewed";
  const verdict = { APPROVED: "approved", CHANGES_REQUESTED: "changes asked for", DISMISSED: "dismissed" }[review.state] ?? "commented on";
  return `${verdict} at ${review.commit.slice(0, 7)}${review.commit === head ? "" : ", not its head"}`;
}

// CI's own runs on the head. GitHub holds a newcomer's until it's started.
export function ciOf(runs) {
  const ci = runs.filter((r) => r.path === ".github/workflows/ci.yml").sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (runs.some((r) => r.conclusion === "action_required")) return "waits to be started";
  if (!ci) return "hasn't run";
  return ci.status === "completed" ? ci.conclusion : "running";
}

// Whose turn it is. Its author's from our last review that asked for changes,
// for as long as they've neither written nor pushed since: a nudge of ours
// doesn't start the wait again.
export function turn({ pushed, said }, now) {
  const asked = said.filter((s) => s.ours && s.review && s.state === "CHANGES_REQUESTED").sort((a, b) => a.at - b.at).at(-1);
  if (!asked) return "ours";
  const theirs = Math.max(pushed, ...said.filter((s) => !s.ours).map((s) => s.at));
  if (theirs > asked.at) return "ours: they've answered since";
  const days = Math.floor((now - asked.at) / DAY);
  const on = (after) => new Date(asked.at + after * DAY).toISOString().slice(0, 10);
  const nudged = said.some((s) => s.at > asked.at + (NUDGE - 1) * DAY && answers(s));
  const next = days >= END ? "finish or close it NOW" : nudged ? `nudged, finish or close it on ${on(END)}` : days >= NUDGE ? "nudge NOW" : `nudge on ${on(NUDGE)}`;
  return `its author's, for ${days} days: ${next}`;
}

function main() {
  const now = Date.now();
  const pulls = outsidePulls().sort((a, b) => a.opened - b.opened);
  if (!pulls.length) console.log("ok    no pull request from outside is open");
  for (const p of pulls) {
    // GitHub works out whether it merges when asked, so the first answer may
    // be that it doesn't know yet.
    let merges = gh(`${REPO}/pulls/${p.number}`).mergeable_state;
    if (merges === "unknown") merges = gh(`${REPO}/pulls/${p.number}`).mergeable_state;
    const said = saidOn(p.number);
    const runs = gh(`${REPO}/actions/runs?head_sha=${p.head}&per_page=100`).workflow_runs;
    console.log(`#${p.number} ${p.title} (${p.author})`);
    console.log(`      head ${p.head.slice(0, 7)}${p.labels.length ? ` [${p.labels.join(", ")}]` : ""}, closes ${p.closes.map((n) => `#${n}`).join(", ") || "nothing"}`);
    console.log(`      review: ${lastReview(said, p.head)}; CI: ${ciOf(runs)}; ${merges === "dirty" ? "CONFLICTS with develop" : merges === "unknown" ? "GitHub hasn't said whether it merges" : "merges"}`);
    console.log(`      turn: ${turn({ pushed: pushedAt(p.head), said }, now)}`);
  }
  return 0;
}

if (import.meta.filename === process.argv[1]) process.exit(main());
