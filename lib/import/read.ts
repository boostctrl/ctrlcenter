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
import { MAX_GROUPS } from "../schema/groups";
import { MAX_INTEGRATIONS } from "../schema/integrations";
import { hostOf, sameAddress, type ReadContext } from "./common";
import { SERVICE_META } from "../services/ids";
import { CHECK_TYPES } from "../status";
import {
  MAX_IMPORT_APPS,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_CHANNELS,
  MAX_IMPORT_INTEGRATIONS,
  emptyItems,
  cardGroups,
  IMPORTED_ICON,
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

// A file with nothing in it but comments, as Homepage's own docker.yaml
// starts out: YAML reads it as nothing at all.
const EMPTY = Symbol("empty");

function parse(text: string): unknown {
  const t = text.trim();
  if (t === "") return EMPTY;
  if (t.startsWith("<")) return null;
  try {
    return JSON.parse(t);
  } catch {
    // Not JSON: YAML, of which JSON is a part.
  }
  try {
    return YAML.load(t) ?? EMPTY;
  } catch {
    return undefined;
  }
}

// What's there already, to mark the items like it. `groups`: the groups'
// names, to tell which an import would add.
export type Existing = {
  groups?: string[];
  // With how each is checked, so a check already set isn't asked for again.
  apps: { name: string; url: string; checkType?: string; dnsName?: string; monitor?: boolean }[];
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
  const add = (items: ImportItems) => {
    all.apps.push(...items.apps);
    all.bookmarks.push(...items.bookmarks);
    all.integrations.push(...items.integrations);
    all.channels.push(...items.channels);
    all.skipped.push(...items.skipped);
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
        const r = readFlame(opened.data, ctx);
        add(r.items);
        Object.assign(icons, r.icons);
        if (r.items.apps.length > 0) cardFor = FLAME_APPS;
        return { name: f.name, as: r.as, ...(r.notes.length ? { notes: r.notes } : {}) };
      } catch {
        return { name: f.name, as: null, error: "Something in it couldn't be read." };
      }
    }
    const doc = parse(f.text);
    if (doc === undefined) return { name: f.name, as: null, error: "It isn't JSON, YAML or a bookmark file." };
    if (doc === EMPTY) return { name: f.name, as: null, error: "There's nothing in it to bring in: it's empty, or only comments." };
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
      add(r.items);
      if (r.as === "Homepage services") r.items.apps.forEach((a) => homepageApps.add(a));
      return { name: f.name, as: r.as };
    }
    return { name: f.name, as: null, error: "It isn't a file CtrlCenter can import." };
  });
  const items = mark(fitGroups(capped(dedupe(all)), have.groups ?? []), have);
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
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
function sameApp(a: { name: string; url: string; check?: ImportCheck }, b: { name: string; url: string; check?: ImportCheck }): boolean {
  return sameName(a.name, b.name) || sameAddress(checkedAddress(a), checkedAddress(b));
}

const checkLabel = (c: ImportCheck) => {
  const type = CHECK_TYPES.find((t) => t.key === c.checkType)?.label ?? c.checkType;
  return `${type} check${c.interval ? ` (every ${c.interval} min)` : ""}`;
};
const withNote = <T extends { note?: string }>(item: T, note: string): T => ({ ...item, note: item.note ? `${item.note} ${note}` : note });

// An app in both files (#776) comes once, with the check: a monitor's check
// (one on no board) goes onto the board's app at the same address, one
// monitor to an app. Two board apps are one only when both their name and
// their address match (a service listed in two groups): two Portainers on
// two hosts stay two. Two monitors are never one, as a monitor may check one
// address two ways. A monitor that shares only a name keeps its own address
// and comes in as a check of its own, said.
function foldApps(apps: ImportedApp[]): ImportedApp[] {
  const out: ImportedApp[] = [];
  // The board apps that took a monitor's check already.
  const holds = new Set<number>();
  const at = (a: ImportedApp) => checkedAddress(a);
  // A DNS check for a name of its own (#780) watches that name, not the
  // server at the address, so it doesn't go onto the server's tile.
  const folds = (a: ImportedApp) => !(a.check.checkType === "dns" && a.check.dnsName);
  const takeCheck = (board: ImportedApp, mon: ImportedApp) =>
    withNote({ ...board, check: mon.check }, `Its ${checkLabel(mon.check)} comes from ${mon.name}.${mon.note ? ` ${mon.note}` : ""}`);
  for (const app of apps) {
    if (app.onBoards !== false) {
      if (out.some((k) => k.onBoards !== false && sameName(k.name, app.name) && sameAddress(at(k), at(app)))) continue;
      // After a monitor at its address: the monitor's check comes onto it.
      const m = out.findIndex((k, i) => k.onBoards === false && k.check.monitor && folds(k) && !holds.has(i) && sameAddress(at(k), at(app)));
      if (m >= 0) {
        out[m] = takeCheck(app, out[m]);
        holds.add(m);
      } else out.push(app);
      continue;
    }
    const b = app.check.monitor && folds(app) ? out.findIndex((k, i) => k.onBoards !== false && !holds.has(i) && sameAddress(at(k), at(app))) : -1;
    if (b >= 0) {
      out[b] = takeCheck(out[b], app);
      holds.add(b);
      continue;
    }
    const named = out.find((k) => k.onBoards !== false && sameName(k.name, app.name));
    out.push(named ? withNote(app, `${named.name} in the other file is at another address, so this comes in as a check of its own.`) : app);
  }
  return out;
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

// The name an integration comes in under: its own, or its service's.
const integrationName = (n: { type: string; name: string }): string =>
  n.name.trim() || (SERVICE_META[n.type as keyof typeof SERVICE_META]?.label ?? n.type);

function mark(items: ImportItems, have: Existing): ImportItems {
  return {
    apps: items.apps.map((a, i) => {
      const here = have.apps.find((x) => sameApp(x, a));
      if (!here) return { ...a, ref: `app:${i}` };
      // Nothing comes in with it, so what the other file would have done
      // to it isn't said; a check it would leave behind is (#776), unless
      // the app is already checked that way.
      const same =
        here.monitor !== false &&
        here.checkType === a.check.checkType &&
        // A DNS check is the same only for the same name (#780).
        (a.check.checkType !== "dns" || (here.dnsName ?? "").trim().toLowerCase() === (a.check.dnsName ?? "").toLowerCase());
      const lost = a.check.monitor && !same ? `It's here as ${here.name}, so its ${checkLabel(a.check)} isn't brought in: set it on that app's Monitoring section.` : undefined;
      // The same name at another address (#756): it may be another app.
      const elsewhere = !sameAddress(here.url, a.url) && !sameAddress(here.url, checkedAddress(a))
        ? `${here.name} here is at ${hostOf(here.url) || "another address"}: tick it to add this one as well.`
        : undefined;
      const note = [lost, elsewhere].filter(Boolean).join(" ") || undefined;
      return { ...a, note, ref: `app:${i}`, exists: true as const };
    }),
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
