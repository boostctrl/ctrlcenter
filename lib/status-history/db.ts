// SQLite persistence for the uptime history (#278), on Node's built-in
// node:sqlite (no native dependency). ./store.ts keeps the whole
// history in memory as its read model; this file only loads it at startup and
// writes what changed since the last flush. That makes each poll a handful of
// upserts and inserts instead of re-serializing 90 days of buckets, and
// retention a DELETE.
//
// The database (status-history.db) lives beside config.yaml, where the JSON
// file used to. A file from an older build is imported once (see
// ./store.ts) and left where it is.
import { accessSync, chmodSync, constants, statSync } from "fs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "url";
import type { CheckChange } from "./aggregate";

export type { DatabaseSync };

export type BucketRow = {
  app: string;
  hour: number;
  up: number;
  down: number;
  msCount: number;
  msSum: number;
  msMax: number;
  maint?: number;
};
export type ReadingRow = { app: string; t: number; up: boolean; ms?: number; maint?: boolean };
// `reason`: why its check failed (#666), from the first failed check.
export type OutageRow = { app: string; start: number; end: number; note?: string; reason?: string };

// Where an app's check changed (#1196), with that hour's tally since.
export type ChangeRow = { app: string } & CheckChange;

export type HistoryRows = {
  buckets: BucketRow[];
  readings: ReadingRow[];
  downSince: { app: string; since: number; reason?: string }[];
  outages: OutageRow[];
  // What each app was last checked for, hashed, and where that changed.
  checkedAs?: { app: string; question: string }[];
  changes?: ChangeRow[];
};

// One flush's worth of changes. Apps in `dropApps` are deleted first, so a
// later upsert in the same flush still lands.
export type HistoryChanges = {
  dropApps: string[];
  // Changed hour buckets, upserted whole.
  buckets: BucketRow[];
  // Readings recorded since the last flush (append-only).
  readings: ReadingRow[];
  // Current-outage marks: a number sets it, null clears it.
  downSince: { app: string; since: number | null; reason?: string }[];
  // Each listed app's full outage list replaces what's stored (outages change
  // only on recovery or a note edit, and are capped, so this stays small).
  outages: { app: string; list: OutageRow[] }[];
  // The same for where its check changed, with what it's checked for now.
  checks?: { app: string; question: string; changes: ChangeRow[] }[];
  // Retention cut-offs.
  minHour: number;
  minReadingT: number;
  minOutageEnd: number;
  // Bookkeeping values to set in the same transaction.
  meta?: Record<string, string>;
};

const SCHEMA_VERSION = 1;

// The writable open. SQLite opens a file it may not write read-only without
// a word, and creates the -wal and -shm files beside it with the file's own
// mode, so a 0444 file gave a handle every flush reused and failed on, and
// side files that kept later opens read-only after the file was made
// writable again (#439). So a file that can't be written is a failed open
// before SQLite touches it, side files an earlier read-only open left behind
// get the file's mode back, and a handle that still can't write is a failed
// open too. The caller (./store.ts) retries a failed open on every flush.
export function openHistoryDb(file: string): DatabaseSync {
  checkWritable(file);
  const db = new DatabaseSync(file);
  try {
    // WAL keeps a crash mid-flush from tearing the file; NORMAL sync is the
    // usual pairing (a power cut can lose the last flush, never corrupt).
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    const version = schemaVersion(db);
    if (version < 1) {
      db.exec(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS buckets (
          app TEXT NOT NULL, hour INTEGER NOT NULL,
          up INTEGER NOT NULL, down INTEGER NOT NULL,
          ms_count INTEGER NOT NULL, ms_sum INTEGER NOT NULL, ms_max INTEGER NOT NULL,
          PRIMARY KEY (app, hour)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS buckets_hour ON buckets (hour);
        -- No (app, t) key: one round may record an app more than once.
        CREATE TABLE IF NOT EXISTS readings (
          app TEXT NOT NULL, t INTEGER NOT NULL, up INTEGER NOT NULL, ms INTEGER
        );
        CREATE INDEX IF NOT EXISTS readings_app_t ON readings (app, t);
        CREATE INDEX IF NOT EXISTS readings_t ON readings (t);
        CREATE TABLE IF NOT EXISTS down_since (
          app TEXT PRIMARY KEY, since INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS outages (
          app TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, note TEXT
        );
        CREATE INDEX IF NOT EXISTS outages_app ON outages (app, start);
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        PRAGMA user_version = ${SCHEMA_VERSION};
        COMMIT;
      `);
    }
    addMaintColumns(db);
    addReasonColumns(db);
    addCheckTables(db);
    // A write SQLite refuses on a read-only handle. BEGIN IMMEDIATE alone
    // passes on one in WAL mode; the statement is what's checked. Closing
    // after a failure rolls the transaction back.
    db.exec("BEGIN IMMEDIATE; DELETE FROM meta WHERE 0; ROLLBACK;");
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

// Throws SQLite's own read-only error for an existing file the app can't
// write; a missing one is created by the open. For a file it can, makes the
// side files writable again where a read-only open (before #439) created
// them unwritable. One the app doesn't own stays as it is, and the open's
// write check reports it.
function checkWritable(file: string): void {
  try {
    accessSync(file, constants.W_OK);
  } catch (e) {
    if (isMissing(e)) return;
    throw new Error("attempt to write a readonly database");
  }
  const mode = statSync(file).mode & 0o666;
  for (const side of [`${file}-wal`, `${file}-shm`]) {
    try {
      accessSync(side, constants.W_OK);
    } catch (e) {
      if (isMissing(e)) continue;
      try {
        chmodSync(side, mode);
      } catch {
        // Not ours to change.
      }
    }
  }
}

// Open an existing database for reading only (#428): on a volume the app
// can't write to, the file still holds the history. A WAL-mode database
// needs its -shm file created beside it even to be read, which is just what
// such a volume refuses, so the file is opened as immutable — SQLite then
// reads it with no locks and no side files. A file changing under an
// immutable read can come back wrong, but this is one read of a file the app
// itself can't write, and an error falls back to running on from memory
// (./store.ts, which also closes the handle once the rows are out).
export function openHistoryDbReadOnly(file: string): DatabaseSync {
  const url = pathToFileURL(file);
  url.searchParams.set("immutable", "1");
  const db = new DatabaseSync(url, { readOnly: true });
  try {
    if (schemaVersion(db) < 1) throw new Error("status history database has no tables");
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

// The file's schema version — refusing a newer build's, whose tables may not
// mean what this build's statements assume.
function schemaVersion(db: DatabaseSync): number {
  const { user_version: version } = db
    .prepare("PRAGMA user_version")
    .get() as { user_version: number };
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `status history database is from a newer version (schema ${version})`
    );
  }
  return version;
}

// Maintenance tallies (#293) as added columns rather than a schema version:
// an older build still opens the file (its statements name their columns, so
// it never reads these and its inserts take the default), where a version
// bump would make a downgrade refuse the whole history.
function addMaintColumns(db: DatabaseSync): void {
  for (const table of ["buckets", "readings"]) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === "maint")) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN maint INTEGER NOT NULL DEFAULT 0`);
    }
  }
}

// Why an outage's check failed (#666): a column on the open mark and on the
// recorded outages, added in place. A file opened read-only keeps the shape it
// has, so reads ask for the column only where it is (hasColumn).
function addReasonColumns(db: DatabaseSync): void {
  for (const table of ["down_since", "outages"]) {
    if (!hasColumn(db, table, "reason")) db.exec(`ALTER TABLE ${table} ADD COLUMN reason TEXT`);
  }
}

// Where an app's check changed (#1196), in tables of their own, as the
// columns above are added: an older build opens the file and never looks.
function addCheckTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS checked_as (app TEXT PRIMARY KEY, question TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS check_changes (
      app TEXT NOT NULL, at INTEGER NOT NULL,
      up INTEGER NOT NULL, down INTEGER NOT NULL, maint INTEGER NOT NULL,
      ms_count INTEGER NOT NULL, ms_sum INTEGER NOT NULL, ms_max INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS check_changes_app ON check_changes (app, at);
  `);
}

const hasTable = (db: DatabaseSync, table: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined;

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

export function readHistoryRows(
  db: DatabaseSync,
  cutoffs: { minReadingT: number; minOutageEnd: number }
): HistoryRows {
  const buckets = db
    .prepare(
      "SELECT app, hour, up, down, maint, ms_count AS msCount, ms_sum AS msSum, ms_max AS msMax FROM buckets"
    )
    .all() as BucketRow[];
  const readings = (
    db
      .prepare("SELECT app, t, up, ms, maint FROM readings WHERE t >= ? ORDER BY rowid")
      .all(cutoffs.minReadingT) as {
      app: string;
      t: number;
      up: number;
      ms: number | null;
      maint: number;
    }[]
  ).map((r) => {
    const row: ReadingRow = { app: r.app, t: r.t, up: r.up === 1 };
    if (r.ms != null) row.ms = r.ms;
    if (r.maint) row.maint = true;
    return row;
  });
  const reasonOf = (table: string) => (hasColumn(db, table, "reason") ? "reason" : "NULL AS reason");
  const downSince = (
    db.prepare(`SELECT app, since, ${reasonOf("down_since")} FROM down_since`).all() as {
      app: string;
      since: number;
      reason: string | null;
    }[]
  ).map((d) => (d.reason ? { app: d.app, since: d.since, reason: d.reason } : { app: d.app, since: d.since }));
  const outages = (
    db
      .prepare(
        `SELECT app, start, end, note, ${reasonOf("outages")} FROM outages WHERE end >= ? ORDER BY app, start`
      )
      .all(cutoffs.minOutageEnd) as {
      app: string;
      start: number;
      end: number;
      note: string | null;
      reason: string | null;
    }[]
  ).map((o) => {
    const row: OutageRow = { app: o.app, start: o.start, end: o.end };
    if (o.note) row.note = o.note;
    if (o.reason) row.reason = o.reason;
    return row;
  });
  // A file opened read-only that an older build wrote has neither table.
  const marked = hasTable(db, "checked_as") && hasTable(db, "check_changes");
  const checkedAs = marked ? (db.prepare("SELECT app, question FROM checked_as").all() as { app: string; question: string }[]) : [];
  const changes = marked
    ? (db
        .prepare(
          "SELECT app, at, up, down, maint, ms_count AS msCount, ms_sum AS msSum, ms_max AS msMax FROM check_changes WHERE at >= ? ORDER BY app, at"
        )
        .all(cutoffs.minOutageEnd) as ChangeRow[])
    : [];
  return { buckets, readings, downSince, outages, checkedAs, changes };
}

export function readMeta(db: DatabaseSync, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value;
}

// Apply one flush atomically: everything lands or nothing does.
export function writeHistoryChanges(db: DatabaseSync, c: HistoryChanges): void {
  db.exec("BEGIN");
  try {
    for (const table of ["buckets", "readings", "down_since", "outages", "checked_as", "check_changes"]) {
      const del = db.prepare(`DELETE FROM ${table} WHERE app = ?`);
      for (const app of c.dropApps) del.run(app);
    }
    const bucket = db.prepare(`
      INSERT INTO buckets (app, hour, up, down, maint, ms_count, ms_sum, ms_max)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (app, hour) DO UPDATE SET
        up = excluded.up, down = excluded.down, maint = excluded.maint,
        ms_count = excluded.ms_count, ms_sum = excluded.ms_sum, ms_max = excluded.ms_max`);
    for (const b of c.buckets)
      bucket.run(b.app, b.hour, b.up, b.down, b.maint ?? 0, b.msCount, b.msSum, b.msMax);
    const reading = db.prepare(
      "INSERT INTO readings (app, t, up, ms, maint) VALUES (?, ?, ?, ?, ?)"
    );
    for (const r of c.readings)
      reading.run(r.app, r.t, r.up ? 1 : 0, r.ms ?? null, r.maint ? 1 : 0);
    const setDown = db.prepare(
      "INSERT INTO down_since (app, since, reason) VALUES (?, ?, ?) ON CONFLICT (app) DO UPDATE SET since = excluded.since, reason = excluded.reason"
    );
    const clearDown = db.prepare("DELETE FROM down_since WHERE app = ?");
    for (const d of c.downSince) {
      if (d.since === null) clearDown.run(d.app);
      else setDown.run(d.app, d.since, d.reason ?? null);
    }
    const clearOutages = db.prepare("DELETE FROM outages WHERE app = ?");
    const outage = db.prepare(
      "INSERT INTO outages (app, start, end, note, reason) VALUES (?, ?, ?, ?, ?)"
    );
    for (const { app, list } of c.outages) {
      clearOutages.run(app);
      for (const o of list) outage.run(app, o.start, o.end, o.note ?? null, o.reason ?? null);
    }
    const askedFor = db.prepare(
      "INSERT INTO checked_as (app, question) VALUES (?, ?) ON CONFLICT (app) DO UPDATE SET question = excluded.question"
    );
    const clearChanges = db.prepare("DELETE FROM check_changes WHERE app = ?");
    const change = db.prepare(
      "INSERT INTO check_changes (app, at, up, down, maint, ms_count, ms_sum, ms_max) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const { app, question, changes } of c.checks ?? []) {
      askedFor.run(app, question);
      clearChanges.run(app);
      for (const m of changes) change.run(app, m.at, m.up, m.down, m.maint ?? 0, m.msCount, m.msSum, m.msMax);
    }
    db.prepare("DELETE FROM check_changes WHERE at < ?").run(c.minOutageEnd);
    db.prepare("DELETE FROM buckets WHERE hour < ?").run(c.minHour);
    db.prepare("DELETE FROM readings WHERE t < ?").run(c.minReadingT);
    db.prepare("DELETE FROM outages WHERE end < ?").run(c.minOutageEnd);
    const meta = db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value"
    );
    for (const [key, value] of Object.entries(c.meta ?? {})) meta.run(key, value);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
