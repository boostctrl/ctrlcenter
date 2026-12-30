// Flame (#756): it has no export, and keeps everything in a SQLite file,
// `data/db.sqlite`, with the icons uploaded to it in `data/uploads/`. Either
// the database alone or a zip of the whole `data/` folder is read: its apps
// become apps, its categories groups with their bookmarks in them, and with
// the zip its uploaded icons come along. Flame's settings live in a file of
// their own and have no counterpart here.
//
// The database is untrusted: it's opened read-only from a temporary copy,
// with its schema untrusted, only Flame's three plain tables are read, with fixed queries and no more rows
// than one import brings in, and every name and address is checked as the
// other readers check theirs. Server-only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cutText, groupName, iconFor, text, webAddress, type ReadContext } from "./common";
import { isZip, readZip, ZipError } from "./zip";
import { IMPORTED_ICON, MAX_ICON_BYTES, MAX_IMPORT_ICONS, MAX_IMPORT_ICON_TOTAL, dataAddress, iconKey, sniffImage } from "./icons";
import { MAX_IMPORT_APPS, MAX_IMPORT_BOOKMARKS, emptyItems, type ImportItems } from "./types";

type Row = Record<string, unknown>;

// What a Flame database holds, as read: each table's rows in Flame's order,
// how many it has in all, and with a zip, the uploads.
export type FlameData = {
  apps: Row[];
  categories: Row[];
  bookmarks: Row[];
  totals: { apps: number; bookmarks: number };
  // Uploaded icons by file name, from a zip; null when only the database came.
  uploads: Map<string, Buffer> | null;
  // Uploads left out for their size.
  tooBig: string[];
  // Whether the zip had Flame's settings file, config.json.
  settings: boolean;
};

const SQLITE = Buffer.from("SQLite format 3\0", "latin1");
export const isSqlite = (b: Uint8Array): boolean => b.length >= 16 && Buffer.from(b.subarray(0, 16)).equals(SQLITE);

type Table = "apps" | "categories" | "bookmarks";
// What Flame gives an item with no icon chosen: Material's crossed circle.
const NO_ICON = "cancel";
const IMAGE = /\.(png|jpe?g|svg|ico|webp|gif)$/i;

// The zip's caps: a Flame data folder is a database and a few icons.
const ZIP_CAPS = { entries: 5000, totalBytes: 48 * 1024 * 1024 };
const MAX_DB_BYTES = 32 * 1024 * 1024;

// Flame's data in the bytes: null when they aren't a SQLite file or a zip,
// an error when they are but aren't Flame's or can't be read.
export function openFlame(bytes: Uint8Array): { data: FlameData } | { error: string } | null {
  if (isSqlite(bytes)) return readDatabase(bytes, null, [], false);
  if (!isZip(bytes)) return null;
  let names: string[];
  try {
    ({ names } = readZip(bytes, () => false, ZIP_CAPS));
  } catch (e) {
    return { error: e instanceof ZipError ? e.message : "It isn't a zip that can be read." };
  }
  // The shallowest db.sqlite: data/db.sqlite, or db.sqlite at the top.
  const db = names.filter((n) => n.split("/").pop() === "db.sqlite").sort((a, b) => a.split("/").length - b.split("/").length)[0];
  if (db === undefined) return { error: "There's no Flame database in it: zip Flame's data folder, with db.sqlite in it." };
  const dir = db.slice(0, db.length - "db.sqlite".length);
  const upload = (n: string) => n.startsWith(`${dir}uploads/`) && !n.slice(dir.length + 8).includes("/") && IMAGE.test(n);
  try {
    const { files, tooBig } = readZip(bytes, (n) => (n === db ? MAX_DB_BYTES : upload(n) ? MAX_ICON_BYTES : false), ZIP_CAPS);
    if (tooBig.includes(db)) return { error: "Its db.sqlite is too big to import." };
    const dbBytes = files.get(db);
    if (!dbBytes) return { error: "Its db.sqlite couldn't be read." };
    const uploads = new Map<string, Buffer>();
    for (const [n, b] of files) if (n !== db) uploads.set(n.slice(dir.length + 8), b);
    return readDatabase(dbBytes, uploads, tooBig.map((n) => n.slice(dir.length + 8)), names.includes(`${dir}config.json`));
  } catch (e) {
    return { error: e instanceof ZipError ? e.message : "It isn't a zip that can be read." };
  }
}

function readDatabase(bytes: Uint8Array, uploads: Map<string, Buffer> | null, tooBig: string[], settings: boolean): { data: FlameData } | { error: string } {
  if (!isSqlite(bytes)) return { error: "Its db.sqlite isn't a SQLite database." };
  let dir: string | null = null;
  let db: DatabaseSync | null = null;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrlcenter-flame-"));
    const file = path.join(dir, "db.sqlite");
    fs.writeFileSync(file, bytes, { mode: 0o600 });
    db = new DatabaseSync(file, { readOnly: true });
    // A schema from someone else is given no trust: its functions don't run
    // on reading, and it can't rewrite itself.
    db.exec("PRAGMA trusted_schema = OFF");
    db.enableDefensive(true);
    // Flame's three, as plain tables: not a view, nor a virtual table,
    // whose module would run on reading.
    const tables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('apps', 'categories', 'bookmarks')")
      .all() as { name: string; sql: string | null }[];
    if (tables.length !== 3 || tables.some((t) => /^\s*create\s+virtual/i.test(t.sql ?? ""))) {
      return { error: "It's a SQLite database, but not Flame's: it has no apps, categories or bookmarks." };
    }
    // Nor a generated column, whose expression runs on every row read: one
    // can ask for a gigabyte, or for minutes of work. Flame has none.
    const generated = tables.some((t) => (db!.prepare(`PRAGMA table_xinfo(${t.name})`).all() as { hidden: number }[]).some((c) => c.hidden === 2 || c.hidden === 3));
    if (generated) return { error: "It's a SQLite database, but not Flame's: its tables have columns Flame never makes." };
    const columns = (t: string) => new Set((db!.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
    const ordered = (t: string) => (columns(t).has("orderId") ? `${t}.orderId IS NULL, ${t}.orderId, ${t}.rowid` : `${t}.rowid`);
    const rows = (t: Table, max: number): { rows: Row[]; total: number } => {
      // Flame's own order: by orderId, those without one after, then as
      // added. Bookmarks by their category's order first, so what's past
      // the cap is the last categories'.
      const category =
        t === "bookmarks" && columns("categories").has("orderId") && columns("bookmarks").has("categoryId")
          ? "(SELECT c.orderId IS NULL FROM categories c WHERE c.id = bookmarks.categoryId), (SELECT c.orderId FROM categories c WHERE c.id = bookmarks.categoryId), bookmarks.categoryId, "
          : "";
      const order = category + ordered(t);
      const total = Number((db!.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number | bigint }).n);
      return { rows: db!.prepare(`SELECT * FROM ${t} ORDER BY ${order} LIMIT ?`).all(max) as Row[], total };
    };
    const apps = rows("apps", MAX_IMPORT_APPS);
    const categories = rows("categories", MAX_IMPORT_BOOKMARKS);
    const bookmarks = rows("bookmarks", MAX_IMPORT_BOOKMARKS);
    return {
      data: {
        apps: apps.rows,
        categories: categories.rows,
        bookmarks: bookmarks.rows,
        totals: { apps: apps.total, bookmarks: bookmarks.total },
        uploads,
        tooBig,
        settings,
      },
    };
  } catch {
    return { error: "It's a SQLite database that couldn't be read. Copy it again with Flame stopped, and choose the copy." };
  } finally {
    try {
      db?.close();
    } catch {
      // Closed already.
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Flame takes an address without its scheme ("plex.lan:32400") and opens it
// over http.
function flameAddress(v: unknown): string | null {
  const s = text(v, 2000);
  if (!s) return null;
  return /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]+:\d/.test(s) ? webAddress(s) : webAddress(`http://${s}`);
}

// Flame's public flag: 1 unless it says 0.
const isPublic = (v: unknown) => !(v === 0 || v === "0" || v === false || v === 0n);
const isPinned = (v: unknown) => v === 1 || v === "1" || v === true || v === 1n;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

// Flame showed its apps as one grid: here they're one group.
export const FLAME_APPS = "Apps";

// Each item Flame showed to everyone says so, as it comes in for members.
export const EVERYONE = "Flame showed it to everyone.";

export type FlameRead = { as: string; items: ImportItems; notes: string[]; icons: Record<string, string> };

export function readFlame(data: FlameData, ctx: ReadContext): FlameRead {
  const out = emptyItems();
  const icons: Record<string, string> = {};
  let iconBytes = 0;
  const counts = { publicApps: 0, publicBookmarks: 0, pinned: 0, unmatched: 0, notUploaded: 0, overCap: 0 };

  // An item's icon: an uploaded one from the zip, an address, a match by its
  // name, or else the one it had in Flame, whose own are Material Design's
  // ("cloud-outline", #1418).
  const icon = (raw: unknown, name: string): string => {
    const v = text(raw, 500);
    if (/^https?:\/\//i.test(v)) return v;
    if (IMAGE.test(v)) {
      const file = data.uploads?.get(v);
      if (file && file.length <= MAX_ICON_BYTES) {
        const type = sniffImage(file);
        if (type) {
          const key = iconKey(file);
          if (icons[key]) return `${IMPORTED_ICON}${key}`;
          if (Object.keys(icons).length < MAX_IMPORT_ICONS && iconBytes + file.length <= MAX_IMPORT_ICON_TOTAL) {
            icons[key] = dataAddress(type, file);
            iconBytes += file.length;
            return `${IMPORTED_ICON}${key}`;
          }
          counts.overCap++;
        }
      } else if (!data.uploads) counts.notUploaded++;
    }
    const guessed = iconFor("", [name], ctx.icons) || (ctx.icons && !IMAGE.test(v) && v !== NO_ICON ? iconFor(`mdi-${v}`, [], ctx.icons) : "");
    if (!guessed) counts.unmatched++;
    return guessed;
  };

  for (const app of data.apps) {
    const name = cutText(app.name, 80);
    if (!name) continue;
    const url = flameAddress(app.url);
    if (!url) {
      out.skipped.push({ what: name, why: "Its address isn't a web address." });
      continue;
    }
    const shown = isPublic(app.isPublic);
    if (shown) counts.publicApps++;
    if (isPinned(app.isPinned)) counts.pinned++;
    out.apps.push({
      ref: "",
      name,
      subtitle: text(app.description, 120),
      url,
      icon: icon(app.icon, name),
      group: FLAME_APPS,
      check: { monitor: false, checkType: "http" },
      ...(shown ? { note: EVERYONE, everyone: true } : {}),
    });
  }

  // Each category a group, in Flame's order; a bookmark in none goes under
  // "Bookmarks".
  const categories = new Map<string, { name: string; public: boolean }>();
  for (const c of data.categories) {
    const name = text(c.name, Infinity) ? groupName(c.name, ctx) : "";
    if (name) categories.set(String(c.id), { name, public: isPublic(c.isPublic) });
  }
  const order = [...categories.keys()];
  const sorted = [...data.bookmarks].sort(
    (a, b) => (order.indexOf(String(a.categoryId)) + 1 || Infinity) - (order.indexOf(String(b.categoryId)) + 1 || Infinity)
  );
  for (const b of sorted) {
    const name = cutText(b.name, 80);
    if (!name) continue;
    const url = flameAddress(b.url);
    if (!url) {
      out.skipped.push({ what: name, why: "Its address isn't a web address." });
      continue;
    }
    const category = categories.get(String(b.categoryId));
    const shown = isPublic(b.isPublic) && (category?.public ?? true);
    if (shown) counts.publicBookmarks++;
    out.bookmarks.push({ ref: "", name, url, icon: icon(b.icon, name), group: category?.name ?? "Bookmarks", ...(shown ? { note: EVERYONE, everyone: true } : {}) });
  }

  // Past the caps: the rows weren't read, but they're counted. Only the
  // first are read, so reading the database again brings the same ones
  // (#1073): what's left is added by hand, or Flame made to hold fewer.
  const moreApps = data.totals.apps - data.apps.length;
  const moreBookmarks = data.totals.bookmarks - data.bookmarks.length;
  const past = (max: number, noun: string) =>
    `One import brings in ${max.toLocaleString("en-US")} at most: Flame's first ${max.toLocaleString("en-US")} ${noun}, in its order, each time it's read. Add these by hand, or remove some from Flame first.`;
  if (moreApps > 0) out.skipped.push({ what: `${plural(moreApps, "more app")}`, why: past(MAX_IMPORT_APPS, "apps") });
  if (moreBookmarks > 0) out.skipped.push({ what: `${plural(moreBookmarks, "more bookmark")}`, why: past(MAX_IMPORT_BOOKMARKS, "bookmarks") });
  if (data.settings) {
    out.skipped.push({
      what: "Flame's settings",
      why: "Its title, weather, search and theme have no counterpart to bring in: set CtrlCenter's own in the admin.",
    });
  }
  for (const f of data.tooBig) out.skipped.push({ what: `The icon ${f}`, why: `It's over the ${MAX_ICON_BYTES / 1024} KB an icon may be.` });

  const notes: string[] = [];
  const shown = list([counts.publicApps ? plural(counts.publicApps, "app") : "", counts.publicBookmarks ? plural(counts.publicBookmarks, "bookmark") : ""].filter(Boolean));
  if (shown) {
    notes.push(
      `Flame showed ${shown} to everyone. Here they come in for members, as everything imported does, unless you tick Show them to everyone below.`
    );
  }
  if (out.apps.length > 0 && counts.pinned < out.apps.length) {
    notes.push(`Flame's home page showed only its pinned apps (${counts.pinned} of ${out.apps.length}). Here they all come in, in the ${FLAME_APPS} group.`);
  }
  if (counts.notUploaded > 0) {
    notes.push(
      `${plural(counts.notUploaded, "icon was", "icons were")} uploaded to Flame and ${counts.notUploaded === 1 ? "isn't" : "aren't"} in the database: bring in a zip of Flame's whole data folder to have ${counts.notUploaded === 1 ? "it" : "them"} too.`
    );
  }
  if (counts.overCap > 0) notes.push(`${plural(counts.overCap, "uploaded icon")} didn't fit in one import, and ${counts.overCap === 1 ? "is" : "are"} matched by name instead.`);
  if (out.apps.length === 0 && out.bookmarks.length === 0) notes.push("There's nothing in it to bring in: this Flame has no apps or bookmarks.");
  if (counts.unmatched > 0) notes.push(`${plural(counts.unmatched, "icon")} have no icon here and show${counts.unmatched === 1 ? "s" : ""} a letter: pick one on the item's page.`);
  return { as: data.uploads ? "Flame, with its uploads" : "Flame", items: out, notes, icons };
}
