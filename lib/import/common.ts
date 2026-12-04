// What the readers share (#544): addresses, icons, the services' own
// placeholders for secrets, and the items' defaults.
import { guessIcon, labelIcon, type IconIndex } from "../discovery";
import { matchesStatus } from "../status";
import type { ImportCheck } from "./types";

// What a reader is given beside the file: the icon set's names, to match
// icons by.
export type ReadContext = { icons: IconIndex | null };

export const text = (v: unknown, max = 200): string =>
  typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";

export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// An http(s) address as an app or bookmark stores one, or null.
export function webAddress(v: unknown): string | null {
  const s = text(v, 2000);
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    const out = u.toString();
    return u.pathname === "/" && !u.search && !u.hash ? out.replace(/\/$/, "") : out;
  } catch {
    return null;
  }
}

// An icon as CtrlCenter stores one: an address as it is, else a name from
// the icon set, by what the file named and then by the item's own names.
// Without the set at hand (offline), a name the file gave is kept as it is.
export function iconFor(raw: unknown, names: string[], icons: IconIndex | null): string {
  let v = typeof raw === "string" ? raw.trim() : "";
  // Homepage's selfh.st icons ("sh-plex") are named as the set names them.
  v = v.replace(/^sh-/i, "");
  const named = labelIcon(v);
  if (/^https?:\/\//i.test(named)) return named;
  if (named && !icons) return named;
  return guessIcon([named, ...names].filter(Boolean), icons);
}

// Homepage's placeholders for a secret kept outside its files.
// {{HOMEPAGE_VAR_NAME}} becomes CtrlCenter's own environment reference,
// ${HOMEPAGE_VAR_NAME}: set the same variable for CtrlCenter and it's read
// the same way. `env` names it, for the note. {{HOMEPAGE_FILE_NAME}} names a
// variable holding a file's path, whose contents Homepage reads; CtrlCenter
// would read the path itself, so it comes in blank, and `file` names it for
// a note to paste the secret in (#657).
export function secretValue(v: unknown): { value: string; env?: string; file?: string } {
  const s = text(v, 2000);
  const m = /^\{\{\s*(HOMEPAGE_(VAR|FILE)_[A-Za-z0-9_]+)\s*\}\}$/.exec(s);
  if (m?.[2] === "FILE") return { value: "", file: m[1] };
  if (m) return { value: `\${${m[1]}}`, env: m[1] };
  return { value: s };
}

// An address with a placeholder in it can't be stored as one.
export const hasPlaceholder = (v: unknown) => typeof v === "string" && /\{\{.*\}\}/.test(v);

// Accepted codes from a checker that followed redirects (Uptime Kuma,
// Homer's Ping card) to the page they land on, as CtrlCenter's check
// doesn't (#657): a redirect counts as up too, or a site that redirects
// would come in down.
export function withRedirects(codes: string): string {
  return !codes || matchesStatus(302, codes) ? codes : `${codes}, 300-399`;
}

export const UNCHECKED: ImportCheck = { monitor: false, checkType: "http" };
export const HTTP_CHECK: ImportCheck = { monitor: true, checkType: "http" };

// The same address, compared by host, port and path.
export function sameAddress(a: string, b: string): boolean {
  const key = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.hostname.toLowerCase()}:${x.port || (x.protocol === "https:" ? "443" : "80")}${x.pathname.replace(/\/+$/, "")}`;
    } catch {
      return null;
    }
  };
  const ka = key(a);
  return ka !== null && ka === key(b);
}

export const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
};
