// Reading the files of an import (#544): each is parsed (JSON, YAML, or a
// browser's bookmark HTML), recognised by its shape, and read by its
// source's reader; the items are then numbered, and the ones like
// something already there are marked so they start unpicked.
import * as YAML from "js-yaml";
import { readHomepage, readHomepageDocker } from "./homepage";
import { readDashy, readHeimdall, readHomer } from "./dashboards";
import { readBookmarksHtml } from "./bookmarks-html";
import { readUptimeKuma } from "./uptime-kuma";
import { MAX_GROUPS } from "../schema/groups";
import { MAX_INTEGRATIONS } from "../schema/integrations";
import { sameAddress, type ReadContext } from "./common";
import {
  MAX_IMPORT_APPS,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_CHANNELS,
  MAX_IMPORT_INTEGRATIONS,
  emptyItems,
  type ImportFile,
  type ImportItems,
  type ImportPreview,
} from "./types";

// A reader: what the parsed file is and holds, or null when it isn't its
// source's. `raw` is the file's text, for the formats that aren't JSON or
// YAML.
type Reader = (doc: unknown, ctx: ReadContext, raw: string) => { as: string; items: ImportItems } | null;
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

function parse(text: string): unknown {
  const t = text.trim();
  if (t.startsWith("<")) return null;
  try {
    return JSON.parse(t);
  } catch {
    // Not JSON: YAML, of which JSON is a part.
  }
  try {
    return YAML.load(t);
  } catch {
    return undefined;
  }
}

// What's there already, to mark the items like it. `groups`: the groups'
// names, to tell which an import would add.
export type Existing = {
  groups?: string[];
  apps: { name: string; url: string }[];
  bookmarks: { url: string }[];
  integrations: { type: string; url: string }[];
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
  const read = files.map((f) => {
    const doc = parse(f.text);
    if (doc === undefined) return { name: f.name, as: null, error: "It isn't JSON, YAML or a bookmark file." };
    // An HTML file is read from its text alone.
    for (const reader of READERS) {
      // A reader that trips on a file fails that file alone, not the
      // whole preview (#657).
      let r: ReturnType<Reader>;
      try {
        r = reader(doc, ctx, f.text);
      } catch {
        return { name: f.name, as: null, error: "Something in it couldn't be read." };
      }
      if (!r) continue;
      all.apps.push(...r.items.apps);
      all.bookmarks.push(...r.items.bookmarks);
      all.integrations.push(...r.items.integrations);
      all.channels.push(...r.items.channels);
      all.skipped.push(...r.items.skipped);
      return { name: f.name, as: r.as };
    }
    return { name: f.name, as: null, error: "It isn't a file CtrlCenter can import." };
  });
  const items = mark(fitGroups(capped(dedupe(all)), have.groups ?? []), have);
  return { files: read, ...items, integrationRoom: Math.max(0, MAX_INTEGRATIONS - have.integrations.length) };
}

// No more of each than one import brings in (#657), the rest said.
function capped(items: ImportItems): ImportItems {
  const skipped = [...items.skipped];
  const cap = <T,>(list: T[], max: number, noun: string): T[] => {
    const over = list.length - max;
    if (over > 0) skipped.push({ what: `${over} more ${noun}${over === 1 ? "" : "s"}`, why: `One import brings in ${max} at most.` });
    return list.slice(0, max);
  };
  return {
    apps: cap(items.apps, MAX_IMPORT_APPS, "app"),
    bookmarks: cap(items.bookmarks, MAX_IMPORT_BOOKMARKS, "bookmark"),
    integrations: cap(items.integrations, MAX_IMPORT_INTEGRATIONS, "integration"),
    channels: cap(items.channels, MAX_IMPORT_CHANNELS, "alert channel"),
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
    apps: once(items.apps, (a) => `${a.name.toLowerCase()} ${a.url}`),
    bookmarks: once(items.bookmarks, (b) => `${b.group.toLowerCase()} ${b.url}`),
    integrations: once(items.integrations, (i) => `${i.type} ${i.url}`),
    channels: once(items.channels, channelKey),
    skipped: items.skipped,
  };
}

function mark(items: ImportItems, have: Existing): ImportItems {
  const lower = (s: string) => s.trim().toLowerCase();
  return {
    apps: items.apps.map((a, i) => ({
      ...a,
      ref: `app:${i}`,
      ...(have.apps.some((x) => lower(x.name) === lower(a.name) || sameAddress(x.url, a.url)) ? { exists: true } : {}),
    })),
    bookmarks: items.bookmarks.map((b, i) => ({
      ...b,
      ref: `bookmark:${i}`,
      ...(have.bookmarks.some((x) => sameAddress(x.url, b.url)) ? { exists: true } : {}),
    })),
    integrations: items.integrations.map((n, i) => ({
      ...n,
      ref: `integration:${i}`,
      ...(have.integrations.some((x) => x.type === n.type && sameAddress(x.url, n.url)) ? { exists: true } : {}),
    })),
    channels: items.channels.map((c, i) => ({
      ...c,
      ref: `channel:${i}`,
      ...(have.channels.some((x) => channelKey(x) === channelKey(c)) ? { exists: true } : {}),
    })),
    skipped: items.skipped,
  };
}
