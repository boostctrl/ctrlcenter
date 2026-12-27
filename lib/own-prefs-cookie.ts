// A browser that keeps its own look and settings for an account (#1020) was
// first drawn with the account's units and time zone, then switched to its
// own (#1108): the server can't read a browser's storage. So the browser
// says so in a cookie: whose account it's for, and the few settings the
// first paint shows. A cookie goes to everything at the same address,
// whatever its port, so the account is there by a mark only the server can
// make (#1394, lib/own-prefs-mark.ts), which it hands to the account's own
// pages, and the weather's place isn't there at all, nor anything of the
// look, which the page-load script paints. Signing out takes the cookie away
// (clearSessionCookie). Plain module: the browser writes it, and the server
// reads it.
import { sanitizePrefs, type VisitorPrefs } from "./prefs";

export const OWN_PREFS_COOKIE = "ctrlcenter_own_prefs";
const YEAR = 365 * 24 * 60 * 60;

const shown = ({ timezone, timeFormat, units }: VisitorPrefs): VisitorPrefs => ({
  ...(timezone ? { timezone } : {}),
  ...(timeFormat ? { timeFormat } : {}),
  ...(units ? { units } : {}),
});

// What `document.cookie` is set to: `prefs` for the account of that mark, or,
// null, gone.
export function ownPrefsCookie(mark: string, prefs: VisitorPrefs | null, secure: boolean): string {
  const value = prefs ? encodeURIComponent(JSON.stringify({ for: mark, prefs: shown(prefs) })) : "";
  return `${OWN_PREFS_COOKIE}=${value}; Path=/; Max-Age=${prefs ? YEAR : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

// The browser's own for the account of that mark, from the cookie as the
// request brought it; null when it follows the account, or the cookie is
// another account's, or from before the mark.
export function readOwnPrefsCookie(raw: string | undefined, mark: string): VisitorPrefs | null {
  try {
    const o = JSON.parse(raw ?? "null") as { for?: unknown; prefs?: unknown } | null;
    return o && o.for === mark ? shown(sanitizePrefs(o.prefs)) : null;
  } catch {
    return null;
  }
}
