// The browser's half of keeping preferences with the account (#637): read
// this browser's copy, send what changed, and finish sending before the
// page goes or the person signs out. The page-load half, which brings the
// account's copy before the first paint, is mirrorAccountPrefs.
import { PREFS_KEY, firstShown, loadPrefs } from "./prefs";
import { fingerprint } from "./fingerprint";
import { OWN_PREFS_COOKIE, VISITORS, ownPrefsCookie } from "./own-prefs-cookie";
import {
  ACCOUNT_MARK_KEY,
  ACCOUNT_PREF_KEYS,
  DASHBOARD_KEYS,
  NOT_KEPT_KEY,
  OWN_PREFS_KEY,
  PENDING_KEY,
  VISITOR_KEY,
  type AccountPrefs,
  type AccountPrefsBoot,
  type PrefTimes,
  type ReplacedChoices,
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

// Puts these keys' values in this browser's copy, leaving the rest as they
// are; false when storage refused, with what it had put back.
export function putLocalPrefs(values: Record<string, string | null>): boolean {
  const before = readLocalPrefs();
  const put = (k: string, v: string | null | undefined) => (typeof v === "string" ? window.localStorage.setItem(k, v) : window.localStorage.removeItem(k));
  try {
    for (const [k, v] of Object.entries(values)) put(k, v);
    return true;
  } catch {
    try {
      for (const k of Object.keys(values)) put(k, before[k as keyof AccountPrefs]);
    } catch {
      // Refused outright: nothing was put.
    }
    return false;
  }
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
// for the next load to say so, as it says a conflict; and `choices`, which
// ("start", "mine"), as the page that sent it worked out from what it was
// changed from, which the merge's base no longer is.
type PendingRecord = {
  keys: string[];
  base: Record<string, string | null>;
  at: Record<string, number>;
  replaced?: string[];
  choices?: string[];
};

function readPendingRecord(id: string): PendingRecord {
  try {
    const p = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as {
      id?: unknown;
      keys?: unknown;
      base?: unknown;
      at?: unknown;
      replaced?: unknown;
      choices?: unknown;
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
    const choices = replaced.length && Array.isArray(p.choices) ? p.choices.filter((c): c is string => c === "start" || c === "mine") : [];
    return { keys, base, at, ...(replaced.length ? { replaced } : {}), ...(choices.length ? { choices } : {}) };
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
      const choices = replaced.length ? (from.choices ?? []) : [];
      window.localStorage.setItem(
        PENDING_KEY,
        JSON.stringify({
          id,
          keys,
          base: only(from.base),
          at: only(from.at),
          ...(replaced.length ? { replaced } : {}),
          ...(choices.length ? { choices } : {}),
        })
      );
    }
  } catch {
    // ignore
  }
  // Not on a page about to go: signing out has taken the cookie away.
  if (told.id === id && told.mark !== "" && !pageIsLeaving()) tellOwnPrefs(id, told.mark);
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
  writePending(id, [...new Set([...p.keys, ...keys])], { base, at, replaced: p.replaced, choices: p.choices });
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
    { base, at, replaced: p.replaced, choices: p.choices }
  );
}

// Keys whose change the account merged with a newer one (#1056) while this
// page stays as it was: what was sent is in the account's merge now, so a
// change made here since is a change from that. The time stays the one
// from before the merge, so the account merges each send of the key until
// the page loads again with its copy. `replaced`: those of them whose merge
// left out a start board or My board chosen here, which the next load says,
// and `choices`, which of the two.
export function mergedPending(
  id: string,
  sent: Record<string, string | null>,
  replaced: readonly string[] = [],
  choices: readonly string[] = []
): void {
  const p = readPendingRecord(id);
  const base = { ...p.base };
  for (const k of Object.keys(sent)) if (p.keys.includes(k)) base[k] = sent[k];
  writePending(id, p.keys, {
    base,
    at: p.at,
    replaced: [...new Set([...(p.replaced ?? []), ...replaced])],
    choices: [...new Set([...(p.choices ?? []), ...choices])],
  });
}

// A change made here that the account didn't keep, still to be read (#1110):
// kept across pages until My account has shown it, as the page it's found
// on may be one that says nothing of it.
export type NotKept = { keys: string[]; choices: ReplacedChoices | null };

export function readNotKept(id: string): NotKept | null {
  try {
    const r = JSON.parse(window.localStorage.getItem(NOT_KEPT_KEY) ?? "null") as { id?: unknown; keys?: unknown; choices?: unknown } | null;
    if (!r || r.id !== id || !Array.isArray(r.keys)) return null;
    const keys = r.keys.filter((k): k is string => (ACCOUNT_PREF_KEYS as readonly unknown[]).includes(k));
    if (keys.length === 0) return null;
    const c = (r.choices && typeof r.choices === "object" ? r.choices : {}) as Record<string, unknown>;
    const choices: ReplacedChoices = {};
    if ("start" in c) choices.start = typeof c.start === "string" ? c.start : null;
    if (c.mine === true) choices.mine = true;
    if (Array.isArray(c.prefs)) choices.prefs = c.prefs.filter((x): x is string => typeof x === "string");
    return { keys, choices: Object.keys(choices).length > 0 ? choices : null };
  } catch {
    return null;
  }
}

export function writeNotKept(id: string, r: NotKept | null): void {
  try {
    if (r && r.keys.length > 0) window.localStorage.setItem(NOT_KEPT_KEY, JSON.stringify({ id, keys: r.keys, ...(r.choices ? { choices: r.choices } : {}) }));
    else window.localStorage.removeItem(NOT_KEPT_KEY);
  } catch {
    // ignore
  }
}

// Whether a change waits here for an account that's signed out of this
// browser (#1102): its session ended from elsewhere (#1022), and it goes
// once it signs in again. Not one the account refused as too big, which
// stays here whoever signs in.
export function waitsForSignIn(): boolean {
  try {
    const p = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as { id?: unknown; keys?: unknown; values?: unknown } | null;
    if (!p || !Array.isArray(p.keys) || !p.values || typeof p.values !== "object") return false;
    const refused = typeof p.id === "string" ? readRefused(p.id) : null;
    const values = p.values as Record<string, string | null>;
    return p.keys.some((k) => !(refused && refused.key === k && refused.hash === fingerprint(values[k] ?? null)));
  } catch {
    return false;
  }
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

// A browser refuses a keepalive request's body past 64 KiB: a bigger send
// as the page goes is made without it, and if it's cut short, the change
// is still pending and goes again from the next page (#654). Measured on the
// whole body, with what each value was changed from and when (#1097).
export const KEEPALIVE_MAX = 60_000;

export async function sendPrefs(
  method: "PUT" | "PATCH",
  values: Record<string, string | null>,
  opts: { keepalive?: boolean; base?: Record<string, string | null>; at?: Record<string, number>; fresh?: string[] } = {}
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
    const fresh = opts.fresh && opts.fresh.length > 0 ? opts.fresh : undefined;
    const payload = JSON.stringify({ values, ...(base ? { base } : {}), ...(at ? { at } : {}), ...(fresh ? { fresh } : {}) });
    const res = await fetch("/api/account/prefs", {
      method,
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: opts.keepalive === true && new TextEncoder().encode(payload).length <= KEEPALIVE_MAX,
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
// takes nothing of the account's in place, nor draws itself again
// (components/prefs/whenFree.ts): what's here is about to be put away, or
// written over. The function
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

// Whether this browser's copy is still `accountId`'s. Not once another
// account has signed in, in another tab, or this one is signed out: a page
// left open from before then neither records nor sends what's here.
export function copyIsFor(accountId: string): boolean {
  try {
    return window.localStorage.getItem(ACCOUNT_MARK_KEY) === accountId;
  } catch {
    return false;
  }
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

// Tells the server whether this browser keeps its own for the account, or has
// a change to them the account hasn't confirmed (#1362), and what the first
// paint shows of them (#1108): lib/own-prefs-cookie.ts. `mark`: what the
// server calls the account there (#1394).
export function tellOwnPrefs(accountId: string, mark: string): void {
  told = { id: accountId, mark };
  const own = mark !== "" && keepsOwnPrefs(accountId);
  const record = own || mark === "" ? null : readPendingRecord(accountId);
  const waits = record?.keys.includes(PREFS_KEY) ? record.at[PREFS_KEY] : undefined;
  const says = own || waits !== undefined;
  if (!says && !document.cookie.includes(`${OWN_PREFS_COOKIE}=`)) return;
  document.cookie = ownPrefsCookie(mark, says ? loadPrefs() : null, window.location.protocol === "https:", waits);
}
// Whom it last told of, to tell again as a change goes or gets there.
let told = { id: "", mark: "" };

// The same with nobody signed in (#1473), of what's chosen under Preferences
// here: none of it, and there's no cookie.
export function tellVisitorPrefs(): void {
  const chosen = firstShown(loadPrefs());
  const any = Object.keys(chosen).length > 0;
  if (!any && !document.cookie.includes(`${OWN_PREFS_COOKIE}=`)) return;
  document.cookie = ownPrefsCookie(VISITORS, any ? chosen : null, window.location.protocol === "https:");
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
export async function keepOwnPrefsHere(accountId: string, mark: string): Promise<"ok" | "failed"> {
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
  tellOwnPrefs(accountId, mark);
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
  tellOwnPrefs("", "");
  window.location.reload();
  // Loading again already: a second ask is the same load.
  stay();
  return "ok";
}
