// Which scheduled runs ended without their report (#1277).
//
//   node scripts/reports.mjs
//
// A run that a usage limit, a crash or its setup stops still reads as one
// that worked: December 19's security pass was gone for 13 hours before
// anyone looked. Each run that always posts a report on the week's tracker
// has a time in New York it should be there by. This names the ones since
// 36 hours ago that aren't:
//
//   NEW   due within the last 3 hours: triage, which runs every two, tells
//         the maintainer
//   gone  due before that: told already, and the daily run's report says so
//
// Triage and the review run post nothing when nothing waits, so their
// silence says nothing. Reads only. Exits 1 when any is missing.
import { readFileSync } from "node:fs";
import { gh, REPO } from "./claims.mjs";
import { plan } from "./release-checks.mjs";

const HOUR = 3_600_000;
const NEW = 3 * HOUR;
const BACK = 36 * HOUR;

// Hours in New York: when each starts, and when its report should be there.
// Friday's daily run has the persona audit (#1281) and Sunday's gets the
// release ready, which take longer.
const RUNS = [
  { name: "Daily run", days: [1, 2, 3, 4, 6], from: 1, by: 6 },
  { name: "Daily run", days: [0, 5], from: 1, by: 10 },
  { name: "Planning run", days: [3], from: 14, by: 18 },
  { name: "Security pass", days: [6], from: 19, by: 23 },
  { name: "Release run", days: [0], from: 10, by: 12, planned: true },
];

const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric" });

// `hour` o'clock in New York on a day there, given as 2026-12-20.
export function inNewYork(day, hour) {
  const utc = Date.parse(`${day}T00:00:00Z`) + hour * HOUR;
  const wall = (at) => {
    const p = Object.fromEntries(parts.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour);
  };
  // Behind UTC by 4 or 5 hours, by the season.
  return [4, 5].map((h) => utc + h * HOUR).find((at) => wall(at) === utc) ?? utc + 5 * HOUR;
}

// The reports due in the `span` before `now` (36 hours, by default) that no
// comment of ours is headed as. `releases` is DIRECTION.md's plan: the release run has nothing
// it must say on a day with none for it to cut.
export function missing(comments, releases, now, span = BACK) {
  const out = [];
  const today = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  for (let back = Math.ceil(span / (24 * HOUR)); back >= 0; back--) {
    const at = new Date(today - back * 24 * HOUR);
    const day = at.toISOString().slice(0, 10);
    for (const run of RUNS) {
      if (!run.days.includes(at.getUTCDay())) continue;
      if (run.planned && !releases.some((r) => r.day === day && !r.byHand)) continue;
      const due = inNewYork(day, run.by);
      if (due > now || due < now - span) continue;
      const from = inNewYork(day, run.from);
      const heading = new RegExp(String.raw`^\s*#*\s*\**${run.name}\b`, "i");
      if (comments.some((c) => c.user?.login === "boostctrl" && heading.test(c.body) && Date.parse(c.created_at) >= from)) continue;
      out.push({ name: run.name, day, due, fresh: now - due <= NEW });
    }
  }
  return out.sort((a, b) => a.due - b.due);
}

// Every comment on the repository since then, whichever tracker it's on.
export function commentsSince(at) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = gh(`${REPO}/issues/comments?since=${new Date(at).toISOString()}&per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

function main() {
  const now = Date.now();
  const direction = readFileSync(new URL("../docs/DIRECTION.md", import.meta.url), "utf8");
  // The earliest a run with a report due in the last 36 hours can have started.
  const gone = missing(commentsSince(now - BACK - 12 * HOUR), plan(direction, now), now);
  if (gone.length === 0) console.log("ok    every scheduled run that was due has posted its report");
  for (const g of gone) console.log(`${g.fresh ? "NEW " : "gone"}  ${g.name}, ${g.day}: no report on the tracker, due ${((now - g.due) / HOUR).toFixed(1)}h ago`);
  return gone.length ? 1 : 0;
}

if (import.meta.filename === process.argv[1]) process.exit(main());
