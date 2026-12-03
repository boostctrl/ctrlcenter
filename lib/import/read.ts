// Reading the files of an import (#544): each is parsed (JSON, YAML, or a
// browser's bookmark HTML), recognised by its shape, and read by its
// source's reader; the items are then numbered, and the ones like
// something already there are marked so they start unpicked.
import * as YAML from "js-yaml";
import { readHomepage } from "./homepage";
import { readDashy, readHeimdall, readHomer } from "./dashboards";
import { readBookmarksHtml } from "./bookmarks-html";
import { readUptimeKuma } from "./uptime-kuma";
import { sameAddress, type ReadContext } from "./common";
import { emptyItems, type ImportFile, type ImportItems, type ImportPreview } from "./types";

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

// What's there already, to mark the items like it.
export type Existing = {
  apps: { name: string; url: string }[];
  bookmarks: { url: string }[];
  integrations: { type: string; url: string }[];
  channels: { type: string; url: string; token: string; chatId: string; userKey: string }[];
};

export function readImport(files: ImportFile[], ctx: ReadContext, have: Existing): ImportPreview {
  const all = emptyItems();
  const read = files.map((f) => {
    const doc = parse(f.text);
    if (doc === undefined) return { name: f.name, as: null, error: "It isn't JSON, YAML or a bookmark file." };
    // An HTML file is read from its text alone.
    for (const reader of READERS) {
      const r = reader(doc, ctx, f.text);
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
  return { files: read, ...mark(dedupe(all), have) };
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
    channels: once(items.channels, (c) => `${c.type} ${c.url ?? ""} ${c.token ?? ""} ${c.chatId ?? ""}`),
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
      ...(have.channels.some(
        (x) =>
          x.type === c.type &&
          (x.url || "") === (c.url ?? "") &&
          (x.token || "") === (c.token ?? "") &&
          (x.chatId || "") === (c.chatId ?? "") &&
          (x.userKey || "") === (c.userKey ?? "")
      )
        ? { exists: true }
        : {}),
    })),
    skipped: items.skipped,
  };
}
