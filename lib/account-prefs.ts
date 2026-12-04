// A signed-in person's preferences, kept with their account (#637): one file
// per account in `prefs/` beside config.yaml, as alert-state.json sits
// beside it, so config.yaml stays the admin's. Each file is the account's
// copy of the browser's personal storage keys (lib/account-prefs-keys.ts),
// as the strings the browser stores; the browser's loaders sanitize them,
// as they do what any visitor's browser holds.
//
// Read on every page load for the signed-in, so each file is cached once
// read; written atomically and 0600, one write per account at a time.
import fs from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "./config/files";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import { USER_ID_PATTERN } from "./schema/auth";
import { MAX_ACCOUNT_PREFS_BYTES, isAccountPrefKey, type AccountPrefs } from "./account-prefs-keys";
import { DASHBOARD_KEY, sanitizeDashboard, type DashboardPrefs } from "./prefs";

const DIR_NAME = "prefs";
const FILE_VERSION = 1;

type State = {
  // Each account's values as last read or written; null for none stored.
  cache: Map<string, AccountPrefs | null>;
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

export const prefsSize = (values: AccountPrefs): number => Buffer.byteLength(JSON.stringify(values), "utf8");

// The file as it is: null when there's none, or when what's there isn't
// JSON (nothing in it can be kept). Any other failure to read it (EACCES,
// EMFILE) throws, and isn't remembered, so the next read tries again.
async function readFromDisk(id: string): Promise<AccountPrefs | null> {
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
    return cleanPrefs((JSON.parse(text) as { values?: unknown } | null)?.values);
  } catch {
    log.warn(`the preferences of ${id} aren't readable JSON; they start afresh`);
    return null;
  }
}

// Inside an account's queue: what's cached, else the file.
async function load(id: string): Promise<AccountPrefs | null> {
  if (state.cache.has(id)) return state.cache.get(id) ?? null;
  const values = await readFromDisk(id);
  state.cache.set(id, values);
  return values;
}

// A first read waits behind the account's writes in progress, so it can't
// cache what a write has already replaced (#654). Throws
// PrefsUnreadableError when the file is there but couldn't be read.
export async function readAccountPrefs(id: string): Promise<AccountPrefs | null> {
  if (state.cache.has(id)) return state.cache.get(id) ?? null;
  return queue(id, () => load(id));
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

async function store(id: string, values: AccountPrefs): Promise<void> {
  if (prefsSize(values) > MAX_ACCOUNT_PREFS_BYTES) {
    throw new PrefsTooLargeError(
      `Your choices come to more than ${MAX_ACCOUNT_PREFS_BYTES / 1024} KB, more than an account keeps. Delete a saved theme or two to keep them everywhere.`
    );
  }
  await fs.mkdir(prefsDir(), { recursive: true, mode: 0o700 });
  await writeFileAtomic(fileOf(id), JSON.stringify({ version: FILE_VERSION, values }));
  state.cache.set(id, values);
}

// Replace everything kept for the account (a browser's choices, used
// everywhere).
export function replaceAccountPrefs(id: string, values: AccountPrefs): Promise<AccountPrefs> {
  return queue(id, async () => {
    // A file that's there but can't be read isn't replaced blind.
    await load(id);
    const clean = cleanPrefs(values);
    await store(id, clean);
    return clean;
  });
}

// Change some keys (null removes one), leaving the rest as they are, so two
// devices changing different things don't undo each other.
export function patchAccountPrefs(id: string, changes: Record<string, string | null>): Promise<AccountPrefs> {
  return queue(id, async () => {
    const next: AccountPrefs = { ...((await load(id)) ?? {}) };
    for (const [k, v] of Object.entries(changes)) {
      if (!isAccountPrefKey(k)) continue;
      if (typeof v === "string") next[k] = v;
      else delete next[k];
    }
    await store(id, next);
    return next;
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
  for (const [id, values] of Object.entries(bundle)) if (known.has(id)) await replaceAccountPrefs(id, values);
}

// For tests: forget what was read.
export function resetAccountPrefsCache(): void {
  state.cache.clear();
}

// A signed-in account's own dashboard (#643), as the account keeps it:
// never a visitor's or an API token's, which have none on the server.
// Whether its boards and widgets are still theirs to open is the
// caller's to check.
export async function dashboardOf(viewer: { account: { id: string }; token?: unknown } | null): Promise<DashboardPrefs | null> {
  if (!viewer || viewer.token) return null;
  const raw = (await readAccountPrefs(viewer.account.id).catch(() => null))?.[DASHBOARD_KEY];
  if (!raw) return null;
  try {
    return sanitizeDashboard(JSON.parse(raw));
  } catch {
    return null;
  }
}

// The board the site's address opens for this person (#643), if they
// chose one (pickBoard falls back to the first they can open).
export async function startBoardOf(viewer: { account: { id: string }; token?: unknown } | null): Promise<string | null> {
  return (await dashboardOf(viewer))?.start ?? null;
}
