// Flame's data (#756) for tests: databases made with Flame's own schema (its
// models on master, as Sequelize creates them), and zips of its data folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";

export const flameTmp = fs.mkdtempSync(path.join(os.tmpdir(), "flame-test-"));

export const SCHEMA = `
CREATE TABLE apps (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(255) NOT NULL, url VARCHAR(255) NOT NULL,
  icon VARCHAR(255) NOT NULL DEFAULT 'cancel', isPinned TINYINT(1) DEFAULT 0, orderId INTEGER DEFAULT NULL,
  isPublic INTEGER DEFAULT 1, description VARCHAR(255) NOT NULL DEFAULT '', createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL);
CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(255) NOT NULL, isPinned TINYINT(1) DEFAULT 0,
  orderId INTEGER DEFAULT NULL, isPublic INTEGER DEFAULT 1, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL);
CREATE TABLE bookmarks (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(255) NOT NULL, url VARCHAR(255) NOT NULL,
  categoryId INTEGER NOT NULL, icon VARCHAR(255) DEFAULT '', isPublic INTEGER DEFAULT 1, orderId INTEGER DEFAULT NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL);`;

let n = 0;
export function database(fill: (db: DatabaseSync) => void, schema = SCHEMA): Buffer {
  const file = path.join(flameTmp, `db-${n++}.sqlite`);
  const db = new DatabaseSync(file);
  db.exec(schema);
  fill(db);
  db.close();
  return fs.readFileSync(file);
}
const now = "2026-04-01 10:00:00";
export const app = (db: DatabaseSync, a: { name: string; url: string; icon?: string; pinned?: number; order?: number | null; pub?: number; desc?: string }) =>
  db
    .prepare("INSERT INTO apps (name, url, icon, isPinned, orderId, isPublic, description, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(a.name, a.url, a.icon ?? "cancel", a.pinned ?? 0, a.order ?? null, a.pub ?? 1, a.desc ?? "", now, now);
export const category = (db: DatabaseSync, id: number, name: string, order: number | null, pub = 1) =>
  db.prepare("INSERT INTO categories (id, name, isPinned, orderId, isPublic, createdAt, updatedAt) VALUES (?, ?, 1, ?, ?, ?, ?)").run(id, name, order, pub, now, now);
export const bookmark = (db: DatabaseSync, name: string, url: string, categoryId: number, icon = "", pub = 1) =>
  db
    .prepare("INSERT INTO bookmarks (name, url, categoryId, icon, isPublic, orderId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)")
    .run(name, url, categoryId, icon, pub, now, now);

// A zip of the given files, stored or deflated.
export function zip(files: Record<string, Buffer>, deflate = true): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = deflate ? deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

export const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5ad9e3a0000000049454e44ae426082", "hex");
export const SVG = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');

// Four apps, two categories and four bookmarks, some private, one pinned
// icon uploaded for an app and one for a bookmark.
export const sample = () =>
  database((db) => {
    app(db, { name: "Plex", url: "http://plex.lan:32400", icon: "plex", pinned: 1, order: 2, desc: "Films" });
    app(db, { name: "Sonarr", url: "sonarr.lan:8989", icon: "1638000000000--sonarr.png", pinned: 1, order: 1, pub: 0 });
    app(db, { name: "Router", url: "192.168.1.1", order: null });
    app(db, { name: "Steam", url: "steam://open/games", order: 3 });
    category(db, 1, "Reading", 2);
    category(db, 2, "Dev", 1, 0);
    bookmark(db, "Hacker News", "https://news.ycombinator.com", 1);
    bookmark(db, "GitHub", "https://github.com", 2, "1638000000001--gh.svg");
    bookmark(db, "Docs", "docs.lan", 2, "", 0);
    bookmark(db, "Lost", "https://lost.lan", 99);
  });

