// The browser's half of keeping preferences with the account (#637): read
// this browser's copy, send what changed, and finish sending before the
// page goes or the person signs out. The page-load half, which brings the
// account's copy before the first paint, is mirrorAccountPrefs.
import {
  ACCOUNT_MARK_KEY,
  ACCOUNT_PREF_KEYS,
  DASHBOARD_KEYS,
  OWN_PREFS_KEY,
  PENDING_KEY,
  VISITOR_KEY,
  type AccountPrefs,
  type AccountPrefsBoot,
  type PrefTimes,
} from "./account-prefs-keys";

declare global {
  interface Window {
    __ccAccountPrefs?: AccountPrefsBoot;
  }
}

export function readLocalPrefs(): AccountPrefs {
  const out: AccountPrefs = {};
  try {
    for (const k of ACCOUNT_PREF_KEYS) {
      const v = window.localStorage.getItem(k);
      if (v !== null) out[k] = v;
    }
  } catch {
    // Storage refused: nothing to send.
  }
  return out;
}

export function writeLocalPrefs(values: AccountPrefs): void {
  try {
    for (const k of ACCOUNT_PREF_KEYS) {
      const v = values[k];
      if (typeof v === "string") window.localStorage.setItem(k, v);
      else window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

// The keys this browser changed for `id` that the account hasn't confirmed
// (#654), kept across a reload, with what the account held for each when it
// was changed here (#1024) and the account's time for it then (#1055): if
// the account's time is later by the next load (or, without one, it holds
// something else), that's newer, from elsewhere, and it wins. `replaced`:
// those the account merged leaving out a single choice made here (#1056),
// for the next load to say so, as it says a conflict.
type PendingRecord = { keys: string[]; base: Record<string, string | null>; at: Record<string, number>; replaced?: string[] };

function readPendingRecord(id: string): PendingRecord {
  try {
    const p = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as {
      id?: unknown;
      keys?: unknown;
      base?: unknown;
      at?: unknown;
      replaced?: unknown;
    } | null;
    if (!p || p.id !== id || !Array.isArray(p.keys)) return { keys: [], base: {}, at: {} };
    const keys = p.keys.filter((k): k is string => typeof k === "string");
    const base: Record<string, string | null> = {};
    if (p.base && typeof p.base === "object") {
      for (const [k, v] of Object.entries(p.base as Record<string, unknown>)) {
        if (keys.includes(k) && (typeof v === "string" || v === null)) base[k] = v;
      }
    }
    const at: Record<string, number> = {};
    if (p.at && typeof p.at === "object") {
      for (const [k, v] of Object.entries(p.at as Record<string, unknown>)) {
        if (keys.includes(k) && Number.isSafeInteger(v) && (v as number) >= 0) at[k] = v as number;
      }
    }
    const replaced = Array.isArray(p.replaced) ? p.replaced.filter((k): k is string => typeof k === "string" && keys.includes(k)) : [];
    return { keys, base, at, ...(replaced.length ? { replaced } : {}) };
  } catch {
    return { keys: [], base: {}, at: {} };
  }
}

export function readPending(id: string): string[] {
  return readPendingRecord(id).keys;
}

function writePending(id: string, keys: string[], from: Omit<PendingRecord, "keys"> = readPendingRecord(id)): void {
  try {
    if (keys.length === 0) window.localStorage.removeItem(PENDING_KEY);
    else {
      const only = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));
      const replaced = (from.replaced ?? []).filter((k) => keys.includes(k));
      window.localStorage.setItem(
        PENDING_KEY,
        JSON.stringify({ id, keys, base: only(from.base), at: only(from.at), ...(replaced.length ? { replaced } : {}) })
      );
    }
  } catch {
    // ignore
  }
}

// The account's time for `k` as this page knows it (#1055): none yet is 0,
// earlier than any; unknown (`times` null, a page told none) leaves it to
// what it was changed from.
function timeOf(times: PrefTimes | null, k: string, into: Record<string, number>): void {
  if (times) into[k] = times[k as keyof PrefTimes] ?? 0;
  else delete into[k];
}

// `keys` changed here, from what the account held as far as this page knew
// (`held`, with its times). A key already waiting keeps what it was first
// changed from.
export function addPending(id: string, keys: string[], held: AccountPrefs, times: PrefTimes | null = null): void {
  if (keys.length === 0) return;
  const p = readPendingRecord(id);
  const base = { ...p.base };
  const at = { ...p.at };
  for (const k of keys) {
    if (p.keys.includes(k)) continue;
    base[k] = held[k as keyof AccountPrefs] ?? null;
    timeOf(times, k, at);
  }
  writePending(id, [...new Set([...p.keys, ...keys])], { base, at, replaced: p.replaced });
}

// The keys the account now holds as this browser has them: confirmed, unless
// they changed again while the send was out, when what was sent is what the
// account holds now, as of its time in `times`.
export function settlePending(id: string, sent: Record<string, string | null>, times: PrefTimes | null = null): void {
  const now = readLocalPrefs();
  const confirmed = (k: string) => k in sent && (sent[k] ?? undefined) === now[k as keyof AccountPrefs];
  const p = readPendingRecord(id);
  const base = { ...p.base };
  const at = { ...p.at };
  for (const k of Object.keys(sent)) {
    base[k] = sent[k];
    timeOf(times, k, at);
  }
  writePending(
    id,
    p.keys.filter((k) => !confirmed(k)),
    { base, at, replaced: p.replaced }
  );
}

// Keys whose change the account merged with a newer one (#1056) while this
// page stays as it was: what was sent is in the account's merge now, so a
// change made here since is a change from that. The time stays the one
// from before the merge, so the account merges each send of the key until
// the page loads again with its copy. `replaced`: those of them whose merge
// left out a start board or My board chosen here, which the next load says.
export function mergedPending(id: string, sent: Record<string, string | null>, replaced: readonly string[] = []): void {
  const p = readPendingRecord(id);
  const base = { ...p.base };
  for (const k of Object.keys(sent)) if (p.keys.includes(k)) base[k] = sent[k];
  writePending(id, p.keys, { base, at: p.at, replaced: [...new Set([...(p.replaced ?? []), ...replaced])] });
}

export function clearPending(): void {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

// The keys whose values differ, as a PATCH body's values (null: gone).
export function prefsDiff(from: AccountPrefs, to: AccountPrefs): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of ACCOUNT_PREF_KEYS) {
    if (from[k] !== to[k]) out[k] = to[k] ?? null;
  }
  return out;
}

// "signed-out": the session this page had is over (#1022), so nothing goes
// until the account signs in again.
export type SendResult = "ok" | "too-large" | "failed" | "signed-out";

// The times in an answer (#1055), or null for none: one from a version that
// doesn't keep them.
function timesIn(input: unknown): PrefTimes | null {
  if (!input || typeof input !== "object") return null;
  const out: PrefTimes = {};
  for (const k of ACCOUNT_PREF_KEYS) {
    const v = (input as Record<string, unknown>)[k];
    if (Number.isSafeInteger(v) && (v as number) >= 0) out[k] = v as number;
  }
  return out;
}

export async function sendPrefs(
  method: "PUT" | "PATCH",
  values: Record<string, string | null>,
  opts: { keepalive?: boolean; base?: Record<string, string | null>; at?: Record<string, number> } = {}
): Promise<{
  result: SendResult;
  message?: string;
  conflicts?: Record<string, string | null>;
  merged?: Record<string, string | null>;
  // Merged keys whose start board or My board chosen here wasn't kept.
  replaced?: string[];
  changed?: PrefTimes | null;
}> {
  try {
    const base = opts.base && Object.keys(opts.base).length > 0 ? opts.base : undefined;
    const at = opts.at && Object.keys(opts.at).length > 0 ? opts.at : undefined;
    const res = await fetch("/api/account/prefs", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ values, ...(base ? { base } : {}), ...(at ? { at } : {}) }),
      keepalive: opts.keepalive,
    });
    if (res.ok) {
      // Saved only when the account says so: a sign-in proxy whose session
      // lapsed answers with its own page, which isn't (#1022).
      const body = (await res.json().catch(() => null)) as {
        ok?: unknown;
        conflicts?: Record<string, string | null>;
        merged?: Record<string, string | null>;
        replaced?: unknown;
        changed?: unknown;
      } | null;
      if (res.redirected || body?.ok !== true) return { result: "failed" };
      return {
        result: "ok",
        conflicts: body.conflicts && typeof body.conflicts === "object" ? body.conflicts : undefined,
        merged: body.merged && typeof body.merged === "object" ? body.merged : undefined,
        replaced: Array.isArray(body.replaced) ? body.replaced.filter((k): k is string => typeof k === "string") : undefined,
        changed: timesIn(body.changed),
      };
    }
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    // A 413 the account didn't send is a proxy's own limit on a request
    // (#1060), not the account being full.
    const message =
      res.status === 413 && !body?.error
        ? "It was refused as too big on its way to your account: a proxy in front of CtrlCenter limits what a request can carry."
        : body?.error;
    return { result: res.status === 413 ? "too-large" : res.status === 401 ? "signed-out" : "failed", message };
  } catch {
    return { result: "failed" };
  }
}

// The account's copy as it is now (#1057), for a page left open to see what
// other devices changed: `values` null when it keeps nothing, with when each
// key last changed (#1055; null from a version that doesn't say); undefined
// when it couldn't be read (offline, signed out, or an answer that isn't the
// account's).
export async function readAccountCopy(): Promise<{ values: AccountPrefs | null; changed: PrefTimes | null } | undefined> {
  try {
    const res = await fetch("/api/account/prefs", { cache: "no-store" });
    if (!res.ok || res.redirected) return undefined;
    const body = (await res.json().catch(() => null)) as { values?: unknown; changed?: unknown } | null;
    if (!body || !("values" in body)) return undefined;
    const changed = timesIn(body.changed);
    if (body.values === null) return { values: null, changed };
    if (typeof body.values !== "object") return undefined;
    const out: AccountPrefs = {};
    for (const k of ACCOUNT_PREF_KEYS) {
      const v = (body.values as Record<string, unknown>)[k];
      if (typeof v === "string") out[k] = v;
    }
    return { values: out, changed };
  } catch {
    return undefined;
  }
}

// What the account held for each of `keys` when it was changed here, and
// its time for each then, where those are known (#1024, #1055).
export function pendingFrom(id: string, keys: string[]): { base: Record<string, string | null>; at: Record<string, number> } {
  const { base, at } = readPendingRecord(id);
  const only = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));
  return { base: only(base), at: only(at) };
}

// A value the account refused as more than it keeps (#1023), remembered by
// this browser, so it isn't sent again with every page load (#1053), and
// the message isn't shown again, until the value changes.
const REFUSED_KEY = "ctrlcenter:prefs-too-large";
export type Refused = { id: string; key: string; hash: string; message: string };

// A short fingerprint of a value, to know it again without keeping it twice.
export function fingerprint(v: string | null): string {
  if (v === null) return "null";
  let h = 5381;
  for (let i = 0; i < v.length; i++) h = ((h << 5) + h + v.charCodeAt(i)) | 0;
  return `${v.length}:${(h >>> 0).toString(36)}`;
}

export function readRefused(id: string): Refused | null {
  try {
    const r = JSON.parse(window.localStorage.getItem(REFUSED_KEY) ?? "null") as Partial<Refused> | null;
    return r && r.id === id && typeof r.key === "string" && typeof r.hash === "string" && typeof r.message === "string"
      ? (r as Refused)
      : null;
  } catch {
    return null;
  }
}

export function writeRefused(r: Refused | null): void {
  try {
    if (r) window.localStorage.setItem(REFUSED_KEY, JSON.stringify(r));
    else window.localStorage.removeItem(REFUSED_KEY);
  } catch {
    // ignore
  }
}

// What a flush did: sent (or nothing to send), refused as too large, failed,
// or nothing to flush through, the page not syncing (a visitor, or the
// account's question unanswered).
export type FlushResult = SendResult | "inactive";

// The page is about to go, or load again, by itself: sign-out, and the
// switch under On this browser, once what's waiting is sent. Until then it
// doesn't load again on its own to show the account's copy
// (components/prefs/reloadWhenFree.ts): a load as sign-out's request was
// out lost the provider's sign-out (#504) and could come back signed in,
// and one before the switch was written lost the switch. The function
// given back ends it, for a switch that couldn't be made.
let leaving = 0;
export function leavePage(): () => void {
  leaving++;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    leaving--;
  };
}
export const pageIsLeaving = (): boolean => leaving > 0;

// What sign-out and Save now wait on: the sync's pending send, if a page
// has one.
let flusher: (() => Promise<SendResult>) | null = null;
export function registerPrefsFlush(f: (() => Promise<SendResult>) | null): void {
  flusher = f;
}
export async function flushAccountPrefs(): Promise<FlushResult> {
  if (!flusher) return "inactive";
  return flusher().catch((): SendResult => "failed");
}

// Whether this browser keeps its own choices for this account instead of
// following it (#1020).
export function keepsOwnPrefs(accountId: string): boolean {
  try {
    return window.localStorage.getItem(OWN_PREFS_KEY) === accountId;
  } catch {
    return false;
  }
}

// What of `values` a page that syncs `accountId` may send now (#1020): all
// of it while it follows the account; only the dashboard, which follows the
// account either way, while it keeps its own look and settings, or once it
// has switched since the page loaded, here or in another tab, so a page on
// its way out can't send one look over the other.
export function sendable(accountId: string, keepsOwn: boolean, values: AccountPrefs): AccountPrefs {
  return keepsOwn || keepsOwnPrefs(accountId) ? dashboardOf(values) : values;
}

export function dashboardOf(values: AccountPrefs): AccountPrefs {
  const out: AccountPrefs = {};
  for (const k of DASHBOARD_KEYS) if (typeof values[k] === "string") out[k] = values[k];
  return out;
}

function readStash(): AccountPrefs {
  try {
    const o: unknown = JSON.parse(window.localStorage.getItem(VISITOR_KEY) ?? "null");
    return o && typeof o === "object" ? (o as AccountPrefs) : {};
  } catch {
    return {};
  }
}

// This browser keeps its own look and settings for the account from now on
// (#1020): what was changed here goes to the account first; then the ones
// this browser shows signed out come back (the site's, if it had none),
// the dashboard staying the account's, and the page loads again to show
// them. From the moment it switches, no page here sends this browser's
// look to the account. Answers "failed" and changes nothing when the
// account couldn't be reached, so nothing made here is lost.
export async function keepOwnPrefsHere(accountId: string): Promise<"ok" | "failed"> {
  const stay = leavePage();
  const sent = await flushAccountPrefs();
  if (sent === "failed" || sent === "signed-out") {
    stay();
    return "failed";
  }
  try {
    const store = window.localStorage;
    // Only a copy marked as the account's is put away: unmarked (the
    // account's couldn't be read when the page loaded), what's here is
    // this browser's own, and the next load sorts it out.
    const theirs = store.getItem(ACCOUNT_MARK_KEY) === accountId;
    store.setItem(OWN_PREFS_KEY, accountId);
    if (theirs) {
      const stash = readStash();
      store.setItem(VISITOR_KEY, JSON.stringify(stash));
      const own = { ...stash };
      for (const k of DASHBOARD_KEYS) delete own[k];
      writeLocalPrefs({ ...own, ...dashboardOf(readLocalPrefs()) });
    }
    // A dashboard change the account hasn't confirmed still goes.
    writePending(
      accountId,
      readPending(accountId).filter((k) => (DASHBOARD_KEYS as readonly string[]).includes(k))
    );
  } catch {
    stay();
    return "failed";
  }
  window.location.reload();
  // Loading again already: a second ask is the same load.
  stay();
  return "ok";
}

// Follow the account here again (#1020): a dashboard change still to send
// goes first; this browser's look and settings, as they are now, are kept
// aside for when it signs out, with its own dashboard; and on the next load
// the account's come back (or, with none kept, this browser's become its).
export async function followAccountPrefs(): Promise<"ok" | "failed"> {
  const stay = leavePage();
  const sent = await flushAccountPrefs();
  if (sent === "failed" || sent === "signed-out") {
    stay();
    return "failed";
  }
  try {
    const store = window.localStorage;
    const own = readLocalPrefs();
    for (const k of DASHBOARD_KEYS) delete own[k];
    store.setItem(VISITOR_KEY, JSON.stringify({ ...own, ...dashboardOf(readStash()) }));
    store.removeItem(OWN_PREFS_KEY);
  } catch {
    stay();
    return "failed";
  }
  window.location.reload();
  // Loading again already: a second ask is the same load.
  stay();
  return "ok";
}
