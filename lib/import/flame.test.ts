import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import { PNG, SCHEMA, SVG, app, database, flameTmp, sample, zip } from "../testing/flame";
import { EVERYONE, openFlame, readFlame } from "./flame";
import { readImport, type Existing } from "./read";
import { fromDataAddress, sniffImage } from "./icons";
import { MAX_IMPORT_APPS } from "./types";

// Flame (#756), from fixture databases and zips of its data folder.
afterAll(() => fs.rmSync(flameTmp, { recursive: true, force: true }));

const nothing: Existing = { apps: [], bookmarks: [], integrations: [], channels: [] };
const preview = (name: string, bytes: Buffer, have = nothing) => readImport([{ name, text: "", data: bytes.toString("base64") }], { icons: null }, have);

describe("Flame's database (#756)", () => {
  it("brings apps in Flame's order, with addresses made whole, and bookmarks in their categories' groups", () => {
    const p = preview("db.sqlite", sample());
    expect(p.files).toEqual([expect.objectContaining({ name: "db.sqlite", as: "Flame" })]);
    expect(p.apps.map((a) => [a.name, a.url, a.subtitle, a.group])).toEqual([
      ["Sonarr", "http://sonarr.lan:8989", "", "Apps"],
      ["Plex", "http://plex.lan:32400", "Films", "Apps"],
      ["Router", "http://192.168.1.1", "", "Apps"],
    ]);
    expect(p.apps.every((a) => a.check.monitor === false)).toBe(true);
    // Flame's category order: Dev before Reading, and a bookmark in none last.
    expect(p.bookmarks.map((b) => [b.name, b.group])).toEqual([
      ["GitHub", "Dev"],
      ["Docs", "Dev"],
      ["Hacker News", "Reading"],
      ["Lost", "Bookmarks"],
    ]);
    expect(p.bookmarks[1].url).toBe("http://docs.lan");
    expect(p.skipped).toEqual([{ what: "Steam", why: "Its address isn't a web address." }]);
    expect(p.cardFor).toBe("Apps");
    expect(p.apps.filter((a) => a.everyone).map((a) => a.name)).toEqual(["Plex", "Router"]);
  });

  it("says which Flame showed to everyone, what was pinned, and the uploaded icons the database alone can't bring", () => {
    const notes = preview("db.sqlite", sample()).files[0].notes ?? [];
    // Plex and Router are public apps; Hacker News and Lost are public
    // bookmarks (GitHub's category was private, Docs itself was).
    expect(notes).toContain(
      "Flame showed 2 apps and 2 bookmarks to everyone. Here they come in for members, as everything imported does, unless you tick Show them to everyone below."
    );
    const p = preview("db.sqlite", sample());
    expect(p.apps.filter((a) => a.note === EVERYONE).map((a) => a.name)).toEqual(["Plex", "Router"]);
    expect(p.bookmarks.filter((b) => b.note === EVERYONE).map((b) => b.name)).toEqual(["Hacker News", "Lost"]);
    expect(notes).toContain("Flame's home page showed only its pinned apps (2 of 3). Here they all come in, in the Apps group.");
    expect(notes.some((n) => n.startsWith("2 icons were uploaded to Flame"))).toBe(true);
    expect(notes.some((n) => /have no icon here/.test(n))).toBe(true);
  });

  // #1418: its own are Material's, which are here too.
  it("matches icons by the item's name, and keeps Flame's own for one nothing matches", () => {
    const icons = new Map(["plex", "sonarr", "cancel", "mdi-cancel", "mdi-router-wireless", "mdi-plex"].map((n) => [n, n]));
    const bytes = database((db) => {
      app(db, { name: "Plex", url: "http://plex.lan", icon: "plex" });
      app(db, { name: "Router", url: "http://router.lan", icon: "router-wireless" });
      // None chosen, which Flame shows as a crossed circle.
      app(db, { name: "Boiler", url: "http://boiler.lan" });
      app(db, { name: "Mine", url: "http://mine.lan", icon: "1638000000000--mine.png" });
    });
    const p = readImport([{ name: "db.sqlite", text: "", data: bytes.toString("base64") }], { icons }, nothing);
    expect(p.apps.map((a) => [a.name, a.icon])).toEqual([
      ["Plex", "plex"],
      ["Router", "mdi-router-wireless"],
      ["Boiler", ""],
      ["Mine", ""],
    ]);
  });

  it("marks what's here already, and says when the one here is at another address", () => {
    const p = preview("db.sqlite", sample(), {
      ...nothing,
      apps: [
        { id: "plex", name: "Plex", url: "http://plex.lan:32400" },
        { id: "sonarr", name: "Sonarr", url: "https://sonarr.example.com" },
      ],
    });
    expect(p.apps.find((a) => a.name === "Plex")).toMatchObject({ exists: true, note: undefined });
    expect(p.apps.find((a) => a.name === "Plex")).not.toHaveProperty("elsewhere");
    expect(p.apps.find((a) => a.name === "Sonarr")).toMatchObject({
      exists: true,
      elsewhere: true,
      note: "Sonarr here is at sonarr.example.com: tick it to add this one as well.",
    });
    // One at its address is it, whatever another is called (#1138).
    const renamed = preview("db.sqlite", sample(), {
      ...nothing,
      apps: [
        { id: "sonarr", name: "Sonarr", url: "https://sonarr.example.com" },
        { id: "tv", name: "TV", url: p.apps.find((a) => a.name === "Sonarr")!.url },
      ],
    });
    expect(renamed.apps.find((a) => a.name === "Sonarr")).not.toHaveProperty("elsewhere");
    // At the same host, its port tells them apart (Mealie's try-out, #1116).
    const porter = preview("db.sqlite", sample(), { ...nothing, apps: [{ id: "sonarr", name: "Sonarr", url: "http://sonarr.lan:8990/sonarr/" }] });
    expect(porter.apps.find((a) => a.name === "Sonarr")?.note).toBe("Sonarr here is at sonarr.lan:8990/sonarr: tick it to add this one as well.");
  });

  it("says when a Flame has nothing in it", () => {
    const p = preview("empty.sqlite", database(() => {}));
    expect(p.files[0].notes).toEqual(["There's nothing in it to bring in: this Flame has no apps or bookmarks."]);
    expect(p.skipped).toEqual([]);
    expect(p.cardFor).toBeUndefined();
  });

  it("refuses a SQLite file that isn't Flame's, one with a view in a table's place or a generated column, and a broken one", () => {
    const other = database(() => {}, "CREATE TABLE things (id INTEGER);");
    expect(preview("other.db", other).files[0].error).toMatch(/not Flame's/);
    const viewed = database(
      () => {},
      SCHEMA.replace(/CREATE TABLE bookmarks[\s\S]*$/, "CREATE TABLE b (x); CREATE VIEW bookmarks AS SELECT * FROM b;")
    );
    expect(preview("view.db", viewed).files[0].error).toMatch(/not Flame's/);
    // A generated column runs its expression on every read. This one is
    // cheap, but a crafted database can ask for a gigabyte with the same
    // printf.
    const generated = database(
      (db) => app(db, { name: "Sonarr", url: "http://sonarr.lan" }),
      SCHEMA.replace(/CREATE TABLE apps \(/, "CREATE TABLE apps (big AS (length(printf('%.*c', 10, 'x'))), ")
    );
    expect(preview("generated.db", generated).files[0].error).toMatch(/not Flame's/);
    const broken = Buffer.concat([sample().subarray(0, 100), Buffer.alloc(2000, 7)]);
    expect(preview("broken.db", broken).files[0].as).toBeNull();
    expect(preview("random.db", Buffer.from("not a database at all")).files[0].error).toBe("It isn't a file CtrlCenter can import.");
  });

  it("reads no more than one import brings in, and says how many it left", () => {
    const big = database((db) => {
      db.exec("BEGIN");
      for (let i = 0; i < MAX_IMPORT_APPS + 5; i++) app(db, { name: `App ${i}`, url: `http://app${i}.lan`, order: i });
      db.exec("COMMIT");
    });
    const opened = openFlame(big);
    if (!opened || "error" in opened) throw new Error("not read");
    expect(opened.data.apps).toHaveLength(MAX_IMPORT_APPS);
    const read = readFlame(opened.data, { icons: null });
    expect(read.items.skipped).toContainEqual(expect.objectContaining({ what: "5 more apps", why: "One import brings in 1,000 at most: Flame's first 1,000 apps, in its order, each time it's read. Add these by hand, or remove some from Flame first." }));
  });

  it("leaves no temporary copy behind", () => {
    const before = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("ctrlcenter-flame-")).length;
    preview("db.sqlite", sample());
    preview("broken.db", Buffer.concat([sample().subarray(0, 100), Buffer.alloc(2000, 7)]));
    expect(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("ctrlcenter-flame-")).length).toBe(before);
  });
});

describe("a zip of Flame's data folder (#756)", () => {
  it("brings the uploaded icons, each once, as the preview's icons", () => {
    const z = zip({
      "data/db.sqlite": sample(),
      "data/config.json": Buffer.from("{}"),
      "data/uploads/1638000000000--sonarr.png": PNG,
      "data/uploads/1638000000001--gh.svg": SVG,
      "data/uploads/notes.txt": Buffer.from("not an icon"),
    });
    const p = preview("flame.zip", z);
    expect(p.files[0].as).toBe("Flame, with its uploads");
    const sonarr = p.apps.find((a) => a.name === "Sonarr")!;
    const gh = p.bookmarks.find((b) => b.name === "GitHub")!;
    expect(sonarr.icon).toMatch(/^imported:[0-9a-f]{16}$/);
    expect(gh.icon).toMatch(/^imported:[0-9a-f]{16}$/);
    expect(Object.keys(p.icons)).toHaveLength(2);
    expect(fromDataAddress(p.icons[sonarr.icon.slice(9)])?.type).toBe("image/png");
    expect(fromDataAddress(p.icons[gh.icon.slice(9)])?.type).toBe("image/svg+xml");
    expect((p.files[0].notes ?? []).some((n) => n.includes("uploaded to Flame"))).toBe(false);
    // The zip has Flame's settings file, which stays behind.
    expect(p.skipped).toContainEqual(expect.objectContaining({ what: "Flame's settings" }));
  });

  it("reads a stored zip with the database at its top", () => {
    const p = preview("flame.zip", zip({ "db.sqlite": sample(), "uploads/1638000000000--sonarr.png": PNG }, false));
    expect(p.apps.find((a) => a.name === "Sonarr")?.icon).toMatch(/^imported:/);
  });

  it("doesn't take a file for an image because of its name", () => {
    const p = preview("flame.zip", zip({ "data/db.sqlite": sample(), "data/uploads/1638000000000--sonarr.png": Buffer.from("<script>") }));
    expect(p.apps.find((a) => a.name === "Sonarr")?.icon).toBe("");
    expect(p.icons).toEqual({});
  });

  it("refuses a zip with no database, a broken one, and one whose entry inflates past what it claimed", () => {
    expect(preview("x.zip", zip({ "readme.txt": Buffer.from("hi") })).files[0].error).toMatch(/no Flame database/);
    expect(preview("x.zip", zip({ "data/db.sqlite": sample() }).subarray(0, 200)).files[0].as).toBeNull();
    // A bomb: claims 10 bytes, inflates to a megabyte.
    const bomb = zip({ "data/db.sqlite": Buffer.alloc(1024 * 1024) });
    const central = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bomb.writeUInt32LE(10, central + 24);
    expect(preview("bomb.zip", bomb).files[0].error).toBe("It isn't a zip that can be read.");
  });
});

describe("sniffImage (#756)", () => {
  it("knows an image by its bytes", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(SVG)).toBe("image/svg+xml");
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(Buffer.from("<html><script>"))).toBeNull();
    expect(fromDataAddress("data:image/png;base64,PHNjcmlwdD4=")).toBeNull();
  });
});
