// What the readers share (#544): addresses, icons, the services' own
// placeholders for secrets, and the items' defaults.
import { guessIcon, labelIcon, type IconIndex } from "../discovery";
import { matchesStatus } from "../status";
import { MAX_GROUP_NAME } from "../schema/groups";
import { SERVICE_META } from "../services/ids";
import type { ImportCheck, ImportedIntegration } from "./types";

// What a reader is given beside the file: the icon set's names, to match
// icons by. `cutGroups`: where a reader puts the groups whose names it cut
// to fit, as they come in, for the preview to say (#900). `plainIcons`: and
// the things whose icon had a color that an icon doesn't take here (#1418).
export type ReadContext = { icons: IconIndex | null; cutGroups?: Set<string>; plainIcons?: Set<string>; confirmations?: number; alertsOff?: boolean };

// A cut that lands inside a character written as two (an emoji) steps
// back a half, or it shows as "\uFFFD" (#900).
export const wholeEnd = (s: string) => s.replace(/[\uD800-\uDBFF]$/, "");
export const wholeStart = (s: string) => s.replace(/^[\uDC00-\uDFFF]/, "");

export const text = (v: unknown, max = 200): string =>
  typeof v === "string" ? wholeEnd(v.trim().slice(0, max)) : typeof v === "number" ? String(v) : "";

const CLOSES: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
// What a cut leaves at its end that it shouldn't: a space, a comma, a dash,
// a bracket just opened.
const LOOSE_END = /[\s,;:/&+|([{\u2013\u2014-]+$/;

// The brackets a text opens and doesn't close, where each opens.
function unclosed(s: string): { at: number; close: string }[] {
  const open: { at: number; close: string }[] = [];
  for (let i = 0; i < s.length; i++) {
    if (CLOSES[s[i]]) open.push({ at: i, close: CLOSES[s[i]] });
    else if (open.length > 0 && s[i] === open.at(-1)!.close) open.pop();
  }
  return open;
}

// A name cut to `max` characters (#900, #874): at the end of a word, with
// "…" to say there was more, and no bracket left open. A bracket opened in
// the name's second half goes with what follows it; one opened earlier is
// closed after the "…". A name that fits comes as it is.
export function cutText(v: unknown, max: number): string {
  const s = text(v, Infinity);
  if (s.length <= max) return s;
  const shorten = (room: number) => {
    let cut = wholeEnd(s.slice(0, room));
    const space = cut.lastIndexOf(" ");
    if (!/\s/.test(s[room] ?? "") && space >= room / 2) cut = cut.slice(0, space);
    cut = cut.replace(LOOSE_END, "");
    const late = unclosed(cut).find((b) => b.at >= max / 2);
    return late ? cut.slice(0, late.at).replace(LOOSE_END, "") : cut;
  };
  // Shorter still when brackets have to be closed after the "…".
  for (let room = max - 1; room > 1; room--) {
    const cut = shorten(room);
    const closes = unclosed(cut).map((b) => b.close).reverse().join("");
    if (cut.length + 1 + closes.length <= max) return `${cut}…${closes}`;
  }
  return `${wholeEnd(s.slice(0, max - 1))}…`;
}

// A group's name, cut to the length a group's name may be (#900): one cut
// is noted for the preview.
export function groupName(v: unknown, ctx: ReadContext): string {
  const name = cutText(v, MAX_GROUP_NAME);
  if (name !== text(v, Infinity)) ctx.cutGroups?.add(name);
  return name;
}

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
// the icon sets, by what the file named and then by the item's own names.
// Without the sets at hand (offline), a name the file gave is kept as it is.
export function iconFor(raw: unknown, names: string[], icons: IconIndex | null): string {
  const named = labelIcon(typeof raw === "string" ? raw : "", icons);
  if (/^https?:\/\//i.test(named) || (named && (!icons || icons.get(named) === named))) return named;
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
export const hasPlaceholder = (v: unknown) => {
  const from = typeof v === "string" ? v.indexOf("{{") : -1;
  return from >= 0 && (v as string).includes("}}", from + 2);
};

// Accepted codes from a checker that followed redirects (Uptime Kuma,
// Homer's Ping card) to the page they land on, as CtrlCenter's check
// doesn't (#657): a redirect counts as up too, or a site that redirects
// would come in down.
export function withRedirects(codes: string): string {
  return !codes || matchesStatus(302, codes) ? codes : `${codes}, 300-399`;
}

export const UNCHECKED: ImportCheck = { monitor: false, checkType: "http" };
export const HTTP_CHECK: ImportCheck = { monitor: true, checkType: "http" };

// A check that asked an address of its own (#1406) keeps it, unless it's the
// app's. A container's name, or the machine's own, was the other tool's to
// reach, so the preview says CtrlCenter has to as well.
export function checkedAt(check: ImportCheck, at: string, url: string, who: string): { check: ImportCheck; note?: string } {
  if (at === url) return { check };
  const name = hostOf(at);
  const theirs = name === "127.0.0.1" || !/[.:]/.test(name);
  return {
    check: { ...check, checkUrl: at },
    ...(theirs ? { note: `CtrlCenter has to reach the address it's checked at, as ${who} did.` } : {}),
  };
}

// What an address is told from another by: its host, port and path. Null for
// one that can't be read, which is the same as no other.
export function addressKey(u: string): string | null {
  try {
    const x = new URL(u);
    return `${x.hostname.toLowerCase()}:${x.port || (x.protocol === "https:" ? "443" : "80")}${x.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function sameAddress(a: string, b: string): boolean {
  const key = addressKey(a);
  return key !== null && key === addressKey(b);
}

export const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
};

// What a Proxmox VE brought in says of its certificate: it comes in with
// Allow self-signed certificate off, as a choice to make (#651's try-out).
export const PROXMOX_TLS_NOTE =
  "It comes in with Allow self-signed certificate off: turn that on in its settings if Proxmox VE uses the certificate it made itself.";

// The name an integration comes in under: its own, or its service's.
export const integrationName = (n: { type: string; name: string }): string =>
  n.name.trim() || (SERVICE_META[n.type as keyof typeof SERVICE_META]?.label ?? n.type);

// A second widget (Homer's are cards) at an address the file has already
// given an integration for comes in as that one, which says so (#1138): it
// was gone without a word. `other`: a sign-in of its own, which is left
// behind with it. The same service listed twice, in two groups, needs no
// word.
export function noteTwin(kept: ImportedIntegration, service: string, what: "widget" | "card", other: "key" | "sign-in" | null): void {
  if (!other && service.toLowerCase() === integrationName(kept).toLowerCase()) return;
  const said = `${service}'s ${what} reads this address too, ${other ? `with another ${other}, which isn't brought in` : "so this covers it"}.`;
  kept.note = kept.note ? `${kept.note} ${said}` : said;
}
