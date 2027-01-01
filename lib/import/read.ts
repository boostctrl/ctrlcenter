// Reading the files of an import (#544): each is parsed (JSON, YAML, or a
// browser's bookmark HTML), recognised by its shape, and read by its
// source's reader; the items are then numbered, and the ones like
// something already there are marked so they start unpicked.
import * as YAML from "js-yaml";
import { readHomepage, readHomepageDocker } from "./homepage";
import { readDashy, readHeimdall, readHomer } from "./dashboards";
import { readBookmarksHtml } from "./bookmarks-html";
import { readUptimeKuma } from "./uptime-kuma";
import { FLAME_APPS, openFlame, readFlame } from "./flame";
import { MAX_GROUPS, MAX_GROUP_NAME } from "../schema/groups";
import { MAX_INTEGRATIONS } from "../schema/integrations";
import { addressKey, hostOf, integrationName, sameAddress, type ReadContext } from "./common";
import { CHECK_TYPES, intervalWords, type CheckType } from "../status";
import { checkedUrl } from "../urls";
import {
  MAX_IMPORT_APPS,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_CHANNELS,
  MAX_IMPORT_INTEGRATIONS,
  emptyItems,
  cardGroups,
  IMPORTED_ICON,
  TICK_TO_ADD,
  MAX_IMPORT_BINARY_BYTES,
  type ImportFile,
  type ImportFileRead,
  type ImportCheck,
  type ImportedApp,
  type ImportItems,
  type ImportPreview,
} from "./types";

// A reader: what the parsed file is and holds, or null when it isn't its
// source's. `raw` is the file's text, for the formats that aren't JSON or
// YAML. `notes`: what the admin should know about the file as a whole, said
// once rather than on every row.
type Reader = (doc: unknown, ctx: ReadContext, raw: string) => { as: string; items: ImportItems; notes?: string[] } | null;
// Each recognises its own by a shape the others don't share.
const READERS: Reader[] = [
  (doc, ctx) => readUptimeKuma(doc, ctx),
  (doc, ctx) => readDashy(doc, ctx),
  (doc, ctx) => readHomer(doc, ctx),
  (doc, ctx) => readHomepage(doc, ctx),
  (doc) => readHomepageDocker(doc),
  (doc, ctx) => readHeimdall(doc, ctx),
  (_doc, ctx, raw) => readBookmarksHtml(raw, ctx),
];

// A file with nothing in it but comments, as Homepage's own docker.yaml
// starts out: YAML reads it as nothing at all.
const EMPTY = Symbol("empty");

// A file that's JSON or YAML but breaks somewhere, and why.
class Unreadable {
  constructor(readonly why: string) {}
}

function parse(name: string, text: string): unknown {
  const t = text.trim();
  if (t === "") return EMPTY;
  if (t.startsWith("<")) return null;
  // As it stands, so a line is counted as the file counts it; JSON allows
  // no byte-order mark.
  const src = text.replace(/^\uFEFF/, "");
  let json: unknown;
  try {
    return JSON.parse(src);
  } catch (e) {
    // Not JSON: YAML, of which JSON is a part.
    json = e;
  }
  try {
    return YAML.load(quotePlaceholders(src)) ?? EMPTY;
  } catch (e) {
    return new Unreadable(unreadable(name, src, json, e));
  }
}

// Homepage fills in {{HOMEPAGE_VAR_…}} and {{HOMEPAGE_FILE_…}} before it
// reads its YAML, so a value left unquoted (`key: {{HOMEPAGE_VAR_KEY}}`)
// works there; YAML reads its `{` as a mapping, and the file was refused
// (Mealie's try-out, #1116). Quoted where it stands, on its own line, so a
// line is still counted as the file counts it.
export const quotePlaceholders = (text: string) =>
  text.replace(
    /(:[ \t]+|^[ \t]*-[ \t]+)(\{\{[ \t]*HOMEPAGE_(?:VAR|FILE)_[A-Za-z0-9_]+[ \t]*\}\}[^\s#"']*)(?=[ \t]*(?:#.*)?\r?$)/gm,
    (_, lead: string, value: string) => `${lead}"${value}"`
  );

// Where an app here is, with its port and path, which tell two at one host
// apart (Mealie's try-out, #1116: "here is at 127.0.0.1" of one at
// 127.0.0.1:9925, beside a Mealie at 127.0.0.1 too).
const placeOf = (u: string): string => {
  try {
    const x = new URL(u);
    return `${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
};

const lineAt = (text: string, at: number) => text.slice(0, at).split("\n").length;
// A parser's reason can quote the file, at any length.
const MOST_SAID = 300;
const sentence = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1, MOST_SAID).replace(/[.\s]+$/, "")}`;

// Whether a file is JSON or YAML that breaks, as far as its name or its
// look says: a file with another extension, or one that looks like neither
// (a PDF, an INI file), is neither, not broken JSON or YAML.
function kindOf(name: string, text: string): "json" | "yaml" | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1].toLowerCase();
  if (ext === "json") return "json";
  if (ext === "yaml" || ext === "yml") return "yaml";
  // Pasted text, or a .txt: by how it starts and its lines.
  if (ext !== undefined && ext !== "txt") return null;
  if (/^\s*(\{|\[\s*([[{"\]\d-]|true|false|null))/.test(text)) return "json";
  const lines = text.split("\n").filter((l) => l.trim() && !/^\s*#/.test(l));
  return lines.some((l) => /^\s*-(\s|$)|^\s*["']?[A-Za-z0-9_][^:#=]*["']?:(\s|$)/.test(l)) ? "yaml" : null;
}

// Where a file that's JSON or YAML, but not as it stands, breaks, and why
// (#900, #874): it was "not JSON, YAML or a bookmark file", which sent the
// admin looking for another file rather than the line to mend. One that ends
// too soon was most likely cut off.
function unreadable(name: string, text: string, json: unknown, yaml: unknown): string {
  const kind = kindOf(name, text);
  if (kind === "json") {
    const m = json instanceof Error ? json.message : "";
    const at = Number(/at position (\d+)/.exec(m)?.[1] ?? NaN);
    if (/end of JSON input/i.test(m) || at >= text.trimEnd().length) return "It's JSON, but it ends too soon: it may have been cut off.";
    const line = Number(/\(line (\d+) column \d+\)/.exec(m)?.[1] ?? NaN) || (Number.isFinite(at) ? lineAt(text, at) : null);
    const why = sentence(m.replace(/\s+(?:in|after) JSON at position[\s\S]*$/, "").replace(/,\s*"[\s\S]*is not valid JSON$/, ""));
    if (!why) return "It's JSON, but it can't be read.";
    return line ? `It's JSON, but line ${line} can't be read: ${why}.` : `It's JSON, but it can't be read: ${why}.`;
  }
  if (kind === "yaml") {
    const y = yaml as { reason?: unknown; mark?: { line?: unknown } };
    const line = typeof y?.mark?.line === "number" ? y.mark.line + 1 : null;
    const reason = typeof y?.reason === "string" ? sentence(y.reason) : "";
    if (line === null || !reason) return "It's YAML, but it can't be read.";
    return `It's YAML, but line ${line} can't be read: ${reason}.`;
  }
  return "It isn't JSON, YAML or a bookmark file.";
}

// The first few of some names, in a note.
const someOf = (names: string[]) => names.slice(0, 3).map((n) => `“${n}”`).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

// A file's notes for the groups whose names were cut to fit (#900).
function cutGroupsNote(cut: Set<string>): string[] {
  const names = [...cut];
  if (names.length === 0) return [];
  return [`A group's name is ${MAX_GROUP_NAME} characters at most, so ${names.length === 1 ? "one is" : `${names.length} are`} cut short: ${someOf(names)}.`];
}

// And for the icons that come without a color they had (#1418).
function plainIconsNote(plain: Set<string>): string[] {
  const names = [...plain];
  if (names.length === 0) return [];
  return [`An icon can't be given a color here, so ${names.length === 1 ? "one comes" : `${names.length} come`} without Homepage's: ${someOf(names)}.`];
}

const isEmpty = (items: ImportItems) =>
  items.apps.length + items.bookmarks.length + items.integrations.length + items.channels.length + items.skipped.length === 0;

// What's there already, to mark the items like it. `groups`: the groups'
// names, to tell which an import would add.
export type Existing = {
  groups?: string[];
  // With how each is checked, so a check already set isn't asked for again.
  apps: { id: string; name: string; url: string; checkType?: CheckType; checkUrl?: string; port?: number; dnsName?: string; monitor?: boolean; interval?: number; onBoards?: boolean }[];
  // The site's own interval, in minutes, for an app without one.
  statusInterval?: number;
  bookmarks: { url: string }[];
  // With its name: one of a type under the same name is the same service
  // reached by another address (Homepage's `plex:32400` for your
  // `192.168.1.5:32400`), not a second one.
  integrations: { type: string; url: string; name?: string }[];
  channels: { type: string; url: string; token: string; chatId: string; userKey: string; smtp?: { host: string; to: string } }[];
};

// What tells two channels of a type apart: where they send, and for email,
// the server and the recipients, which have no address or token (#657).
const channelKey = (c: { type: string; url?: string; token?: string; chatId?: string; userKey?: string; smtp?: { host: string; to: string } }) =>
  JSON.stringify([
    c.type,
    c.url ?? "",
    c.token ?? "",
    c.chatId ?? "",
    c.userKey ?? "",
    c.type === "email" ? (c.smtp?.host ?? "").trim().toLowerCase() : "",
    c.type === "email" ? (c.smtp?.to ?? "").replace(/\s+/g, "").toLowerCase() : "",
  ]);

export function readImport(files: ImportFile[], ctx: ReadContext, have: Existing): ImportPreview {
  const all = emptyItems();
  const homepageApps = new Set<ImportedApp>();
  const icons: Record<string, string> = {};
  // Flame's apps' group, for the offer of a card on the home page (#756).
  let cardFor: string | undefined;
  // What each file held, for how to bring in what's past a cap (#1073).
  const held: Held[] = [];
  const add = (name: string, as: string, items: ImportItems) => {
    all.apps.push(...items.apps);
    all.bookmarks.push(...items.bookmarks);
    all.integrations.push(...items.integrations);
    all.channels.push(...items.channels);
    all.skipped.push(...items.skipped);
    held.push({ name, as, apps: items.apps.length, bookmarks: items.bookmarks.length, integrations: items.integrations.length, channels: items.channels.length });
  };
  const read = files.map((f): ImportFileRead => {
    // A file that isn't text: a Flame database, or a zip of its folder (#756).
    if (f.data !== undefined) {
      const bytes = Buffer.from(f.data, "base64");
      if (bytes.length > MAX_IMPORT_BINARY_BYTES) return { name: f.name, as: null, error: `It's too big to import: ${MAX_IMPORT_BINARY_BYTES / 1024 / 1024} MB at most.` };
      const opened = openFlame(bytes);
      if (!opened) return { name: f.name, as: null, error: "It isn't a file CtrlCenter can import." };
      if ("error" in opened) return { name: f.name, as: null, error: opened.error };
      try {
        const cutGroups = new Set<string>();
        const r = readFlame(opened.data, { ...ctx, cutGroups });
        add(f.name, r.as, r.items);
        Object.assign(icons, r.icons);
        if (r.items.apps.length > 0) cardFor = FLAME_APPS;
        const notes = [...r.notes, ...cutGroupsNote(cutGroups)];
        return { name: f.name, as: r.as, ...(notes.length ? { notes } : {}) };
      } catch {
        return { name: f.name, as: null, error: "Something in it couldn't be read." };
      }
    }
    const doc = parse(f.name, f.text);
    if (doc instanceof Unreadable) return { name: f.name, as: null, error: doc.why };
    if (doc === EMPTY) return { name: f.name, as: null, error: "There's nothing in it to bring in: it's empty, or only comments." };
    // An HTML file is read from its text alone.
    for (const reader of READERS) {
      // A reader that trips on a file fails that file alone, not the
      // whole preview (#657).
      let r: ReturnType<Reader>;
      const cutGroups = new Set<string>();
      const plainIcons = new Set<string>();
      try {
        r = reader(doc, { ...ctx, cutGroups, plainIcons }, f.text);
      } catch {
        return { name: f.name, as: null, error: "Something in it couldn't be read." };
      }
      if (!r) continue;
      add(f.name, r.as, r.items);
      if (r.as === "Homepage services") r.items.apps.forEach((a) => homepageApps.add(a));
      // A file with nothing in it to bring in says so (#874): an empty
      // backup showed nothing but the held button.
      const notes = [...(r.notes ?? []), ...cutGroupsNote(cutGroups), ...plainIconsNote(plainIcons), ...(isEmpty(r.items) ? ["There's nothing in it to bring in."] : [])];
      return { name: f.name, as: r.as, ...(notes.length ? { notes } : {}) };
    }
    return { name: f.name, as: null, error: "It isn't a file CtrlCenter can import." };
  });
  const items = mark(fitGroups(capped(dedupe(all), held), have.groups ?? []), have);
  // Only the Homepage file's groups, in its order (#778).
  const homepage = all.apps.filter((a) => homepageApps.has(a));
  return {
    files: read,
    ...items,
    integrationRoom: Math.max(0, MAX_INTEGRATIONS - have.integrations.length),
    layoutGroups: cardGroups(homepage),
    icons: usedIcons(icons, items),
    ...(cardFor ? { cardFor } : {}),
  };
}

// Only the icons the items left in the preview use.
function usedIcons(icons: Record<string, string>, items: ImportItems): Record<string, string> {
  const used = new Set(
    [...items.apps, ...items.bookmarks].filter((i) => i.icon.startsWith(IMPORTED_ICON)).map((i) => i.icon.slice(IMPORTED_ICON.length))
  );
  return Object.fromEntries(Object.entries(icons).filter(([k]) => used.has(k)));
}


// What one file read held of each kind, before the files' items were put
// together.
type Kind = "apps" | "bookmarks" | "integrations" | "channels";
type Held = { name: string; as: string } & Record<Kind, number>;

// How to bring in what's past a cap, as the files it came from allow
// (#1073). Files that each fit on their own: one at a time. A file of text
// that holds more than one import takes: the rest copied into a file of
// their own. An Uptime Kuma backup can't be cut, and reading it again reads
// the same first ones, as what's here already still counts: the rest are
// added by hand, or the backup made to hold fewer. (A Flame database, or a
// browser's bookmarks, is read for no more than one import takes, and says
// so itself.)
function pastCap(from: Held[], kind: Kind, max: number): string {
  const n = max.toLocaleString("en-US");
  const big = from.find((h) => h[kind] > max);
  const one = from.length === 1;
  const kuma = big?.as === "Uptime Kuma backup";
  const intro = `One import brings in ${n} at most, ${one ? `the first in the ${kuma ? "backup" : "file"}` : "the first read"}`;
  if (!big) return `${intro}: to bring in the rest, import the files one at a time.`;
  const rest = kuma ? "add them by hand, or remove some from Uptime Kuma and import a new backup" : "copy them into a file of their own and import that next";
  if (one) return `${intro}: to bring in the rest, ${rest}.`;
  return `${intro}: to bring in the rest, import the files one at a time, and for those past the first ${n} in ${big.name}, ${rest}.`;
}

// No more of each than one import brings in (#657), the rest said, with
// how to bring them in (#934).
function capped(items: ImportItems, held: Held[]): ImportItems {
  const skipped = [...items.skipped];
  const cap = <T,>(list: T[], kind: Kind, max: number, noun: string): T[] => {
    const over = list.length - max;
    if (over > 0) {
      skipped.push({
        what: `${over} more ${noun}${over === 1 ? "" : "s"}`,
        why: pastCap(held.filter((h) => h[kind] > 0), kind, max),
      });
    }
    return list.slice(0, max);
  };
  return {
    apps: cap(items.apps, "apps", MAX_IMPORT_APPS, "app"),
    bookmarks: cap(items.bookmarks, "bookmarks", MAX_IMPORT_BOOKMARKS, "bookmark"),
    integrations: cap(items.integrations, "integrations", MAX_IMPORT_INTEGRATIONS, "integration"),
    channels: cap(items.channels, "channels", MAX_IMPORT_CHANNELS, "alert channel"),
    skipped,
  };
}

// The groups an import adds, kept within the MAX_GROUPS the config holds
// (#657): past it a group was dropped on the next read, and its apps and
// bookmarks pointed at nothing. The new groups that fit come in as they
// are; the rest's items share one, "Imported", or with no room even for
// that, join a group that's there already (an app goes without), each with
// a note saying so.
const FALLBACK_GROUP = "Imported";
function fitGroups(items: ImportItems, have: string[]): ImportItems {
  const key = (g: string) => g.trim().toLowerCase();
  const there = new Set(have.map(key));
  const wanted = [...new Set([...items.apps, ...items.bookmarks].map((i) => i.group).filter((g) => g.trim() && !there.has(key(g))).map(key))];
  const room = MAX_GROUPS - have.length;
  if (wanted.length <= room) return items;
  const fallbackFree = there.has(key(FALLBACK_GROUP));
  // Room for the fallback itself, unless it's there already.
  const fits = new Set(wanted.slice(0, Math.max(0, fallbackFree ? room : room - 1)));
  const fallback = fallbackFree || room > 0 ? FALLBACK_GROUP : (have[0] ?? FALLBACK_GROUP);
  const moved = <T extends { group: string; note?: string }>(item: T, optional: boolean): T => {
    if (!item.group.trim() || there.has(key(item.group)) || fits.has(key(item.group))) return item;
    const to = optional && !(fallbackFree || room > 0) ? "" : fallback;
    const why = `Its group, ${item.group}, would be past the ${MAX_GROUPS} groups CtrlCenter keeps, so it comes in ${to ? `under ${to}` : "without one"}.`;
    return { ...item, group: to, note: item.note ? `${item.note} ${why}` : why };
  };
  return { ...items, apps: items.apps.map((a) => moved(a, true)), bookmarks: items.bookmarks.map((b) => moved(b, false)) };
}

// Where an app is checked, for telling two apart: a TCP check's port is
// part of it (#777), so Kuma's "Proxmox port" on 192.168.1.10:8006 is the
// Proxmox at https://192.168.1.10:8006.
export function checkedAddress(a: { url: string; check?: ImportCheck }): string {
  if (a.check?.checkType !== "tcp" || !a.check.port) return a.url;
  try {
    const u = new URL(a.url);
    u.port = String(a.check.port);
    return u.href;
  } catch {
    return a.url;
  }
}

// One rule for the same app (#776), within a read and against what's here:
// the same name, or the same address.
const nameKey = (name: string) => name.trim().toLowerCase();
const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);
function sameApp(a: { name: string; url: string; check?: ImportCheck }, b: { name: string; url: string; check?: ImportCheck }): boolean {
  return sameName(a.name, b.name) || sameAddress(checkedAddress(a), checkedAddress(b));
}

// Whether a file's check is one of where an app is checked, rather than of
// where it opens (#1406): put on it, it goes on asking there.
const checksThere = (app: { checkUrl?: string }, a: ImportedApp): boolean =>
  Boolean(app.checkUrl) && (sameAddress(app.checkUrl!, a.url) || sameAddress(app.checkUrl!, checkedAddress(a)));

const checkLabel = (c: ImportCheck) => {
  const type = CHECK_TYPES.find((t) => t.key === c.checkType)?.label ?? c.checkType;
  // Where, when it has an address of its own (#1406), which may be all that
  // tells it from the check it would replace.
  return `${type} check${c.checkUrl ? ` of ${placeOf(c.checkUrl) || c.checkUrl}` : ""}${c.interval ? ` (every ${intervalWords(c.interval)})` : ""}`;
};
const withNote = <T extends { note?: string }>(item: T, note: string): T => ({ ...item, note: item.note ? `${item.note} ${note}` : note });

// How an address is reached: by a number or a bare name on the network, or by
// a name a proxy or a DNS server gives it.
const direct = (url: string): boolean => {
  const name = hostOf(url);
  return /^[\d.]+$/.test(name) || !/[.]/.test(name);
};

// A monitor as the check of the app it's named for, when one is reached
// through a proxy's name and the other straight at the machine (#1406's
// try-out: Kuma's Bookshelf at 192.168.1.20:8080 was a second Bookshelf, not
// the check of the one at books.example.com). Two on the network, or two
// names, may be two of a service: those stay apart.
function asCheckOf(mon: ImportedApp, app: { name: string; url: string }): ImportedApp | null {
  if (!sameName(mon.name, app.name) || !mon.url || !app.url || direct(mon.url) === direct(app.url)) return null;
  return { ...mon, url: app.url, check: { ...mon.check, checkUrl: mon.url } };
}
const isMonitor = (a: ImportedApp) => a.onBoards === false && a.check.monitor && !(a.check.checkType === "dns" && a.check.dnsName);

// A file's monitors, each named for one app of the files' and at none's
// address, as that app's check. One to an app, and none to an app that a
// monitor is at the address of.
function byName(apps: ImportedApp[]): ImportedApp[] {
  const boards = apps.filter((a) => a.onBoards !== false);
  const at = (b: ImportedApp, m: ImportedApp) => sameAddress(checkedAddress(b), checkedAddress(m)) || checksThere(b.check, m);
  const held = new Set(boards.filter((b) => apps.some((m) => isMonitor(m) && at(b, m))));
  return apps.map((m) => {
    if (!isMonitor(m) || boards.some((b) => at(b, m))) return m;
    const named = boards.filter((b) => sameName(b.name, m.name));
    const as = named.length === 1 && !held.has(named[0]) ? asCheckOf(m, named[0]) : null;
    if (as) held.add(named[0]);
    return as ?? m;
  });
}

// An app in both files (#776) comes once, with the check: a monitor's check
// (one on no board) goes onto the board's app at the same address, one
// monitor to an app. Two board apps are one only when both their name and
// their address match (a service listed in two groups): two Portainers on
// two hosts stay two. Two monitors are never one, as a monitor may check one
// address two ways. A monitor that shares only a name keeps its own address
// and comes in as a check of its own, said, unless it's the app's own server
// behind its proxy (byName).
function foldApps(apps: ImportedApp[]): ImportedApp[] {
  const out: ImportedApp[] = [];
  // The board apps that took a monitor's check already.
  const holds = new Set<number>();
  const at = (a: ImportedApp) => checkedAddress(a);
  // The boards' apps in `out`: where the first of each name is, and each by its
  // name and address. Each app was held against all the others, which took
  // half a second for a file of a few thousand, and far longer where they had
  // one name.
  const first = new Map<string, number>();
  const there = new Set<string>();
  const keyOf = (a: ImportedApp) => {
    const address = addressKey(at(a));
    return address === null ? null : `${nameKey(a.name)}\n${address}`;
  };
  const put = (board: ImportedApp, i: number) => {
    const was = out[i] && out[i].onBoards !== false ? keyOf(out[i]) : null;
    if (was !== null) there.delete(was);
    out[i] = board;
    const key = keyOf(board);
    if (key !== null) there.add(key);
    first.set(nameKey(board.name), Math.min(i, first.get(nameKey(board.name)) ?? i));
  };
  // A DNS check for a name of its own (#780) watches that name, not the
  // server at the address, so it doesn't go onto the server's tile.
  const folds = (a: ImportedApp) => !(a.check.checkType === "dns" && a.check.dnsName);
  // A check the board's app had is replaced, and said (#874): Kuma's took
  // the place of Homepage's ping without a word. The app's note was about
  // that check, so it goes with it.
  const takeCheck = (board: ImportedApp, mon: ImportedApp) => {
    const instead = board.check.monitor ? `, in place of the ${checkLabel(board.check)} the other file gave it` : "";
    const kept = instead ? { ...board, note: undefined } : board;
    const check = checksThere(board.check, mon) ? { ...mon.check, checkUrl: board.check.checkUrl } : mon.check;
    return withNote({ ...kept, check }, `Its ${checkLabel(mon.check)} comes from ${mon.name}${instead}.${mon.note ? ` ${mon.note}` : ""}`);
  };
  for (const app of byName(apps)) {
    if (app.onBoards !== false) {
      const key = keyOf(app);
      if (key !== null && there.has(key)) continue;
      // After a monitor at its address: the monitor's check comes onto it.
      const m = out.findIndex((k, i) => k.onBoards === false && k.check.monitor && folds(k) && !holds.has(i) && (sameAddress(at(k), at(app)) || checksThere(app.check, k)));
      put(m >= 0 ? takeCheck(app, out[m]) : app, m >= 0 ? m : out.length);
      if (m >= 0) holds.add(m);
      continue;
    }
    const b = app.check.monitor && folds(app) ? out.findIndex((k, i) => k.onBoards !== false && !holds.has(i) && (sameAddress(at(k), at(app)) || checksThere(k.check, app))) : -1;
    if (b >= 0) {
      put(takeCheck(out[b], app), b);
      holds.add(b);
      continue;
    }
    const like = out[first.get(nameKey(app.name)) ?? -1];
    const apart = app.url ? "is at another address" : "is an app to open, and this waits for a job to call";
    out.push(like ? withNote(app, `${like.name} in the other file ${apart}, so this comes in as a check of its own.`) : app);
  }
  // A check that stays apart from the app at its address says so, as one read
  // by itself does (markApps): the two were side by side without a word.
  return out.map((m) => {
    if (m.onBoards !== false || !m.check.monitor || !m.url) return m;
    const there = out.find((b) => b.onBoards !== false && !sameName(b.name, m.name) && (sameAddress(b.url, m.url) || sameAddress(at(b), at(m))));
    if (!there) return m;
    const why = folds(m) ? "" : `, and this looks up ${m.check.dnsName} there`;
    return withNote(m, `${there.name} is at its address${why}, so this comes in as a check of its own.`);
  });
}

// The same thing named in two files (a service in two groups) comes once.
function dedupe(items: ImportItems): ImportItems {
  const once = <T,>(list: T[], key: (t: T) => string) => {
    const seen = new Set<string>();
    return list.filter((t) => {
      const k = key(t);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  return {
    apps: foldApps(items.apps),
    bookmarks: once(items.bookmarks, (b) => `${b.group.toLowerCase()} ${b.url}`),
    integrations: once(items.integrations, (i) => `${i.type} ${i.url}`),
    channels: once(items.channels, channelKey),
    skipped: items.skipped,
  };
}

type HereApp = Existing["apps"][number];
// Whether an app here is checked as the file would check it: the same kind
// of check, of the same address where either has one of its own (#1406), at
// the same port (#777), and for a DNS check, the same name (#780).
const checkedSo = (x: HereApp, a: ImportedApp): boolean =>
  x.monitor !== false &&
  x.checkType === a.check.checkType &&
  ((!x.checkUrl && !a.check.checkUrl) || checksThere(x, a) || sameAddress(checkedUrl(x), a.check.checkUrl ?? a.url)) &&
  (a.check.checkType !== "dns" || (x.dnsName ?? "").trim().toLowerCase() === (a.check.dnsName ?? "").toLowerCase()) &&
  (a.check.checkType !== "tcp" || !x.port || sameAddress(checkedAddress({ url: checkedUrl(x), check: { monitor: true, checkType: "tcp", port: x.port } }), checkedAddress(a)));

// Each app of the file's against those here. Reading a second file after a
// first goes as reading both together does (foldApps), so a check is never
// left behind without a word (#1396):
// - one checked that way already is here;
// - an app here that isn't checked takes the file's check;
// - one checked another way keeps its own, unless the file's is ticked;
// - an app takes one check, so a second monitor at its address, or a DNS
//   check for a name, comes in as a check of its own.
function markApps(read: ImportedApp[], have: Existing): ImportedApp[] {
  // A monitor named for one app here, and at none's address, is its check.
  const apps = read.map((a) => {
    if (!isMonitor(a) || have.apps.some((x) => sameAddress(checkedAddress(x), checkedAddress(a)) || sameAddress(x.url, a.url) || checksThere(x, a))) return a;
    const named = have.apps.filter((x) => sameName(x.name, a.name));
    return (named.length === 1 && asCheckOf(a, named[0])) || a;
  });
  const found = apps.map((a) => {
    const like = have.apps.filter((x) => sameApp(x, a) || checksThere(x, a));
    // A push monitor has no address to tell it by (#775): its name does, on
    // an app that waits for a job too.
    const here = like.filter((x) => sameAddress(x.url, a.url) || sameAddress(x.url, checkedAddress(a)) || checksThere(x, a) || (a.url === "" && x.checkType === "push"));
    const pick = (list: HereApp[]) => list.find((x) => sameName(x.name, a.name)) ?? list[0];
    return { like, here, pick, same: pick(here.filter((x) => checkedSo(x, a))) };
  });
  // The apps here with a check from the file, or the one it would bring.
  const taken = new Set(found.flatMap((f, i) => (f.same && apps[i].check.monitor ? [f.same.id] : [])));
  // A monitor of another name at its address watches something else there.
  const suits = (x: HereApp, a: ImportedApp) =>
    sameName(x.name, a.name) || (!(a.check.checkType === "dns" && a.check.dnsName) && !(x.onBoards === false && x.monitor !== false));
  return apps.map((a, i) => {
    const ref = `app:${i}`;
    const { like, here, pick, same } = found[i];
    if (like.length === 0) return { ...a, ref };
    const add = (note: string) => (a.note ? `${note} ${a.note}` : note);
    // The same name at another address (#756): it may be another app, so it
    // isn't one that's here already (#1138). Ticked, it comes in whole, its
    // check too.
    if (here.length === 0) {
      const x = like[0];
      const place = x.url ? `is at ${placeOf(x.url) || "another address"}` : "waits for a job to call";
      const note = `${x.name} here ${place}: ${TICK_TO_ADD}`;
      // Why it wouldn't do well here still counts once it's ticked.
      return { ...a, note: a.held ? add(note) : note, ref, exists: true as const, elsewhere: true as const };
    }
    // Nothing comes in with it, so what the file would have done to it isn't
    // said.
    if (same || !a.check.monitor) {
      const x = same ?? pick(here);
      // A push check's interval is how long its job may go without calling,
      // so one that differs would have it down too soon or too late (#1359).
      const [theirs, ours] = [a.check.interval, x.interval ?? have.statusInterval ?? 5];
      const note =
        same && a.check.checkType === "push" && theirs && theirs !== ours
          ? `The file expects a call every ${intervalWords(theirs)}, and ${x.name} here expects one every ${intervalWords(ours)}: change that on its Monitoring section.`
          : // One of another name, which "already here" alone didn't say (#1474).
            sameName(x.name, a.name)
            ? undefined
            : `It's here as ${x.name}.`;
      return { ...a, note, ref, exists: true as const };
    }
    const free = here.filter((x) => !taken.has(x.id) && suits(x, a));
    const x = free.find((f) => sameName(f.name, a.name)) ?? free.find((f) => f.monitor === false) ?? free[0];
    const its = checkLabel(a.check);
    if (!x) {
      const there = pick(here);
      if (a.onBoards === false) return { ...read[i], note: add(`${there.name} here is at its address, and this comes in as a check of its own.`), ref };
      const note = `It's here as ${there.name}, which has a check already: tick it to put this ${its} in its place.`;
      return { ...a, note: add(note), ref, exists: true as const, onto: { id: there.id, name: there.name, instead: true }, ...(checksThere(there, a) ? { check: { ...a.check, checkUrl: there.checkUrl } } : {}) };
    }
    taken.add(x.id);
    const check = checksThere(x, a) ? { ...a.check, checkUrl: x.checkUrl } : a.check;
    const instead = x.monitor !== false;
    const note = instead
      ? `It's here as ${x.name}, checked another way (${checkLabel({ monitor: true, checkType: x.checkType ?? "http", checkUrl: x.checkUrl, interval: x.interval })}): tick it to put this ${its} in its place.`
      : `It's here as ${x.name}, which isn't checked: this puts its ${its} on it.`;
    return { ...a, check, note: add(note), ref, exists: true as const, onto: { id: x.id, name: x.name, ...(instead ? { instead } : {}) } };
  });
}

function mark(items: ImportItems, have: Existing): ImportItems {
  return {
    apps: markApps(items.apps, have),
    bookmarks: items.bookmarks.map((b, i) => ({
      ...b,
      ref: `bookmark:${i}`,
      ...(have.bookmarks.some((x) => sameAddress(x.url, b.url)) ? { exists: true } : {}),
    })),
    integrations: items.integrations.map((n, i) => ({
      ...n,
      ref: `integration:${i}`,
      ...(have.integrations.some(
        (x) => x.type === n.type && (sameAddress(x.url, n.url) || (x.name ?? "").trim().toLowerCase() === integrationName(n).toLowerCase())
      )
        ? { exists: true }
        : {}),
    })),
    channels: items.channels.map((c, i) => ({
      ...c,
      ref: `channel:${i}`,
      ...(have.channels.some((x) => channelKey(x) === channelKey(c)) ? { exists: true } : {}),
    })),
    skipped: items.skipped,
  };
}
