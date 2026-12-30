// A signed-in person's preferences, kept with their account (#637). The
// browser's localStorage stays the working copy every loader and the
// no-flash theme script read; for an account, the server holds the lasting
// copy, the page brings it, and the browser sends each change back.
//
// Plain module (no "use client", no node imports): the layout builds the
// inline script from it, and the client sync reads the same lists.
import {
  ACCENT_KEY,
  ACTIVE_THEME_KEY,
  DASHBOARD_KEY,
  DENSITY_KEY,
  DESIGN_KEY,
  FAVORITES_KEY,
  FONT_KEY,
  HEADING_KEY,
  ICONS_KEY,
  MOTION_KEY,
  PACK_KEY,
  PREFS_KEY,
  SCENE_FX_KEY,
  SCENE_KEY,
  SCHEDULE_KEY,
  STATUS_KEY,
  TEXT_SIZE_KEY,
  THEMES_KEY,
  TUNE_KEY,
  TYPOGRAPHY_KEY,
  WALLPAPER_KEY,
} from "./prefs";
import { droppedChoices, droppedPrefs, mergeDashboardPref } from "./account-prefs-merge";

// The light/dark/system choice; its constant lives with the look's hook
// (components/prefs/useLook.ts), which a test holds this to.
export const MODE_KEY = "ctrlcenter:theme";

// Everything personal: the locale (time zone, units, weather place,
// greeting name), favorites and the rest of your dashboard (#643), and the
// whole look with its saved themes. Not the sign-in form's remembered name
// or a dismissed announcement, which belong to the browser.
export const ACCOUNT_PREF_KEYS = [
  PREFS_KEY,
  FAVORITES_KEY,
  DASHBOARD_KEY,
  MODE_KEY,
  ACTIVE_THEME_KEY,
  THEMES_KEY,
  ACCENT_KEY,
  DESIGN_KEY,
  SCENE_KEY,
  TUNE_KEY,
  SCENE_FX_KEY,
  MOTION_KEY,
  TEXT_SIZE_KEY,
  HEADING_KEY,
  STATUS_KEY,
  WALLPAPER_KEY,
  DENSITY_KEY,
  SCHEDULE_KEY,
  PACK_KEY,
  FONT_KEY,
  TYPOGRAPHY_KEY,
  ICONS_KEY,
] as const;
export type AccountPrefKey = (typeof ACCOUNT_PREF_KEYS)[number];
export type AccountPrefs = Partial<Record<AccountPrefKey, string>>;
// When each key's value last changed, by the server's clock in ms (#1055).
export type PrefTimes = Partial<Record<AccountPrefKey, number>>;

export const isAccountPrefKey = (k: string): k is AccountPrefKey => (ACCOUNT_PREF_KEYS as readonly string[]).includes(k);

// Which account this browser's copy belongs to, and the visitor's own
// choices from before it signed in, put back when it signs out.
export const ACCOUNT_MARK_KEY = "ctrlcenter:account";
export const VISITOR_KEY = "ctrlcenter:visitor";
// The keys this browser changed that the account hasn't confirmed yet, and
// whose they are: { id, keys } (#654). The page-load script leaves them as
// this browser has them, and the page sends them again, so a change made
// just before a reload, or sent out of order, isn't undone. With each, what
// the account held for it when it was changed here (`base`, #1024) and the
// account's time for it then (`at`, #1055), so one changed since elsewhere
// is known to be newer.
export const PENDING_KEY = "ctrlcenter:prefs-pending";
// The account, by id, for which this browser keeps its own look and
// settings instead of following the account's (#1020): the same ones it
// shows signed out, changed here only and never sent. Chosen under My
// account, Preferences, per browser.
export const OWN_PREFS_KEY = "ctrlcenter:prefs-own";
// Your dashboard (#643): favorites, what's hidden, the start board and My
// board. It follows the account even in a browser that keeps its own look
// and settings: the server draws `/` and My board from the account's copy.
export const DASHBOARD_KEYS: readonly AccountPrefKey[] = [FAVORITES_KEY, DASHBOARD_KEY];

// The most one account keeps, measured as the stored values' JSON: room for
// hundreds of saved themes. Past it, a change stays in the browser it
// was made in, and the page says so.
export const MAX_ACCOUNT_PREFS_BYTES = 256 * 1024;

// What the inline script leaves for the client (window.__ccAccountPrefs):
// whose copy this is, what the server held, and what's left to do —
// "ok" (in step), "upload" (the account had nothing stored, so this
// browser's choices become its), or "own" (this browser keeps its own look
// and settings for this account, so only the dashboard is synced, #1020).
// `replaced`: a change made here that waited was left for one another
// device saved to the account meanwhile (#1024), so the page can say so,
// and `replacedKeys` which; `replacedChoices`, which of the dashboard's
// single choices a merge left out (#1056), the start board with the one
// kept. `changed`: when each of the account's keys last changed (#1055),
// where the page was told.
// `prefs`: which of the preferences, one value together, weren't kept
// (#1110), by their name in it.
export type ReplacedChoices = { start?: string | null; mine?: boolean; prefs?: string[] };
// A change made here that wasn't kept, still to be read (#1110): it was
// said only on the page it was found on, and one found on the home page was
// never said. { id, keys, choices }, until My account has shown it.
export const NOT_KEPT_KEY = "ctrlcenter:prefs-not-kept";
export type AccountPrefsBoot = {
  id: string;
  values: AccountPrefs | null;
  changed?: PrefTimes;
  state: "ok" | "upload" | "own";
  replaced?: boolean;
  replacedKeys?: string[];
  replacedChoices?: ReplacedChoices;
};

// The script that runs before the theme script on every page load, with
// the account's stored values (or { id: null } for a visitor), so the first
// paint is already the account's. Its argument is spliced in by the layout
// (serializeForScript). Kept as a function whose source is the script, so
// it can be tested as code; so are `merge` (mergeDashboardPref, #1056) and
// `dropped` (droppedChoices), whose sources are spliced in as arguments.
export function mirrorAccountPrefs(
  data: { id: string | null; values: AccountPrefs | null; changed?: PrefTimes; unavailable?: boolean },
  keys: readonly string[],
  markKey: string,
  visitorKey: string,
  pendingKey: string,
  ownKey: string,
  dashboardKeys: readonly string[],
  prefsKey: string,
  favoritesKey: string,
  dashboardKey: string,
  merge: typeof mergeDashboardPref,
  dropped: typeof droppedChoices,
  lostPrefs: typeof droppedPrefs
): void {
  // The account's copy couldn't be read (#654): this page neither brings it
  // nor syncs, and the browser keeps what it has.
  if (data.unavailable) return;
  let store: Storage;
  try {
    store = window.localStorage;
    if (!store) return;
  } catch {
    return;
  }
  const parse = (s: string | null): Record<string, string> | null => {
    try {
      const o = s ? JSON.parse(s) : null;
      return o && typeof o === "object" ? o : null;
    } catch {
      return null;
    }
  };
  const read = (): Record<string, string> | null => {
    const o: Record<string, string> = {};
    let n = 0;
    for (const k of keys) {
      const v = store.getItem(k);
      if (v !== null) {
        o[k] = v;
        n++;
      }
    }
    return n ? o : null;
  };
  const write = (o: Record<string, string> | null) => {
    for (const k of keys) {
      if (o && typeof o[k] === "string") store.setItem(k, o[k]);
      else store.removeItem(k);
    }
  };
  try {
    const mark = store.getItem(markKey);
    // Set the dashboard's keys from `o`, leaving the rest as they are.
    const writeDashboard = (o: Record<string, string> | null, skip: string[]) => {
      for (const k of dashboardKeys) {
        if (skip.indexOf(k) >= 0) continue;
        if (o && typeof o[k] === "string") store.setItem(k, o[k]);
        else store.removeItem(k);
      }
    };
    if (!data.id) {
      // Signed out: put the visitor's own choices back. A browser that kept
      // its own look and settings for the account keeps them, changes and
      // all; only its own dashboard comes back (#1020).
      if (mark !== null) {
        // A change the account never got, its session ended from
        // elsewhere (#1022), is kept for when it signs in here again.
        const was = parse(store.getItem(pendingKey)) as { id?: unknown; keys?: unknown; base?: unknown; at?: unknown } | null;
        if (was && was.id === mark && Array.isArray(was.keys) && was.keys.length) {
          const values: Record<string, string | null> = {};
          for (const k of was.keys as string[]) values[k] = store.getItem(k);
          store.setItem(pendingKey, JSON.stringify({ id: mark, keys: was.keys, base: was.base || {}, at: was.at || {}, values }));
        } else store.removeItem(pendingKey);
        const visitor = parse(store.getItem(visitorKey));
        if (store.getItem(ownKey) === mark) writeDashboard(visitor, []);
        else write(visitor);
        store.removeItem(visitorKey);
        store.removeItem(markKey);
      }
      return;
    }
    // An account taking this browser's choices leaves out its greeting
    // name (#1029): signed in, the greeting is the account's display name,
    // and a name typed on a shared browser is someone else's.
    const withoutGreetingName = () => {
      const prefs = parse(store.getItem(prefsKey)) as Record<string, unknown> | null;
      if (!prefs || !("greetingName" in prefs)) return;
      delete prefs.greetingName;
      if (Object.keys(prefs).length) store.setItem(prefsKey, JSON.stringify(prefs));
      else store.removeItem(prefsKey);
    };
    const replaced: string[] = [];
    // Which of the dashboard's single choices were left out, and the start
    // board kept: from what the dashboard is here and what's kept.
    let choices: ReplacedChoices | undefined;
    const choose = (names: string[], kept: string | null): boolean => {
      if (!names.length) return false;
      choices = choices || {};
      for (const n of names) {
        if (n === "mine") choices.mine = true;
        else {
          try {
            const o = kept ? JSON.parse(kept) : null;
            choices.start = o && typeof o.start === "string" && o.start ? o.start : null;
          } catch {
            choices.start = null;
          }
        }
      }
      return true;
    };
    // Drawn by the server without the pins and what's hidden that this
    // browser has still to send (#1362), which its script then puts right:
    // the page holds back what that changes until it has (app/globals.css,
    // PrefsProvider). The Favorites card, or the whole board where the card
    // itself or others come or go.
    const holdBack = () => {
      const names = (s: string | null | undefined): string[] => {
        const o = parse(s || null) as unknown;
        return Array.isArray(o) ? o : [];
      };
      const drawn = (k: string) => (data.values && data.values[k as keyof AccountPrefs]) || null;
      const was = names(drawn(favoritesKey));
      const now = names(store.getItem(favoritesKey));
      const other = (store.getItem(dashboardKey) || null) !== drawn(dashboardKey);
      const what = other || !was.length !== !now.length ? "board" : was.join() !== now.join() ? "pins" : "";
      if (what) document.documentElement.setAttribute("data-catching-up", what);
    };
    const boot = (state: AccountPrefsBoot["state"]) => {
      holdBack();
      (window as unknown as { __ccAccountPrefs: AccountPrefsBoot }).__ccAccountPrefs = {
        id: data.id as string,
        values: data.values,
        changed: data.changed,
        state,
        replaced: replaced.length > 0,
        replacedKeys: replaced,
        replacedChoices: choices,
      };
    };
    // What this account changed here that its copy may not have yet.
    const pending = parse(store.getItem(pendingKey)) as {
      id?: unknown;
      keys?: unknown;
      base?: unknown;
      at?: unknown;
      values?: unknown;
      replaced?: unknown;
      choices?: unknown;
    } | null;
    let unsent = pending && pending.id === data.id && Array.isArray(pending.keys) ? (pending.keys as string[]) : [];
    if (pending && pending.id !== data.id) store.removeItem(pendingKey);
    // A change whose key the account has changed since, from elsewhere, is
    // older than what the account holds: the account's wins, and it isn't
    // sent (#1024). Known by the key's time, later than the account's when
    // it was made here (#1055), so a change set back counts; without both
    // times, by what the account held then: something else now.
    // One the account already holds as this browser has it got there,
    // though its answer didn't (sent as the page went): it's settled, and
    // nothing was replaced.
    // But one to favorites or the rest of the dashboard that the times say
    // is older is merged with the account's (#1056): pins and unpins from
    // both are kept, and the merge is what's shown here and sent, as a
    // change from what the account holds now. Where both chose a start
    // board or My board, the account's stays, and that's a change made here
    // replaced too; so is one an open page was told of as it merged it.
    const base = pending && pending.base && typeof pending.base === "object" ? (pending.base as Record<string, unknown>) : {};
    const at = pending && pending.at && typeof pending.at === "object" ? (pending.at as Record<string, unknown>) : {};
    const times = data.changed && typeof data.changed === "object" ? (data.changed as Record<string, unknown>) : {};
    const waiting = pending && pending.values && typeof pending.values === "object" ? (pending.values as Record<string, unknown>) : null;
    const lost = pending && Array.isArray(pending.replaced) ? (pending.replaced as unknown[]) : [];
    const lostNames = pending && Array.isArray(pending.choices) ? (pending.choices as unknown[]).filter((c): c is string => c === "start" || c === "mine") : [];
    const merged: Record<string, string | null> = {};
    if (unsent.length && data.values) {
      const held = (k: string) => {
        const v = data.values ? data.values[k as keyof AccountPrefs] : undefined;
        return typeof v === "string" ? v : null;
      };
      const text = (v: unknown) => (typeof v === "string" ? v : null);
      const here = (k: string) => text(waiting && k in waiting ? waiting[k] : store.getItem(k));
      const settled = (k: string) => held(k) === here(k);
      const timed = (k: string) => typeof times[k] === "number" && typeof at[k] === "number";
      const newer = (k: string) => (timed(k) ? (times[k] as number) > (at[k] as number) : k in base && base[k] !== held(k));
      // What's left to send, from what and when.
      const left: Record<string, { base?: unknown; at?: unknown }> = {};
      for (const k of unsent) {
        if (lost.indexOf(k) >= 0) {
          replaced.push(k);
          // Which choices, as the page that sent it worked out from what it
          // was changed from: the base here is what was sent since.
          if (k === dashboardKey) choose(lostNames, held(k));
        }
        if (settled(k)) continue;
        if (!newer(k)) left[k] = { base: base[k], at: at[k] };
        else if (timed(k) && k in base && (k === favoritesKey || k === dashboardKey)) {
          const m = merge(k === favoritesKey, text(base[k]), here(k), held(k));
          if (k === dashboardKey && choose(dropped(text(base[k]), here(k), m), m) && replaced.indexOf(k) < 0) replaced.push(k);
          // All of it the account has already: settled.
          if (m === held(k)) continue;
          merged[k] = m;
          left[k] = { base: held(k), at: times[k] };
        } else if (replaced.indexOf(k) < 0) {
          // Which of the preferences, for the page to name (#1110): none,
          // where all that was changed here is what the account has too.
          // Nor is one put back here to what it was a change left out.
          const names = k === prefsKey ? lostPrefs(text(base[k]), here(k), held(k)) : null;
          if (names && names.length) {
            choices = choices || {};
            choices.prefs = names;
          }
          if (names ? names.length : !(k in base && base[k] === here(k))) replaced.push(k);
        }
      }
      const fresh = unsent.filter((k) => k in left);
      if (fresh.length < unsent.length || Object.keys(merged).length) {
        const keptBase: Record<string, unknown> = {};
        const keptAt: Record<string, unknown> = {};
        for (const k of fresh) {
          if (left[k].base !== undefined) keptBase[k] = left[k].base;
          if (left[k].at !== undefined) keptAt[k] = left[k].at;
        }
        if (fresh.length)
          store.setItem(pendingKey, JSON.stringify({ id: data.id, keys: fresh, base: keptBase, at: keptAt, values: pending && pending.values }));
        else store.removeItem(pendingKey);
        unsent = fresh;
      }
    }
    const putMerged = () => {
      for (const k in merged) {
        const v = merged[k];
        if (typeof v === "string") store.setItem(k, v);
        else store.removeItem(k);
      }
    };
    // Changes kept from before this account was signed out here (#1022):
    // put back once its copy is in, and sent.
    const held = pending && pending.id === data.id && pending.values && typeof pending.values === "object" ? (pending.values as Record<string, unknown>) : null;
    const putBack = () => {
      if (!held) return;
      for (const k of unsent) {
        const v = held[k];
        if (typeof v === "string") store.setItem(k, v);
        else if (v === null) store.removeItem(k);
      }
      const now = parse(store.getItem(pendingKey)) as Record<string, unknown> | null;
      if (now) {
        delete now.values;
        store.setItem(pendingKey, JSON.stringify(now));
      }
    };
    // This browser keeps its own look and settings for this account
    // (#1020): they stay as they are, and only the dashboard comes from the
    // account. Signing in, the browser's own dashboard is kept aside for
    // signing out, and after another account's, its look comes back.
    if (store.getItem(ownKey) === data.id) {
      if (mark !== data.id) {
        const visitor = mark === null ? read() : parse(store.getItem(visitorKey));
        if (mark === null) store.setItem(visitorKey, JSON.stringify(visitor || {}));
        else write(visitor);
        store.setItem(markKey, data.id);
      }
      if (data.values) writeDashboard(data.values as Record<string, string>, unsent);
      putBack();
      putMerged();
      boot("own");
      return;
    }
    if (mark === data.id) {
      const values = data.values;
      if (values) {
        for (const k of keys) {
          if (unsent.indexOf(k) >= 0) continue;
          if (typeof values[k as keyof AccountPrefs] === "string") store.setItem(k, values[k as keyof AccountPrefs] as string);
          else store.removeItem(k);
        }
      }
      putMerged();
      // Signed in, never a greeting name: one an account took from a
      // browser before (#1029) leaves its copy with the next change.
      withoutGreetingName();
      boot(values ? "ok" : "upload");
      return;
    }
    // This account's first load in this browser (or after another
    // account's): the browser's own choices are what's here now, or the
    // visitor's kept from before the other account signed in.
    let own = mark === null ? read() : parse(store.getItem(visitorKey));
    // After an account this browser kept its own look for (#1020), that
    // look is what's here now, changes and all; only its dashboard is the
    // one kept aside.
    if (mark !== null && store.getItem(ownKey) === mark) {
      const here = read() || {};
      for (const k of dashboardKeys) {
        if (own && typeof own[k] === "string") here[k] = own[k];
        else delete here[k];
      }
      own = here;
    }
    if (mark === null || store.getItem(ownKey) === mark) store.setItem(visitorKey, JSON.stringify(own || {}));
    // The account's copy comes first, without asking (#1020); one with
    // nothing kept (or everything reset) takes this browser's. The
    // browser's own are kept aside above, for when this account signs out.
    const kept = data.values && Object.keys(data.values).length > 0 ? data.values : null;
    write(kept || own);
    putBack();
    putMerged();
    store.setItem(markKey, data.id);
    withoutGreetingName();
    boot(kept ? "ok" : "upload");
  } catch {
    // Storage refused: the page shows the site's defaults, as for a visitor.
  }
}

export function accountPrefsScript(serializedData: string): string {
  return `(${mirrorAccountPrefs.toString()})(${serializedData},${JSON.stringify(ACCOUNT_PREF_KEYS)},${JSON.stringify(
    ACCOUNT_MARK_KEY
  )},${JSON.stringify(VISITOR_KEY)},${JSON.stringify(PENDING_KEY)},${JSON.stringify(OWN_PREFS_KEY)},${JSON.stringify(DASHBOARD_KEYS)},${JSON.stringify(
    PREFS_KEY
  )},${JSON.stringify(FAVORITES_KEY)},${JSON.stringify(DASHBOARD_KEY)},${mergeDashboardPref.toString()},${droppedChoices.toString()},${droppedPrefs.toString()})`;
}
