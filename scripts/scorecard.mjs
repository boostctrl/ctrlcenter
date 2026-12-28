// How a week went against its plan (#1276), for the top of Sunday's report.
//
//   node scripts/scorecard.mjs [--since <ISO time>]
//
// Since the last release, or the time given: what the week's tracker planned
// and what of it is done, the issues opened and closed, the open bugs, the
// patches the last release needed, how many integrations there are, what the
// last persona audit found beside the one before, and the scheduled runs
// that posted no report. Reads only, and prints Markdown for the report.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runnerImport } from "vite";
import { gh, REPO } from "./claims.mjs";
import { plan } from "./release-checks.mjs";
import { commentsSince, missing } from "./reports.mjs";

const HOUR = 3_600_000;
const OUTSIDE = (i) => !["OWNER", "MEMBER", "COLLABORATOR"].includes(i.author_association) && i.user?.type !== "Bot";
const labelled = (i, name) => i.labels.some((l) => l.name === name);

// The checklist in a tracker's description: what's ticked and what isn't,
// numbered items ("5. - [x] #823 …") among them, each with the issues it names.
export function checklist(body) {
  return [...(body ?? "").matchAll(/^\s*(?:\d+\.\s+)?[-*]\s+\[([ xX])\]\s+(.*)$/gm)].map(([, mark, text]) => ({
    done: mark !== " ",
    text: text.trim(),
    issues: [...text.matchAll(/#(\d+)/g)].map((m) => Number(m[1])),
  }));
}

// What was opened and closed since then, pull requests aside. What the
// tracker names is planned; the rest came up on the way.
export function movement(issues, planned, since) {
  const own = issues.filter((i) => !i.pull_request);
  const opened = own.filter((i) => Date.parse(i.created_at) >= since);
  const closed = own.filter((i) => i.closed_at && Date.parse(i.closed_at) >= since && i.state_reason !== "not_planned" && i.state_reason !== "duplicate");
  const inPlan = (i) => planned.has(i.number);
  return {
    opened: opened.length,
    outside: opened.filter(OUTSIDE).length,
    closed: closed.length,
    closedPlanned: closed.filter(inPlan).length,
  };
}

// The last minor release, and the patches of it since. Candidates aren't
// releases people run.
export function patches(releases) {
  const out = releases
    .filter((r) => !r.prerelease && !r.draft)
    .map((r) => ({ at: Date.parse(r.published_at), v: r.tag_name.replace(/^v/, "").split(".").map(Number) }))
    .sort((a, b) => b.at - a.at);
  const minor = out.find((r) => r.v[2] === 0);
  if (!minor) return null;
  return { version: minor.v.join("."), patches: out.filter((r) => r.v[0] === minor.v[0] && r.v[1] === minor.v[1] && r.v[2] > 0).map((r) => r.v.join(".")) };
}

// An audit's findings are filed together, over a day or two; a finding or
// two on their own are another run's. The latest audit first, with how many
// of its findings say a persona was blocked.
export function audits(findings) {
  const out = [];
  for (const i of [...findings].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const at = Date.parse(i.created_at);
    const last = out.at(-1);
    if (last && last.from - at < 36 * HOUR) {
      last.from = at;
      last.issues.push(i);
    } else out.push({ from: at, issues: [i] });
  }
  const blocked = (i) => (i.body ?? "").split("\n").some((l) => /persona/i.test(l) && /(?<!nearly )\bblocked\b/i.test(l));
  return out.filter((a) => a.issues.length >= 5).map((a) => ({ day: new Date(a.from).toISOString().slice(0, 10), findings: a.issues.length, blocked: a.issues.filter(blocked).length }));
}

// What try-outs left and nobody has planned or closed yet (the maintainer,
// December 28): the open issues labelled follow-up, and the items still
// unticked in them.
export function followUps(open) {
  const left = open.filter((i) => labelled(i, "follow-up"));
  return { issues: left.length, items: left.reduce((n, i) => n + ((i.body ?? "").match(/^\s*[-*] \[ \]/gm) ?? []).length, 0) };
}

export function lines({ tracker, items, moved, bugs, follow = { issues: 0, items: 0 }, last, integrations, audit, gone }) {
  const done = items.filter((i) => i.done).length;
  const left = items.filter((i) => !i.done);
  return [
    tracker ? `- **Planned** (#${tracker.number}): ${done} of ${items.length} done${left.length ? `. Not done: ${left.map((i) => (i.issues.length ? i.issues.map((n) => `#${n}`).join(", ") : i.text)).join("; ")}` : ""}` : "- **Planned**: no open tracker",
    `- **Issues**: ${moved.opened} opened (${moved.outside} from outside), ${moved.closed} closed (${moved.closedPlanned} on the tracker, ${moved.closed - moved.closedPlanned} not)`,
    `- **Open bugs**: ${bugs}`,
    `- **Open follow-ups**: ${follow.issues} issues, ${follow.items} items unticked`,
    last ? `- **Patches since ${last.version}**: ${last.patches.length ? last.patches.join(", ") : "none"}` : "- **Patches**: no release found",
    `- **Integrations**: ${integrations}`,
    audit.length
      ? `- **Persona audit** of ${audit[0].day}: findings ${audit[0].findings}, blocking ${audit[0].blocked}${audit[1] ? ` (the one before, ${audit[1].day}: ${audit[1].findings}, blocking ${audit[1].blocked})` : ""}`
      : "- **Persona audit**: none found",
    `- **Runs without a report**: ${gone.length ? gone.map((g) => `${g.name}, ${g.day}`).join("; ") : "none"}`,
  ];
}

function pages(at) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = gh(`${REPO}/${at}&per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

async function main(args) {
  const now = Date.now();
  const releases = gh(`${REPO}/releases?per_page=30`);
  const latest = releases.filter((r) => !r.prerelease && !r.draft).map((r) => Date.parse(r.published_at));
  const since = args[0] === "--since" ? Date.parse(args[1] ?? "") : Math.max(...latest);
  if (Number.isNaN(since) || (args.length && args[0] !== "--since")) {
    console.error("Usage: scorecard.mjs [--since <ISO time>]");
    return 2;
  }
  const root = path.resolve(import.meta.dirname, "..");
  const open = pages("issues?state=open").filter((i) => !i.pull_request);
  // The week's: the earliest of the open milestones that has one.
  const tracker = open.filter((i) => /^Tracker:/.test(i.title) && i.milestone && i.milestone.title !== "Backlog").sort((a, b) => a.milestone.number - b.milestone.number)[0];
  const items = checklist(tracker?.body);
  const planned = new Set(items.flatMap((i) => i.issues));
  const { module } = await runnerImport(path.join(root, "lib/services/ids.ts"), { root, configFile: false, logLevel: "error" });
  const out = lines({
    tracker,
    items,
    moved: movement(pages(`issues?state=all&since=${new Date(since).toISOString()}`), planned, since),
    bugs: open.filter((i) => labelled(i, "bug")).length,
    follow: followUps(open),
    last: patches(releases),
    integrations: module.SERVICE_IDS.length,
    audit: audits(pages("issues?state=all&labels=persona-audit").filter((i) => !i.pull_request)),
    gone: missing(commentsSince(since - 12 * HOUR), plan(readFileSync(path.join(root, "docs/DIRECTION.md"), "utf8"), now), now, now - since),
  });
  console.log(`**Scorecard**, since ${new Date(since).toISOString().slice(0, 16).replace("T", " ")} UTC\n\n${out.join("\n")}`);
  return 0;
}

if (import.meta.filename === process.argv[1]) process.exit(await main(process.argv.slice(2)));
