// The uptime history's state and persistence (#290 split): the in-memory
// model the poller records into and the queries read, and its SQLite
// persistence (./db.ts, #278). The background poller (instrumentation.ts)
// records one up/down tally per app per hour; we keep 90 days of hourly
// buckets in memory as the read model and persist each poll's changes to a
// database beside config.yaml.
import fs from "fs/promises";
import path from "path";
import { createHash } from "node:crypto";
import { log, errorReason } from "../log";
import { httpReason } from "../check-failure";
import type { StatusResult } from "../status";
import type { BundledOutageNote } from "../schema";
import { globalSingleton } from "../singleton";
import { pushCalls, restorePushes } from "../push";
import {
  openHistoryDb,
  openHistoryDbReadOnly,
  readHistoryRows,
  readMeta,
  writeHistoryChanges,
  type DatabaseSync,
  type HistoryChanges,
  type HistoryRows,
  type ReadingRow,
} from "./db";
import {
  HOUR_MS,
  RETENTION_HOURS,
  RECENT_KEEP_MS,
  hourOf,
  sinceCheckChanged,
  type Bucket,
  type CheckChange,
  type Reading,
  type RecordedOutage,
} from "./aggregate";

// Completed-outage records kept per app (#175). Records follow the same 90-day
// retention as the buckets; the count cap only exists so a service flapping
// every poll can't grow the file without bound. Oldest records fall off first,
// and anything dropped degrades gracefully to the hour-bucket reconstruction.
const MAX_OUTAGES = 500;
// Changes to a check kept per app (#1196), the latest: one is a line on a strip.
const MAX_CHANGES = 50;
const HISTORY_DB = "status-history.db";
// What builds before #278 wrote; imported once into the database.
const LEGACY_HISTORY_FILE = "status-history.json";

type AppBuckets = Map<
  number,
  { up: number; down: number; maint: number; msCount: number; msSum: number; msMax: number }
>;
type HistoryState = {
  store: Map<string, AppBuckets>;
  recent: Map<string, Reading[]>; // raw readings (last ~90 min) for the 1h view
  // Start instant (ms) of each app's *current* outage, held only for apps that
  // were down at the last poll. Set at the transition into down and cleared on
  // recovery (see recordResults), so it answers "how long has it been down?"
  // rather than "when was the last down poll?".
  downSince: Map<string, number>;
  // Why each open outage's check failed (#666): the first reason one of its
  // failed checks gave, kept with the outage when it ends.
  downReason: Map<string, string>;
  // Completed outages per app (#175), oldest first: the exact {start, end}
  // pairs the poller persisted at each recovery. See RecordedOutage.
  outages: Map<string, RecordedOutage[]>;
  // What each app was last checked for, hashed as an address can hold a
  // password, and where that changed (#1196), oldest first.
  checkedAs: Map<string, string>;
  changes: Map<string, CheckChange[]>;
  // When each app with history was first seen missing from the config. Pruning
  // waits PRUNE_GRACE_MS past this, so undoing a delete (#307) finds the
  // app's history still there.
  missingSince: Map<string, number>;
  // The database's history is in memory (readHistory got it, through a
  // writable open or a read-only one — #428). Until then nothing is written:
  // see flush.
  loaded: boolean;
  // The in-flight (or finished) load, shared by every caller — see loadHistory.
  loading?: Promise<void>;
  flushQueue: Promise<unknown>;
  // What changed since the last flush — all flush() writes (#278).
  dirty: Dirty;
  // The open database, with the path it was opened for (CONFIG_PATH decides).
  // Unset while it can't be opened for writing; each flush tries again.
  db?: { file: string; handle: DatabaseSync };
  // When each warning last went out — see warnThrottled.
  warnedAt: Map<string, number>;
};

type Dirty = {
  buckets: Set<string>; // bucketKey(id, hour)
  readings: ReadingRow[];
  downSince: Set<string>;
  outages: Set<string>;
  checks: Set<string>;
  pushes: Set<string>;
  dropped: Set<string>;
};
const emptyDirty = (): Dirty => ({
  buckets: new Set(),
  readings: [],
  downSince: new Set(),
  outages: new Set(),
  checks: new Set(),
  pushes: new Set(),
  dropped: new Set(),
});
const bucketKey = (id: string, hour: number) => `${hour}\u0000${id}`;

// Held on globalThis so the background poller (instrumentation.ts) and the API
// route share ONE instance even if Next bundles them into separate module
// graphs — otherwise the reader loads the file once and never sees the poller's
// ongoing writes ("one reading, then frozen").
const state = globalSingleton<HistoryState>("__ctrlcenterStatusHistory", () => ({
  store: new Map(),
  recent: new Map(),
  downSince: new Map(),
  downReason: new Map(),
  outages: new Map(),
  checkedAs: new Map(),
  changes: new Map(),
  missingSince: new Map(),
  loaded: false,
  flushQueue: Promise.resolve(),
  dirty: emptyDirty(),
  warnedAt: new Map(),
}));
state.recent ??= new Map(); // tolerate a state created by an older build
state.downSince ??= new Map(); // ditto — added after the recent ring
state.outages ??= new Map(); // ditto — added with the recorded outages (#175)
state.downReason ??= new Map(); // ditto — added with the failure reasons (#666)
state.missingSince ??= new Map(); // ditto — added with the prune grace (#307)
state.dirty ??= emptyDirty(); // ditto — added with the database (#278)
state.checkedAs ??= new Map(); // ditto — added with the check changes (#1196)
state.changes ??= new Map(); // ditto
state.dirty.checks ??= new Set(); // ditto
state.dirty.pushes ??= new Set(); // ditto — added with the push checks' calls (#1360)
state.warnedAt ??= new Map(); // ditto — added with the warning throttle (#401)

function historyDir(): string {
  // Untraced like CONFIG_PATH (lib/config.ts): a runtime path, not a build input.
  const configPath =
    process.env.CONFIG_PATH ||
    path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.dirname(configPath);
}

// The database for the current CONFIG_PATH, opened on first use. Throws when
// it can't be opened (unwritable directory, a newer schema, a damaged file).
function historyDb(): DatabaseSync {
  const file = path.join(/* turbopackIgnore: true */ historyDir(), HISTORY_DB);
  if (state.db?.file === file) return state.db.handle;
  state.db?.handle.close();
  state.db = undefined;
  const handle = openHistoryDb(file);
  state.db = { file, handle };
  return handle;
}

// SQLite's "not a database" and "malformed" result codes.
const isDamaged = (e: unknown) =>
  typeof e === "object" && e !== null && [11, 26].includes((e as { errcode?: number }).errcode ?? 0);

// At most one warning an hour per message while the database stays
// unavailable (#401): the poller flushes every minute, and a read-only volume
// or a full disk used to log every tick — 1,441 lines a day.
const WARN_EVERY_MS = HOUR_MS;
function warnThrottled(msg: string, fields: Record<string, unknown>, now = Date.now()): void {
  const last = state.warnedAt.get(msg);
  if (last !== undefined && now - last < WARN_EVERY_MS) return;
  state.warnedAt.set(msg, now);
  log.warn(msg, fields);
}

// Load the persisted history into memory (idempotent once it has succeeded).
export function loadHistory(): Promise<void> {
  // Every caller awaits the same load: a request (or the poller's first tick)
  // arriving while the history is still being read must wait for it, not see
  // an empty store. A load that found the database unavailable is let go of
  // once it settles (#401), so the next caller — the poller's next tick, a
  // request — tries again: a volume that mounts late or a lock held at boot
  // clears, and the file's history then belongs in memory before anything
  // is written over it (see flush). The attempt is one failed open per call.
  if (!state.loading) {
    state.loading = readHistory().finally(() => {
      if (!state.loaded) state.loading = undefined;
    });
  }
  return state.loading;
}

async function readHistory(): Promise<void> {
  if (state.loaded) return;
  await fs.mkdir(historyDir(), { recursive: true }).catch(() => undefined);
  let db: DatabaseSync;
  try {
    db = historyDb();
    await importLegacyOnce(db);
  } catch (e) {
    if (!isDamaged(e)) {
      // Unwritable, locked, or from a newer version. A file that can still be
      // read gives the pages its history (#428); otherwise run on in memory
      // and say why — once an hour — rather than touch a file we don't
      // understand.
      if (loadReadOnly()) {
        log.warn("status history opened read-only; new readings stay in memory", {
          reason: errorReason(e),
        });
      } else {
        warnThrottled("status history unavailable", { reason: errorReason(e) });
      }
      return;
    }
    // A damaged file can't be read by anyone: set it aside, start afresh.
    const file = path.join(/* turbopackIgnore: true */ historyDir(), HISTORY_DB);
    state.db?.handle.close();
    state.db = undefined;
    const aside = `${file}.damaged-${Date.now()}`;
    await fs.rename(file, aside).catch(() => undefined);
    log.warn("status history was damaged; starting a new one", { savedAs: aside });
    try {
      db = historyDb();
      await importLegacyOnce(db);
    } catch (e2) {
      warnThrottled("status history unavailable", { reason: errorReason(e2) });
      return;
    }
  }
  const now = Date.now();
  mergeRows(
    readHistoryRows(db, {
      minReadingT: now - RECENT_KEEP_MS,
      minOutageEnd: now - RETENTION_HOURS * HOUR_MS,
    })
  );
  state.loaded = true;
}

// The database can't be opened for writing — it sits on a volume the app
// can't write to, say — but may still be readable (#428): bring its history
// in through a read-only open, so the status pages show what it holds rather
// than nothing older than the process, and run on in memory from there. With
// the file's history in memory a flush has all it waits for, so each flush
// then retries the writable open and, once it succeeds, writes the pending
// changes over what was loaded here: a bucket goes out whole from memory,
// which already holds the file's count. False when the file can't be read
// either (missing, from a newer build, no tables yet), which leaves the
// warning to the caller.
function loadReadOnly(): boolean {
  let db: DatabaseSync;
  try {
    db = openHistoryDbReadOnly(path.join(/* turbopackIgnore: true */ historyDir(), HISTORY_DB));
  } catch {
    return false;
  }
  let rows: HistoryRows;
  try {
    rows = readHistoryRows(db, retentionCutoffs(Date.now()));
  } catch {
    return false;
  } finally {
    db.close();
  }
  mergeRows(rows);
  state.loaded = true;
  return true;
}

// Bring the database's rows into memory, under what the poller has recorded
// meanwhile (#401). Normally memory is empty — the poller waits for the load
// — and this is a plain apply. After an open that failed at boot, memory
// holds what has been recorded since: the file's counts for the same hours
// are added to it (the two cover disjoint stretches of the hour, and a flush
// writes the hour whole), its readings and outage records join memory's, and
// its open-outage marks fill in for apps memory hasn't polled since boot.
// For an app it has: an outage memory saw open at its first poll is the
// file's outage still going, so it keeps the file's earlier start; one the
// file left open but memory has seen up ended, as near as memory can tell,
// at its first poll.
function mergeRows(rows: HistoryRows): void {
  mergeChecks(rows);
  for (const b of rows.buckets) {
    let m = state.store.get(b.app);
    if (!m) state.store.set(b.app, (m = new Map()));
    const cur = m.get(b.hour);
    m.set(
      b.hour,
      cur
        ? {
            up: cur.up + b.up,
            down: cur.down + b.down,
            maint: cur.maint + (b.maint ?? 0),
            msCount: cur.msCount + b.msCount,
            msSum: cur.msSum + b.msSum,
            msMax: Math.max(cur.msMax, b.msMax),
          }
        : {
            up: b.up,
            down: b.down,
            maint: b.maint ?? 0,
            msCount: b.msCount,
            msSum: b.msSum,
            msMax: b.msMax,
          }
    );
  }
  // Apps polled since boot, as of before the file's readings join theirs.
  const polled = new Map<string, Reading>();
  for (const [app, list] of state.recent) if (list.length > 0) polled.set(app, list[0]);
  for (const r of rows.readings) {
    const reading: Reading = { t: r.t, up: r.up };
    if (r.ms != null) reading.ms = r.ms;
    if (r.maint) reading.maint = true;
    const list = state.recent.get(r.app);
    if (list) list.push(reading);
    else state.recent.set(r.app, [reading]);
  }
  for (const app of polled.keys()) {
    state.recent.get(app)!.sort((a, b) => a.t - b.t);
  }
  for (const o of rows.outages) {
    const list = state.outages.get(o.app) ?? [];
    if (list.some((x) => x.start === o.start)) continue;
    const rec: RecordedOutage = { start: o.start, end: o.end };
    if (o.note) rec.note = o.note;
    if (o.reason) rec.reason = o.reason;
    list.push(rec);
    state.outages.set(o.app, list);
  }
  for (const d of rows.downSince) {
    const first = polled.get(d.app);
    const mine = state.downSince.get(d.app);
    if (!first) {
      state.downSince.set(d.app, d.since);
      if (d.reason) state.downReason.set(d.app, d.reason);
    } else if (mine !== undefined && !first.up && !first.maint && first.t === mine) {
      state.downSince.set(d.app, Math.min(mine, d.since));
      // The file's outage began first, so its reason is the first one.
      if (d.reason) state.downReason.set(d.app, d.reason);
      state.dirty.downSince.add(d.app);
    } else {
      // Memory's first reading closes the file's outage: up, or down with an
      // outage recorded from it, whether memory has since come up (no mark)
      // or gone down again (a mark of its own, later). Either way memory's
      // own mark, if any, stands (#474).
      const list = state.outages.get(d.app) ?? [];
      const tail = !first.up && !first.maint ? list.find((o) => o.start === first.t) : undefined;
      if (tail) {
        tail.start = Math.min(tail.start, d.since);
        if (d.reason) tail.reason = d.reason;
      } else list.push({ start: d.since, end: first.t, ...(d.reason ? { reason: d.reason } : {}) });
      state.outages.set(d.app, list);
      state.dirty.downSince.add(d.app);
      state.dirty.outages.add(d.app);
    }
  }
  for (const [app, list] of state.outages) {
    state.outages.set(
      app,
      list.sort((a, b) => a.start - b.start).slice(-MAX_OUTAGES)
    );
  }
  // An older version keeps no calls (#1360): a push check it has read as up
  // since its job failed, or missed a run, has been called.
  const pushes = (rows.pushes ?? []).map((call) => {
    const { app, at, failed, missed } = call;
    const bad = missed ?? (failed ? at : undefined);
    return bad !== undefined && upSince(app, bad) ? { app, at } : call;
  });
  restorePushes(pushes, rows.pushesSince);
}

// Whether a check has found an app up after an instant, as far as its readings
// and the whole hours after it say.
function upSince(id: string, at: number): boolean {
  const { buckets, readings } = appData(id);
  return readings.some((r) => r.up && r.t > at) || buckets.some((b) => b.up > 0 && b.hour > hourOf(at));
}

// The file's check changes (#1196), before memory's readings and hours take
// the file's in. An app polled since boot for something else than the file
// says it was last checked for changed by its first poll.
function mergeChecks(rows: HistoryRows): void {
  const latest = new Map((rows.changes ?? []).map((c) => [c.app, c.at]));
  for (const { app, ...change } of rows.changes ?? []) {
    const list = state.changes.get(app) ?? [];
    if (list.some((c) => c.at === change.at)) continue;
    // What memory polled in the hour of the file's last change came after it.
    const own = latest.get(app) === change.at ? state.store.get(app)?.get(hourOf(change.at)) : undefined;
    if (own) {
      change.up += own.up;
      change.down += own.down;
      change.maint = (change.maint ?? 0) + own.maint;
      change.msCount += own.msCount;
      change.msSum += own.msSum;
      change.msMax = Math.max(change.msMax, own.msMax);
      state.dirty.checks.add(app);
    }
    state.changes.set(app, [...list, change].sort((a, b) => a.at - b.at));
  }
  for (const { app, question } of rows.checkedAs ?? []) {
    const mine = state.checkedAs.get(app);
    if (mine === undefined) {
      state.checkedAs.set(app, question);
      continue;
    }
    if (mine === question) continue;
    // Not polled yet (a push check waiting for its first ping): from now.
    const first = state.recent.get(app)?.[0] ?? { t: Date.now() };
    const list = state.changes.get(app) ?? [];
    list.push({ at: first.t, ...(state.store.get(app)?.get(hourOf(first.t)) ?? NO_CHECKS) });
    state.changes.set(app, list.sort((a, b) => a.at - b.at).slice(-MAX_CHANGES));
    state.dirty.checks.add(app);
  }
}

const NO_CHECKS = { up: 0, down: 0, maint: 0, msCount: 0, msSum: 0, msMax: 0 };

const hashed = (question: string) => createHash("sha256").update(question).digest("hex").slice(0, 32);

// Say what each app is checked for, before the round's results are recorded
// (#1196). One checked for something else than last time is marked there, when
// it has results from before; the first time one is seen, as every app is
// after an upgrade, it's only noted.
export function noteChecks(asked: readonly { id: string; question: string }[], at: number): void {
  for (const { id, question } of asked) {
    const now = hashed(question);
    const before = state.checkedAs.get(id);
    if (before === now) continue;
    state.checkedAs.set(id, now);
    state.dirty.checks.add(id);
    if (before === undefined || !hasHistory(id)) continue;
    state.changes.set(id, [...(state.changes.get(id) ?? []), { at, ...NO_CHECKS }].slice(-MAX_CHANGES));
  }
}

// Count one check into an hour's tally. Latency is accumulated from up checks
// only. A down check's `ms` is its time-to-failure — commonly the whole 5s
// request timeout — so folding it into the average would drag every figure
// toward that ceiling and make a flapping app look uniformly slow. msCount is
// bumped alongside msSum so the average divides by the samples that actually
// contributed (never by `up`, which on pre-upgrade hours counts checks with no
// ms recorded). A push check times nothing (#766), so it adds none.
function count(b: { up: number; down: number; maint?: number; msCount: number; msSum: number; msMax: number }, r: StatusResult, maint: boolean): void {
  if (r.up) {
    b.up++;
    if (!r.untimed) {
      b.msCount++;
      b.msSum += r.ms;
      if (r.ms > b.msMax) b.msMax = r.ms;
    }
  } else if (maint) b.maint = (b.maint ?? 0) + 1;
  else b.down++;
}

// The first time a database is opened, carry over the JSON history an older
// build wrote (if any), in the same transaction that marks the import done.
// The JSON file is left in place, so going back to an older version still
// finds its history (as of the upgrade).
async function importLegacyOnce(db: DatabaseSync): Promise<void> {
  if (readMeta(db, "legacyImport") !== undefined) return;
  let rows: HistoryRows = { buckets: [], readings: [], downSince: [], outages: [] };
  let found = false;
  try {
    const raw = await fs.readFile(path.join(/* turbopackIgnore: true */ historyDir(), LEGACY_HISTORY_FILE), "utf8");
    rows = parseLegacyHistory(JSON.parse(raw), Date.now());
    found = true;
  } catch {
    // No file, or one that doesn't parse — nothing to carry over.
  }
  const now = Date.now();
  writeHistoryChanges(db, {
    dropApps: [],
    buckets: rows.buckets,
    readings: rows.readings,
    downSince: rows.downSince,
    outages: groupOutages(rows.outages),
    ...retentionCutoffs(now),
    meta: { legacyImport: found ? `imported ${new Date(now).toISOString()}` : "none" },
  });
}

function groupOutages(rows: HistoryRows["outages"]): HistoryChanges["outages"] {
  const byApp = new Map<string, HistoryRows["outages"]>();
  for (const o of rows) byApp.set(o.app, [...(byApp.get(o.app) ?? []), o]);
  return [...byApp].map(([app, list]) => ({ app, list }));
}

function retentionCutoffs(now: number) {
  return {
    minHour: hourOf(now) - RETENTION_HOURS,
    minReadingT: now - RECENT_KEEP_MS,
    minOutageEnd: now - RETENTION_HOURS * HOUR_MS,
  };
}

// Parse the JSON history file builds before 2.12 wrote (#278). Kept in 3.0
// (#305): an install upgrading straight from 2.0–2.11 still brings its
// history over through this. Stored shape:
// { apps:   { [id]: { [hour]: [up, down, msCount, msSum, msMax] } },
//   recent: { [id]: [[t, up?1:0, ms?], …] },
//   downSince: { [id]: ms },
//   outages: { [id]: [[start, end, note?], …] } }.
// The latency fields (msCount/msSum/msMax on a bucket, the third `ms` element on
// a recent entry), the `downSince` map, and the `outages` records (#175) were
// all added later, so they're optional: a file written before those features
// has 2-element bucket tuples, 2-element recent tuples, and no
// `downSince`/`outages` keys, and simply loads with no latency data (zeros /
// undefined), no outage marks, and no outage records. Readings and outages
// past their retention are dropped on the way in.
export function parseLegacyHistory(data: unknown, now: number): HistoryRows {
  const d = (data ?? {}) as {
    apps?: Record<string, Record<string, number[]>>;
    recent?: Record<string, number[][]>;
    downSince?: Record<string, unknown>;
    outages?: Record<string, unknown[][]>;
  };
  const rows: HistoryRows = { buckets: [], readings: [], downSince: [], outages: [] };
  for (const [app, hours] of Object.entries(d.apps ?? {})) {
    for (const [hk, v] of Object.entries(hours ?? {})) {
      rows.buckets.push({
        app,
        hour: Number(hk),
        up: v?.[0] ?? 0,
        down: v?.[1] ?? 0,
        msCount: v?.[2] ?? 0,
        msSum: v?.[3] ?? 0,
        msMax: v?.[4] ?? 0,
      });
    }
  }
  const cutoff = now - RECENT_KEEP_MS;
  for (const [app, list] of Object.entries(d.recent ?? {})) {
    for (const r of list ?? []) {
      if (!(r?.[0] >= cutoff)) continue;
      // Third element present only on up readings written by a newer build;
      // absent on old files and on down readings — those keep ms undefined.
      const reading: ReadingRow = { app, t: r[0], up: r[1] === 1 };
      if (r[2] != null) reading.ms = r[2];
      rows.readings.push(reading);
    }
  }
  // Current-outage marks. Absent on older files → no app is considered
  // mid-outage until the next down poll re-establishes it.
  for (const [app, since] of Object.entries(d.downSince ?? {}))
    if (typeof since === "number") rows.downSince.push({ app, since });
  // Recorded outages (#175). Absent on older files → those files' completed
  // outages surface via the ring/bucket fallbacks instead.
  const outageCutoff = now - RETENTION_HOURS * HOUR_MS;
  for (const [app, list] of Object.entries(d.outages ?? {})) {
    for (const o of list ?? []) {
      if (typeof o?.[0] !== "number" || typeof o?.[1] !== "number") continue;
      if (o[1] < outageCutoff) continue;
      const row: HistoryRows["outages"][number] = { app, start: o[0], end: o[1] };
      // Third element is the incident note (#176), present only when set.
      if (typeof o[2] === "string" && o[2] !== "") row.note = o[2];
      rows.outages.push(row);
    }
  }
  return rows;
}

// How many checks in a row each app had failed as of its latest one, for those
// with anything to go by. The alert poller seeds its state from this on startup
// (#391): seeding from the last reading alone counted a single failed check as
// an alert already sent, so a restart before the confirming check swallowed
// the down alert. Call it BEFORE recordResults so it reflects the prior tick,
// not the one being recorded.
//
// Maintenance readings (#293) are skipped: their downs never reached the
// alert state. The ring keeps 90 minutes, so an outage from before it is
// counted from the hours' tallies, which outlast any stop (#1366). A stop ends
// a run: one long enough to have been alerted on (`confirmations`) stands, but
// a shorter one isn't added to what fails after it, or a check that failed as
// the server shut down would make the first one in the morning an alert.
export function priorDownStreaks(ids: readonly string[], confirmations: number, now = Date.now()): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of ids) {
    const ring = (state.recent.get(id) ?? []).filter((r) => !r.maint);
    let streak = 0;
    while (streak < ring.length && !ring[ring.length - 1 - streak].up) streak++;
    const since = state.downSince.get(id);
    if (since !== undefined && streak === ring.length && (ring.length === 0 || since < ring[0].t)) {
      // A file that can't be written to says the app is down long after it's
      // back, and each restart would tell of it again: only what's recent.
      if (ring.length === 0 && !state.db) continue;
      const runs = failedRuns(id, since, ring.at(-1)?.t ?? now);
      const longest = Math.max(...runs);
      streak = Math.max(streak, longest >= confirmations ? longest : runs[runs.length - 1]);
    } else if (ring.length === 0) continue;
    out.set(id, streak);
  }
  return out;
}

// The runs of failed checks in an app's open outage as of `at`, oldest first,
// by its hourly tallies: an hour with no check at all parts two, as CtrlCenter
// was off. The hour the outage began in may hold an earlier one's failed
// checks too, and then only the check it began with is sure to be its own.
function failedRuns(id: string, since: number, at: number): number[] {
  const hours = state.store.get(id);
  const first = hourOf(since);
  const last = hourOf(at);
  const shared = recordedOutages(id).some((o) => hourOf(o.end) === first);
  const runs = [shared ? 1 : Math.max(1, hours?.get(first)?.down ?? 0)];
  let off = false;
  for (let hour = Math.max(first + 1, last - RETENTION_HOURS); hour <= last; hour++) {
    const tally = hours?.get(hour);
    // The hour it is now may have none yet.
    if (!tally && hour < last) {
      if (!off) runs.push(0);
      off = true;
      continue;
    }
    off = false;
    runs[runs.length - 1] += tally?.down ?? 0;
  }
  return runs;
}

// Whether an app has any history: a reading or an hour's tally, since its
// check last changed (#1196). One without is new, or newly checked that way,
// and a push app's first wait is shown as such (#766).
export function hasHistory(id: string): boolean {
  const change = state.changes.get(id)?.at(-1);
  if (change) {
    const { buckets, readings } = sinceCheckChanged(appData(id).buckets, appData(id).readings, change);
    return buckets.length > 0 || readings.length > 0;
  }
  return (state.store.get(id)?.size ?? 0) > 0 || (state.recent.get(id)?.length ?? 0) > 0;
}

// How an app last read as what it's checked for now (`question`,
// checkQuestion), in maintenance or not, and why when it was down; null for
// one never read as that, whatever another check of it had said (#775). `at`
// is when, or the start of the hour for one over 90 minutes ago. For a push
// check, which has nothing to ask after a restart.
export function lastRead(id: string, question: string): { up: boolean; at: number; reason?: string } | null {
  const asked = state.checkedAs.get(id);
  if (asked !== undefined && asked !== hashed(question)) return null;
  const change = state.changes.get(id)?.at(-1);
  const all = appData(id);
  const { buckets, readings } = sinceCheckChanged(all.buckets, all.readings, change);
  if (buckets.length === 0 && readings.length === 0) return null;
  const since = state.downSince.get(id);
  const reading = readings.at(-1);
  // Its readings are kept 90 minutes; before that, its last hour's tally says.
  const hour = buckets.reduce<Bucket | undefined>((last, b) => (last && last.hour > b.hour ? last : b), undefined);
  const at = reading?.t ?? hour!.hour * HOUR_MS;
  if (reading ? reading.up : since === undefined && (hour?.up ?? 0) > 0) return { up: true, at };
  const reason = since !== undefined && since >= (change?.at ?? 0) ? state.downReason.get(id) : undefined;
  return { up: false, at, ...(reason ? { reason } : {}) };
}

// When each of these apps' open outage began, for those that have one. The
// poller reads it BEFORE recordResults, which closes the outage of an app
// that is back, to tell the recovery alert how long it lasted (#566).
export function openOutageStarts(ids: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of ids) {
    const since = state.downSince.get(id);
    if (since !== undefined) out.set(id, since);
  }
  return out;
}

// Tally one round of results into the current hour, pruning anything older than
// the retention window. `maintenance` holds the apps under an active maintenance window (#293):
// their down checks are tallied as maintenance, which stays out of uptime and
// never opens an outage (one already open stays open until the app is back).
export function recordResults(
  results: StatusResult[],
  at: number,
  maintenance: ReadonlySet<string> = new Set()
): void {
  const hour = hourOf(at);
  const cutoff = hour - RETENTION_HOURS;
  const recentCutoff = at - RECENT_KEEP_MS;
  for (const r of results) {
    // Readings stay in order (#391): one older than the app's newest arrived
    // late, and recording it would make it the "latest" and reopen an outage
    // the app has already recovered from.
    const newest = state.recent.get(r.id)?.at(-1);
    if (newest !== undefined && at < newest.t) continue;
    let m = state.store.get(r.id);
    if (!m) {
      m = new Map();
      state.store.set(r.id, m);
    }
    const b = m.get(hour) ?? { up: 0, down: 0, maint: 0, msCount: 0, msSum: 0, msMax: 0 };
    const maint = !r.up && maintenance.has(r.id);
    count(b, r, maint);
    m.set(hour, b);
    // The hour its check changed in is counted apart from there (#1196).
    const change = state.changes.get(r.id)?.at(-1);
    if (change && change.at <= at && hourOf(change.at) === hour) {
      count(change, r, maint);
      state.dirty.checks.add(r.id);
    }
    state.dirty.buckets.add(bucketKey(r.id, hour));
    for (const k of m.keys()) if (k < cutoff) m.delete(k);

    // Raw ring for the 1h view, pruned to the keep window. ms rides along on up
    // readings only, matching the bucket accumulators; a down reading keeps ms
    // undefined so the read path never averages its time-to-failure.
    const reading: Reading = { t: at, up: r.up };
    if (r.up && !r.untimed) reading.ms = r.ms;
    if (maint) reading.maint = true;
    const list = state.recent.get(r.id) ?? [];
    list.push(reading);
    state.dirty.readings.push({ app: r.id, ...reading });
    state.recent.set(
      r.id,
      list.filter((x) => x.t >= recentCutoff)
    );

    // Track the *current* outage's start. Stamp it only on the transition into
    // the down state — the `has` guard keeps consecutive down polls from
    // advancing the mark to the latest failure, so it stays the outage's start
    // — and clear it the moment the app answers, so the map holds exactly the
    // apps down right now. This is what lets the page say how long an app has
    // been down (see getHistory / AppHistory.downSince).
    //
    // The up transition is also where a completed outage becomes history
    // (#175): the mark and the recovery instant are persisted as an exact
    // {start, end} record, so the outage log never has to re-guess the bounds
    // from hourly tallies after the ring ages the readings out. If the server
    // was off when the app recovered, `at` is the first poll that saw it up
    // again — the closest observed bound, same as the mark's own semantics.
    // Why its check failed (#666), from the fixed list in check-failure.ts,
    // or the HTTP code it got (#1343).
    const why = r.up ? undefined : (r.reason ?? (r.status ? httpReason(r.status) : undefined));
    if (r.up) {
      const since = state.downSince.get(r.id);
      if (since !== undefined) {
        const list = state.outages.get(r.id) ?? [];
        const reason = state.downReason.get(r.id);
        list.push({ start: since, end: at, ...(reason ? { reason } : {}) });
        state.outages.set(
          r.id,
          list
            .filter((o) => o.end >= at - RETENTION_HOURS * HOUR_MS)
            .slice(-MAX_OUTAGES)
        );
        state.downSince.delete(r.id);
        state.downReason.delete(r.id);
        state.dirty.downSince.add(r.id);
        state.dirty.outages.add(r.id);
      }
    } else if (!maint && !state.downSince.has(r.id)) {
      state.downSince.set(r.id, at);
      if (why) state.downReason.set(r.id, why);
      state.dirty.downSince.add(r.id);
    } else if (!maint && why && !state.downReason.has(r.id)) {
      // An outage whose first failed check gave no reason takes the first
      // one that does.
      state.downReason.set(r.id, why);
      state.dirty.downSince.add(r.id);
    }
  }
}

// How long an app must be gone from the config before its history is dropped:
// comfortably past the admin's Undo window (#307), short enough that a deleted
// app doesn't linger in the file.
export const PRUNE_GRACE_MS = 10 * 60 * 1000;

// Forget every app not in `keepIds` once it has been missing for
// PRUNE_GRACE_MS — its hourly buckets, recent readings, open-outage mark, and
// recorded outages. Called by the poller with the configured app list, so a
// deleted app's history isn't carried indefinitely. Returns how many apps were dropped.
export function pruneHistory(keepIds: readonly string[], now = Date.now()): number {
  const keep = new Set(keepIds);
  for (const id of state.missingSince.keys()) {
    if (keep.has(id)) state.missingSince.delete(id); // restored in time
  }
  const maps = [state.store, state.recent, state.downSince, state.downReason, state.outages, state.checkedAs, state.changes, pushCalls()];
  const gone = new Set<string>();
  for (const map of maps) {
    for (const id of map.keys()) {
      if (keep.has(id)) continue;
      const since = state.missingSince.get(id);
      if (since === undefined) state.missingSince.set(id, now);
      else if (now - since >= PRUNE_GRACE_MS) gone.add(id);
    }
  }
  for (const id of gone) {
    for (const map of maps) map.delete(id);
    state.missingSince.delete(id);
    forgetDirty(state.dirty, id);
    state.dirty.dropped.add(id);
  }
  return gone.size;
}

// Drop an app's pending changes (it's being deleted).
function forgetDirty(d: Dirty, id: string): void {
  for (const k of d.buckets) if (k.endsWith(`\u0000${id}`)) d.buckets.delete(k);
  d.readings = d.readings.filter((r) => r.app !== id);
  d.downSince.delete(id);
  d.outages.delete(id);
  d.checks.delete(id);
  d.pushes.delete(id);
}

const WRITE_FAILED = "status history write failed";

// Keep these push checks' last calls (#1360) at once: a job may be the last
// thing that runs before a restart.
export function savePushes(ids: readonly string[]): Promise<void> {
  for (const id of ids) state.dirty.pushes.add(id);
  return flush();
}

// Write what changed since the last flush, serialized and in one transaction
// (#278). On failure the changes are kept for the next flush to retry.
// `now` is for tests; the poller leaves it.
export function flush(now = Date.now()): Promise<void> {
  state.flushQueue = state.flushQueue.then(async () => {
    // Nothing is written before the file's history is in memory (#401): a
    // bucket is written whole, so a flush ahead of the load would overwrite
    // the file's hour with the count since boot. The load retries here too,
    // so the first flush after the database opens brings the file in, then
    // writes. Until then the pending changes stay, kept within their keep
    // windows (see trimDirty). A load that throws is the poller's to report
    // (it awaits one first); here it must not reject the queue, or no flush
    // would run again. After a read-only load (#428) the history is in, and
    // the historyDb() below is the writable open's retry: it fails, under
    // the write warning, until the volume can be written.
    if (!state.loaded) await loadHistory().catch(() => undefined);
    if (!state.loaded) {
      state.dirty = trimDirty(state.dirty, now);
      return;
    }
    const dirty = state.dirty;
    state.dirty = emptyDirty();
    try {
      writeHistoryChanges(historyDb(), changesFrom(dirty, now));
      // Writes work again: the next failure is news.
      state.warnedAt.delete(WRITE_FAILED);
    } catch (e) {
      mergeDirty(dirty, now);
      // Best-effort — history is non-critical and the next flush retries —
      // but leave a trace, or a full disk or read-only volume would silently
      // stop the uptime history from persisting.
      warnThrottled(WRITE_FAILED, { reason: errorReason(e) }, now);
    }
  });
  return state.flushQueue as Promise<void>;
}

// The database writes for a set of changes, read from the in-memory model.
function changesFrom(d: Dirty, now: number): HistoryChanges {
  const buckets: HistoryChanges["buckets"] = [];
  for (const key of d.buckets) {
    const sep = key.indexOf("\u0000");
    const hour = Number(key.slice(0, sep));
    const app = key.slice(sep + 1);
    // Gone from memory means retention dropped it; so will the DELETE.
    const b = state.store.get(app)?.get(hour);
    if (b) buckets.push({ app, hour, ...b });
  }
  return {
    dropApps: [...d.dropped],
    buckets,
    readings: d.readings,
    downSince: [...d.downSince].map((app) => {
      const reason = state.downReason.get(app);
      return { app, since: state.downSince.get(app) ?? null, ...(reason ? { reason } : {}) };
    }),
    outages: [...d.outages].map((app) => ({
      app,
      list: (state.outages.get(app) ?? []).map((o) => ({ app, ...o })),
    })),
    checks: [...d.checks].flatMap((app) => {
      const question = state.checkedAs.get(app);
      return question === undefined ? [] : [{ app, question, changes: checkChanges(app, now).map((c) => ({ app, ...c })) }];
    }),
    pushes: [...d.pushes].map((app) => ({ app, call: pushCalls().get(app) ?? null })),
    ...retentionCutoffs(now),
  };
}

// Put a failed flush's changes back in front of anything recorded since.
function mergeDirty(failed: Dirty, now: number): void {
  const since = state.dirty;
  for (const id of since.dropped) forgetDirty(failed, id);
  state.dirty = trimDirty(
    {
      buckets: new Set([...failed.buckets, ...since.buckets]),
      readings: [...failed.readings, ...since.readings],
      downSince: new Set([...failed.downSince, ...since.downSince]),
      outages: new Set([...failed.outages, ...since.outages]),
      checks: new Set([...failed.checks, ...since.checks]),
      pushes: new Set([...failed.pushes, ...since.pushes]),
      dropped: new Set([...failed.dropped, ...since.dropped]),
    },
    now
  );
}

// Drop pending changes the database would not keep anyway (#401): readings
// past the ring's keep window and buckets past retention. While the database
// stays unavailable the pending set is otherwise unbounded — 30 apps at one
// minute reached 43,000 readings in a day. What remains is what a flush once
// the database is back should write: the last 90 minutes of readings, and
// every hour's bucket whole from memory.
function trimDirty(d: Dirty, now: number): Dirty {
  const minT = now - RECENT_KEEP_MS;
  const minHour = hourOf(now) - RETENTION_HOURS;
  return {
    ...d,
    buckets: new Set(
      [...d.buckets].filter((k) => Number(k.slice(0, k.indexOf("\u0000"))) >= minHour)
    ),
    readings: d.readings.filter((r) => r.t >= minT),
  };
}

// Set, replace, or clear (empty string) the incident note on one recorded
// outage (#176), anchored by the app id + the record's exact start instant.
// Notes live with the outage records in the history database — server-recorded
// state, not config. The config export bundles them anyway (exportOutageNotes,
// #309), being the one part of the history no one can regenerate. Returns false when no record of `id`
// starts at `startMs` (unknown app, a legacy pre-#175 entry, or a record that
// aged out): there is nothing stable to anchor the note to. The caller flushes.
export function setOutageNote(
  id: string,
  startMs: number,
  note: string
): boolean {
  const rec = state.outages.get(id)?.find((o) => o.start === startMs);
  if (!rec) return false;
  if (note === "") delete rec.note;
  else rec.note = note;
  state.dirty.outages.add(id);
  return true;
}

// Every recorded outage that carries a note (#309), for the config export.
export function exportOutageNotes(): BundledOutageNote[] {
  const out: BundledOutageNote[] = [];
  for (const [app, list] of state.outages) {
    for (const o of list) if (o.note) out.push({ app, start: o.start, end: o.end, note: o.note });
  }
  return out;
}

// Restore exported notes (#309): onto the matching recorded outage when this
// instance has it, else as the recorded outage itself, so a move to a new host
// keeps the outage its note describes. Records past retention are skipped.
// Returns how many landed; the caller flushes.
export function importOutageNotes(notes: BundledOutageNote[], now = Date.now()): number {
  const cutoff = now - RETENTION_HOURS * HOUR_MS;
  let landed = 0;
  for (const n of notes) {
    if (n.end < cutoff) continue;
    const list = state.outages.get(n.app) ?? [];
    const rec = list.find((o) => o.start === n.start);
    if (rec) rec.note = n.note;
    else list.push({ start: n.start, end: n.end, note: n.note });
    state.outages.set(
      n.app,
      list.sort((a, b) => a.start - b.start).slice(-MAX_OUTAGES)
    );
    state.dirty.outages.add(n.app);
    landed++;
  }
  return landed;
}

// One app's stored data as plain arrays (empty when the id has none).
export function appData(id: string): { buckets: Bucket[]; readings: Reading[] } {
  const m = state.store.get(id);
  const buckets: Bucket[] = m
    ? [...m].map(([hour, b]) => ({
        hour,
        up: b.up,
        down: b.down,
        maint: b.maint,
        msCount: b.msCount,
        msSum: b.msSum,
        msMax: b.msMax,
      }))
    : [];
  return { buckets, readings: state.recent.get(id) ?? [] };
}

// Where what an app is checked for changed (#1196), oldest first, within the
// history kept. `asked`: what it's checked for now (checkQuestion). One changed
// since its last round is marked as of now (#1342): until the next, up to a
// minute, the old check's figures stood beside the new one's state.
export function checkChanges(id: string, now = Date.now(), asked?: string): CheckChange[] {
  const kept = (state.changes.get(id) ?? []).filter((c) => c.at >= now - RETENTION_HOURS * HOUR_MS);
  const before = state.checkedAs.get(id);
  return asked === undefined || before === undefined || before === hashed(asked) || !hasHistory(id) ? kept : [...kept, { at: now, ...NO_CHECKS }];
}

// Start of an app's current outage, or null when it was up at the last poll.
export function currentOutageStart(id: string): number | null {
  return state.downSince.get(id) ?? null;
}

// Why an app's current outage's check failed (#666), when one said.
export function currentOutageReason(id: string): string | null {
  return state.downReason.get(id) ?? null;
}

// An app's recorded (completed) outages, oldest first.
export function recordedOutages(id: string): RecordedOutage[] {
  return state.outages.get(id) ?? [];
}
