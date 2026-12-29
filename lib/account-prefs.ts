// A signed-in person's preferences, kept with their account (#637): one file
// per account in `prefs/` beside config.yaml, as alert-state.json sits
// beside it, so config.yaml stays the admin's. Each file is the account's
// copy of the browser's personal storage keys (lib/account-prefs-keys.ts),
// as the strings the browser stores; the browser's loaders sanitize them,
// as they do what any visitor's browser holds.
//
// Beside the values, `changed`: the server's time when each key's value last
// changed (#1055), so a change that waited can tell it's older than what the
// account holds, not only different. An older version reads `values` alone,
// and writes the file without `changed`: a key without a time is judged by
// what it was changed from (#1024), as before.
//
// Read on every page load for the signed-in, so each file is cached once
// read; written atomically and 0600, one write per account at a time.
import fs from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "./config/files";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import { USER_ID_PATTERN } from "./schema/auth";
import { MAX_ACCOUNT_PREFS_BYTES, isAccountPrefKey, type AccountPrefKey, type AccountPrefs, type PrefTimes } from "./account-prefs-keys";
import { droppedChoices, mergeDashboardPref } from "./account-prefs-merge";
import { DASHBOARD_KEY, FAVORITES_KEY, sanitizeDashboard, type DashboardPrefs } from "./prefs";
import { MY_BOARD_ID } from "./my-board-ids";

const DIR_NAME = "prefs";
const FILE_VERSION = 1;

// What the file keeps: the values, and when each key last changed.
export type StoredPrefs = { values: AccountPrefs; changed: PrefTimes };

type State = {
  // Each account's copy as last read or written; null for none stored.
  cache: Map<string, StoredPrefs | null>;
  // The write in flight per account, so writes land in order.
  writing: Map<string, Promise<unknown>>;
};
const state = globalSingleton<State>("__ctrlcenterAccountPrefs", () => ({ cache: new Map(), writing: new Map() }));

// Resolved lazily so tests can point CONFIG_PATH at a scratch directory.
function prefsDir(): string {
  const configPath =
    process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), DIR_NAME);
}
function fileOf(id: string): string {
  // An account id is a slug (it can't be "..", or hold a slash), checked
  // again here since it names a file.
  if (!USER_ID_PATTERN.test(id)) throw new Error(`Not an account id: ${id}`);
  return path.join(/* turbopackIgnore: true */ prefsDir(), `${id}.json`);
}

export class PrefsTooLargeError extends Error {}
// The file is there but couldn't be read (#654): nothing may be written over
// it, or what it holds would be lost on every device.
export class PrefsUnreadableError extends Error {}

// Only the known keys, each a string: what a hand edit or an older or newer
// version left in the file otherwise is dropped on read.
export function cleanPrefs(input: unknown): AccountPrefs {
  const out: AccountPrefs = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input)) if (isAccountPrefKey(k) && typeof v === "string") out[k] = v;
  return out;
}

// Only the known keys, each a time a server could have given (#1055).
export function cleanTimes(input: unknown): PrefTimes {
  const out: PrefTimes = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input)) if (isAccountPrefKey(k) && Number.isSafeInteger(v) && (v as number) >= 0) out[k] = v as number;
  return out;
}

export const prefsSize = (values: AccountPrefs): number => Buffer.byteLength(JSON.stringify(values), "utf8");

// The time for a write (#1055): the server's clock, never a device's, and
// later than any the file holds, so a time only goes up, even when the
// clock has been set back between restarts.
function nextTime(changed: PrefTimes): number {
  let highest = 0;
  for (const t of Object.values(changed)) if (typeof t === "number" && t > highest) highest = t;
  return Math.max(Date.now(), highest + 1);
}

// `changed` with this write's time for each key whose value it changes, and
// for each of `also`. A key removed keeps its time: its removal is the
// change a waiting one is older than.
function stamp(was: StoredPrefs, values: AccountPrefs, also: readonly string[] = []): PrefTimes {
  const keys = new Set([...Object.keys(was.values), ...Object.keys(values), ...also].filter(isAccountPrefKey));
  const touched = [...keys].filter((k) => also.includes(k) || was.values[k] !== values[k]);
  if (touched.length === 0) return was.changed;
  const at = nextTime(was.changed);
  const out: PrefTimes = { ...was.changed };
  for (const k of touched) out[k] = at;
  return out;
}

// The file as it is: null when there's none, or when what's there isn't
// JSON (nothing in it can be kept). Any other failure to read it (EACCES,
// EMFILE) throws, and isn't remembered, so the next read tries again.
async function readFromDisk(id: string): Promise<StoredPrefs | null> {
  const file = fileOf(id);
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    log.warn(`couldn't read the preferences of ${id}: ${errorReason(e)}`);
    throw new PrefsUnreadableError(`couldn't read the preferences of ${id}`);
  }
  try {
    const file = JSON.parse(text) as { values?: unknown; changed?: unknown } | null;
    return { values: cleanPrefs(file?.values), changed: cleanTimes(file?.changed) };
  } catch {
    log.warn(`the preferences of ${id} aren't readable JSON; they start afresh`);
    return null;
  }
}

// Inside an account's queue: what's cached, else the file.
async function load(id: string): Promise<StoredPrefs | null> {
  if (state.cache.has(id)) return state.cache.get(id) ?? null;
  const stored = await readFromDisk(id);
  state.cache.set(id, stored);
  return stored;
}

const NOTHING_STORED: StoredPrefs = { values: {}, changed: {} };

// A first read waits behind the account's writes in progress, so it can't
// cache what a write has already replaced (#654). Throws
// PrefsUnreadableError when the file is there but couldn't be read.
export async function readStoredPrefs(id: string): Promise<StoredPrefs | null> {
  if (state.cache.has(id)) return state.cache.get(id) ?? null;
  return queue(id, () => load(id));
}

export async function readAccountPrefs(id: string): Promise<AccountPrefs | null> {
  return (await readStoredPrefs(id))?.values ?? null;
}

// One account's writes, in order; each sees the one before it.
function queue<T>(id: string, task: () => Promise<T>): Promise<T> {
  const prev = state.writing.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  state.writing.set(id, next);
  // Cleared either way, without a second promise that could reject unheard.
  const done = () => {
    if (state.writing.get(id) === next) state.writing.delete(id);
  };
  next.then(done, done);
  return next;
}

// The cap is on the values alone, as before `changed` (#1055), which holds a
// number for each key at most.
async function store(id: string, values: AccountPrefs, changed: PrefTimes): Promise<void> {
  const size = prefsSize(values);
  if (size > MAX_ACCOUNT_PREFS_BYTES) {
    throw new PrefsTooLargeError(
      `Your choices come to ${Math.ceil(size / 1024)} KB, more than the ${MAX_ACCOUNT_PREFS_BYTES / 1024} KB an account keeps. Delete some saved themes to keep them everywhere.`
    );
  }
  await fs.mkdir(prefsDir(), { recursive: true, mode: 0o700 });
  await writeFileAtomic(fileOf(id), JSON.stringify({ version: FILE_VERSION, values, changed }));
  state.cache.set(id, { values, changed });
}

// Replace everything kept for the account (a browser's choices, used
// everywhere). `stampAll`: every key it keeps gets this write's time, changed
// or not, as a backup's do when it's put back (#1055), so a change that
// waited from before it is older.
export function replaceAccountPrefs(id: string, values: AccountPrefs, { stampAll = false } = {}): Promise<StoredPrefs> {
  return queue(id, async () => {
    // A file that's there but can't be read isn't replaced blind.
    const was = (await load(id)) ?? NOTHING_STORED;
    const clean = cleanPrefs(values);
    const changed = stamp(was, clean, stampAll ? Object.keys(clean) : []);
    await store(id, clean, changed);
    return { values: clean, changed };
  });
}

// Change some keys (null removes one), leaving the rest as they are, so two
// devices changing different things don't undo each other.
export async function patchAccountPrefs(id: string, changes: Record<string, string | null>): Promise<AccountPrefs> {
  return (await patchAccountPrefsFrom(id, changes, {})).values;
}

// The same, for a browser that says, for a change that waited, what it
// changed each key from (#1024) and the account's time for the key then
// (#1055). A key the account has changed since, on another device, is
// newer, and this change to it isn't made, unless the account holds what's
// sent already. Since: the key's time is later than the one sent, which
// catches a change set back (Reduced, As themed, Reduced). Where a time is
// missing on either side (a file an older version wrote, a page of one),
// it's judged by what the account holds: something else than it was
// changed from. Those come back as conflicts, with what the account holds.
// But a change to favorites or the rest of the dashboard the times say is
// older is merged with the newer one (#1056), and comes back in `merged`;
// and in `replaced` too where a single choice made with it, the start board
// or My board, wasn't kept, as the account's other change to it stayed.
// `fresh` names the ones of those just made (#1110): merged the same, but
// a choice made with one is the latest, and stays, as all of it does where
// there are no times to merge by.
export function patchAccountPrefsFrom(
  id: string,
  changes: Record<string, string | null>,
  base: Record<string, string | null>,
  at: Record<string, number> = {},
  fresh: readonly string[] = []
): Promise<StoredPrefs & { conflicts: Record<string, string | null>; merged: Record<string, string | null>; replaced: string[] }> {
  return queue(id, async () => {
    const was = (await load(id)) ?? NOTHING_STORED;
    const next: AccountPrefs = { ...was.values };
    const conflicts: Record<string, string | null> = {};
    const merged: Record<string, string | null> = {};
    const replaced: string[] = [];
    const set = (k: AccountPrefKey, v: string | null) => {
      if (typeof v === "string") next[k] = v;
      else delete next[k];
    };
    // The dashboard before favorites, which leave out what it comes to hide.
    const keys = Object.keys(changes).sort((a, b) => Number(a === FAVORITES_KEY) - Number(b === FAVORITES_KEY));
    for (const k of keys) {
      if (!isAccountPrefKey(k)) continue;
      const v = changes[k];
      const held = next[k] ?? null;
      if (held === v) continue;
      const time = was.changed[k];
      const timed = typeof time === "number" && typeof at[k] === "number";
      const newer = timed ? time > at[k] : k in base && held !== base[k] && !fresh.includes(k);
      if (newer && timed && k in base && (k === FAVORITES_KEY || k === DASHBOARD_KEY)) {
        merged[k] = mergeDashboardPref(k === FAVORITES_KEY, base[k], v, held, next[DASHBOARD_KEY] ?? null, fresh.includes(k));
        if (k === DASHBOARD_KEY && droppedChoices(base[k], v, merged[k]).length > 0) replaced.push(k);
        set(k, merged[k]);
      } else if (newer) conflicts[k] = held;
      else set(k, v);
    }
    const changed = stamp(was, next);
    await store(id, next, changed);
    return { values: next, changed, conflicts, merged, replaced };
  });
}

// When the account goes (#637): its preferences go with it.
export function removeAccountPrefs(id: string): Promise<void> {
  return queue(id, async () => {
    await fs.rm(fileOf(id), { force: true });
    state.cache.set(id, null);
  });
}

// The preferences kept for accounts that are no longer there: a restore
// without them, or an edit of the config by hand (#654). A new account with
// the same id would otherwise inherit the last person's.
export async function pruneAccountPrefs(ids: string[]): Promise<void> {
  const known = new Set(ids);
  let files: string[];
  try {
    files = await fs.readdir(prefsDir());
  } catch {
    return;
  }
  for (const f of files) {
    const id = f.endsWith(".json") ? f.slice(0, -5) : "";
    if (USER_ID_PATTERN.test(id) && !known.has(id)) await removeAccountPrefs(id);
  }
}

// For Admin → Backup: every account's preferences, by account id. One that
// can't be read is left out of the backup, with a line in the log, rather
// than failing it.
export async function exportAccountPrefs(ids: string[]): Promise<Record<string, AccountPrefs>> {
  const out: Record<string, AccountPrefs> = {};
  for (const id of ids) {
    const values = await readAccountPrefs(id).catch(() => null);
    if (values && Object.keys(values).length > 0) out[id] = values;
  }
  return out;
}

// How many accounts have each of these uploaded fonts in their look or in a
// theme they saved (#1340): a number, and never whose. A font's id is like
// nothing else in there, so it's looked for in what's stored as it is,
// whichever key a theme has its fonts under. An account whose preferences
// can't be read counts for each (#1386): skipped, deleting a font could say
// nobody uses it.
export async function countFontAccounts(fonts: readonly string[], ids: string[]): Promise<Record<string, number>> {
  const unread = Symbol();
  const read = await Promise.all(ids.map((id) => readAccountPrefs(id).catch(() => unread)));
  const all = read.map((values) => (values === unread ? fonts.join("\n") : Object.values(values ?? {}).join("\n")));
  return Object.fromEntries(fonts.map((font) => [font, all.filter((stored) => stored.includes(font)).length]));
}

// A backup's preferences, for the accounts this instance has; anything else
// in the bundle is ignored. Null for a bundle that isn't one.
export function parseBundledPrefs(input: unknown): Record<string, AccountPrefs> | null {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Record<string, AccountPrefs> = {};
  for (const [id, values] of Object.entries(input)) {
    if (!USER_ID_PATTERN.test(id)) return null;
    const clean = cleanPrefs(values);
    if (prefsSize(clean) > MAX_ACCOUNT_PREFS_BYTES) return null;
    out[id] = clean;
  }
  return out;
}

export async function importAccountPrefs(bundle: Record<string, AccountPrefs>, ids: string[]): Promise<void> {
  const known = new Set(ids);
  // Stamped with the time it's put back (#1055): what a page waited to send
  // from before is older.
  for (const [id, values] of Object.entries(bundle)) if (known.has(id)) await replaceAccountPrefs(id, values, { stampAll: true });
}

// For tests: forget what was read.
export function resetAccountPrefsCache(): void {
  state.cache.clear();
}

// A signed-in account's own dashboard (#643), as the account keeps it:
// never a visitor's or an API token's, which have none on the server.
// Whether its boards and widgets are still theirs to open is the
// caller's to check. Starting on My board (#1219) counts while there is one.
export async function dashboardOf(viewer: { account: { id: string }; token?: unknown } | null): Promise<DashboardPrefs | null> {
  if (!viewer || viewer.token) return null;
  const raw = (await readAccountPrefs(viewer.account.id).catch(() => null))?.[DASHBOARD_KEY];
  if (!raw) return null;
  try {
    const kept = sanitizeDashboard(JSON.parse(raw));
    if (kept?.start !== MY_BOARD_ID || kept.mine) return kept;
    const { start: _none, ...rest } = kept;
    void _none;
    return rest;
  } catch {
    return null;
  }
}

// The board the site's address opens for this person (#643), if they
// chose one (pickBoard falls back to the first they can open).
export async function startBoardOf(viewer: { account: { id: string }; token?: unknown } | null): Promise<string | null> {
  return (await dashboardOf(viewer))?.start ?? null;
}
