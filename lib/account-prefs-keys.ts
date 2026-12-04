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
  MOTION_KEY,
  PACK_KEY,
  PREFS_KEY,
  SCENE_FX_KEY,
  SCENE_KEY,
  SCHEDULE_KEY,
  STATUS_KEY,
  THEMES_KEY,
  TUNE_KEY,
  WALLPAPER_KEY,
} from "./prefs";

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
  HEADING_KEY,
  STATUS_KEY,
  WALLPAPER_KEY,
  DENSITY_KEY,
  SCHEDULE_KEY,
  PACK_KEY,
  FONT_KEY,
] as const;
export type AccountPrefKey = (typeof ACCOUNT_PREF_KEYS)[number];
export type AccountPrefs = Partial<Record<AccountPrefKey, string>>;

export const isAccountPrefKey = (k: string): k is AccountPrefKey => (ACCOUNT_PREF_KEYS as readonly string[]).includes(k);

// Which account this browser's copy belongs to, and the visitor's own
// choices from before it signed in, put back when it signs out.
export const ACCOUNT_MARK_KEY = "ctrlcenter:account";
export const VISITOR_KEY = "ctrlcenter:visitor";
// The keys this browser changed that the account hasn't confirmed yet, and
// whose they are: { id, keys } (#654). The page-load script leaves them as
// this browser has them, and the page sends them again, so a change made
// just before a reload, or sent out of order, isn't undone.
export const PENDING_KEY = "ctrlcenter:prefs-pending";

// The most one account keeps, measured as the stored values' JSON: room for
// a hundred or so saved themes. Past it, a change stays in the browser it
// was made in, and the page says so.
export const MAX_ACCOUNT_PREFS_BYTES = 256 * 1024;

// What the inline script leaves for the client (window.__ccAccountPrefs):
// whose copy this is, what the server held, and what's left to do —
// "ok" (in step), "upload" (the account had nothing stored, so this
// browser's choices become its), or "ask" (both have choices, and they
// differ: the person picks, and until then the browser's stay on show).
export type AccountPrefsBoot = { id: string; values: AccountPrefs | null; state: "ok" | "upload" | "ask" };

// The script that runs before the theme script on every page load, with
// the account's stored values (or { id: null } for a visitor), so the first
// paint is already the account's. Its argument is spliced in by the layout
// (serializeForScript). Kept as a function whose source is the script, so
// it can be tested as code.
export function mirrorAccountPrefs(
  data: { id: string | null; values: AccountPrefs | null; unavailable?: boolean },
  keys: readonly string[],
  markKey: string,
  visitorKey: string,
  pendingKey: string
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
  const same = (a: Record<string, string> | null, b: Record<string, string> | null) =>
    keys.every((k) => (a && a[k] !== undefined ? a[k] : null) === (b && b[k] !== undefined ? b[k] : null));
  try {
    const mark = store.getItem(markKey);
    if (!data.id) {
      // Signed out: put the visitor's own choices back.
      if (mark !== null) {
        write(parse(store.getItem(visitorKey)));
        store.removeItem(visitorKey);
        store.removeItem(markKey);
        store.removeItem(pendingKey);
      }
      return;
    }
    const boot = (state: AccountPrefsBoot["state"]) => {
      (window as unknown as { __ccAccountPrefs: AccountPrefsBoot }).__ccAccountPrefs = {
        id: data.id as string,
        values: data.values,
        state,
      };
    };
    // What this account changed here that its copy may not have yet.
    const pending = parse(store.getItem(pendingKey)) as { id?: unknown; keys?: unknown } | null;
    const unsent = pending && pending.id === data.id && Array.isArray(pending.keys) ? (pending.keys as string[]) : [];
    if (pending && pending.id !== data.id) store.removeItem(pendingKey);
    if (mark === data.id) {
      const values = data.values;
      if (values) {
        for (const k of keys) {
          if (unsent.indexOf(k) >= 0) continue;
          if (typeof values[k as keyof AccountPrefs] === "string") store.setItem(k, values[k as keyof AccountPrefs] as string);
          else store.removeItem(k);
        }
      }
      boot(values ? "ok" : "upload");
      return;
    }
    // This account's first load in this browser (or after another
    // account's): the browser's own choices are what's here now, or the
    // visitor's kept from before the other account signed in.
    const own = mark === null ? read() : parse(store.getItem(visitorKey));
    if (mark === null) store.setItem(visitorKey, JSON.stringify(own || {}));
    // An empty copy (everything reset) is no choice to weigh against this
    // browser's; once this browser follows the account, it's applied above.
    const kept = data.values && Object.keys(data.values).length > 0 ? data.values : null;
    if (!kept || !own || same(own, kept)) {
      write(kept || own);
      store.setItem(markKey, data.id);
      boot(kept ? "ok" : "upload");
      return;
    }
    write(own);
    boot("ask");
  } catch {
    // Storage refused: the page shows the site's defaults, as for a visitor.
  }
}

export function accountPrefsScript(serializedData: string): string {
  return `(${mirrorAccountPrefs.toString()})(${serializedData},${JSON.stringify(ACCOUNT_PREF_KEYS)},${JSON.stringify(
    ACCOUNT_MARK_KEY
  )},${JSON.stringify(VISITOR_KEY)},${JSON.stringify(PENDING_KEY)})`;
}
