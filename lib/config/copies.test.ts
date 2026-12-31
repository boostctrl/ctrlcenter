import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { settingsInputSchema } from "../schema";
import { copiesToDrop, copyFromName, MAX_COPIES, SAVE_COPY_EVERY_MS, type ConfigCopy, type CopyReason } from "./copies";

// The dated copies of config.yaml (#1413): when one is made, what it holds,
// which of them go, and that nothing about them can stop a save.
//
// A write that fails is made to, by the name of the file it's for.
const failing = vi.hoisted(() => ({ write: null as null | ((file: string) => string | null) }));
vi.mock("./files", async (real) => {
  const mod = await real<typeof import("./files")>();
  const check = (file: string) => {
    const code = failing.write?.(file);
    if (code) throw Object.assign(new Error(`${code}: made to fail`), { code });
  };
  return {
    ...mod,
    writeFileAtomic: async (dest: string, text: string) => (check(dest), mod.writeFileAtomic(dest, text)),
    writeFileOnce: async (dest: string, text: string) => (check(dest), mod.writeFileOnce(dest, text)),
  };
});

const FILE = `# mine
schemaVersion: 3
settings:
  title: Home # what it's called
  fromLater: { a: 1 }
apps:
  - { id: one, name: One, url: "https://one.example.com" }
  - { id: two, nmae: Two, url: "https://two.example.com" }
`;
const MINUTE = 60_000;

let dir: string;
let file: string;
let config: typeof import("../config");
let warn: ReturnType<typeof vi.spyOn>;
let now: number;
const made: string[] = [];

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-copies-"));
  made.push(dir);
  file = path.join(dir, "config.yaml");
  process.env.CONFIG_PATH = file;
  await fs.writeFile(file, FILE);
  vi.resetModules();
  for (const k of Object.keys(globalThis)) if (k.startsWith("__ctrlcenterConfig")) delete (globalThis as Record<string, unknown>)[k];
  config = await import("../config");
  warn = vi.spyOn((await import("../log")).log, "warn").mockImplementation(() => {});
  now = Date.parse("2026-12-31T18:05:12.345Z");
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  failing.write = null;
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const d of made) await fs.rm(d, { recursive: true, force: true });
});

const text = () => fs.readFile(file, "utf8");
const names = async () => (await fs.readdir(path.join(dir, "config-copies")).catch(() => [])).sort();
const held = async () => Promise.all((await names()).map((n) => fs.readFile(path.join(dir, "config-copies", n), "utf8")));
const rename = (title: string) => config.updateSettings(settingsInputSchema.parse({ title }));

describe("a dated copy of the config", () => {
  it("is the file as it was before a save, byte for byte, and as private", async () => {
    await rename("Den");
    expect(await names()).toEqual(["2026-12-31T18-05-12-345Z.before-save.yaml"]);
    expect(await held()).toEqual([FILE]);
    if (process.platform !== "win32") {
      const mode = async (at: string) => (await fs.stat(path.join(dir, at))).mode & 0o777;
      expect(await mode("config-copies")).toBe(0o700);
      expect(await mode("config-copies/2026-12-31T18-05-12-345Z.before-save.yaml")).toBe(0o600);
    }
    // Nothing of it is in config.yaml.bak, which works as it did.
    await expect(fs.access(path.join(dir, "config.yaml.bak"))).rejects.toThrow();
  });

  it("is made once while someone edits, and again a few minutes on", async () => {
    await rename("Den");
    now += SAVE_COPY_EVERY_MS - 1;
    await rename("Study");
    expect(await names()).toHaveLength(1);
    now += 1;
    const before = await text();
    await rename("Attic");
    expect(await held()).toEqual([FILE, before]);
  });

  it("isn't made by a save that changes nothing, or a sign-in", async () => {
    await rename("Home");
    await config.resaveConfig();
    await config.addAccountGroup("family");
    await config.noteSignIn("admin", new Date(now));
    expect(await text()).toMatch(/family[\s\S]*2026-12-31T18:05:12.345Z/);
    expect(await names()).toEqual([]);
  });

  it("is always made before an import, whenever the last one was", async () => {
    await rename("Den");
    now += MINUTE;
    const before = await text();
    await config.replaceConfig({ schemaVersion: 3, settings: { title: "Imported" } });
    expect(await names()).toEqual(["2026-12-31T18-05-12-345Z.before-save.yaml", "2026-12-31T18-06-12-345Z.before-import.yaml"]);
    expect((await held())[1]).toBe(before);
    expect(await fs.readFile(`${file}.bak`, "utf8")).toBe(before);
  });

  it("is made of a file in an older shape before it's rewritten", async () => {
    const old = `schemaVersion: 2\nsettings:\n  title: Old\napps: []\n`;
    await fs.writeFile(file, old);
    await config.readConfigInternal();
    expect(await names()).toEqual(["2026-12-31T18-05-12-345Z.before-upgrade.yaml"]);
    expect(await held()).toEqual([old]);
  });

  it("isn't made of an empty file", async () => {
    await fs.writeFile(file, "# nothing yet\n");
    await rename("Den");
    expect(await names()).toEqual([]);
  });

  it("gets a name of its own when there's one of the same moment", async () => {
    const { keepCopy } = await import("./copies");
    expect(await keepCopy("a: 1\n", "import")).toBe("2026-12-31T18-05-12-345Z.before-import.yaml");
    expect(await keepCopy("a: 2\n", "import")).toBe("2026-12-31T18-05-12-346Z.before-import.yaml");
    // The same file twice in a row is one copy.
    expect(await keepCopy("a: 2\n", "import")).toBeNull();
  });

  it("holds nothing up when it's dated ahead of the clock", async () => {
    await rename("Den");
    now -= 24 * 60 * MINUTE;
    await rename("Study");
    expect(await names()).toHaveLength(2);
    // Nor is it listed as the newest.
    const { configCopies } = await import("./copies");
    expect((await configCopies()).map((c) => new Date(c.at).getUTCDate())).toEqual([30, 31]);
  });
});

describe("a copy that can't be kept", () => {
  const inCopies = (f: string) => f.includes("config-copies");

  it("doesn't stop the save, and is said once", async () => {
    failing.write = (f) => (inCopies(f) ? "EACCES" : null);
    await rename("Den");
    now += 10 * MINUTE;
    await rename("Study");
    expect(await text()).toContain("title: Study");
    expect(warn.mock.calls.filter(([m]: [string]) => m.includes("config-copies"))).toHaveLength(1);
    // Once it can be again, it is.
    failing.write = null;
    await rename("Attic");
    expect(await names()).toHaveLength(1);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("doesn't stop it where the folder can't be made", async () => {
    await fs.writeFile(path.join(dir, "config-copies"), "a file, not a folder");
    await rename("Den");
    expect(await text()).toContain("title: Den");
    expect(warn).toHaveBeenCalled();
  });

  it("makes way for the save it took the last of the disk from", async () => {
    let full = true;
    failing.write = (f) => {
      if (inCopies(f) || !full) return null;
      full = false; // Once: the copy that's removed for it leaves room.
      return "ENOSPC";
    };
    await rename("Den");
    expect(await text()).toContain("title: Den");
    expect(await names()).toEqual([]);
  });

  it("leaves none behind for a save that didn't land, and config.yaml as it was", async () => {
    failing.write = (f) => (inCopies(f) ? null : "ENOSPC");
    await expect(rename("Den")).rejects.toThrow("ENOSPC");
    failing.write = (f) => (inCopies(f) ? null : "EROFS");
    await expect(rename("Den")).rejects.toThrow("EROFS");
    expect(await text()).toBe(FILE);
    expect(await names()).toEqual([]);
  });

  it("doesn't leave half of one for good", async () => {
    await rename("Den");
    const half = path.join(dir, "config-copies", "2026-12-30T09-00-00-000Z.before-save.yaml.tmp");
    await fs.writeFile(half, "settin");
    await fs.writeFile(path.join(dir, "config-copies", "mine.txt"), "left alone");
    now += 10 * MINUTE;
    await rename("Study");
    expect((await names()).filter((n) => !n.endsWith("Z.before-save.yaml"))).toEqual(["mine.txt"]);
  });
});

describe("which copies stay", () => {
  const at = (iso: string, before: CopyReason = "save"): ConfigCopy =>
    copyFromName(`${new Date(iso).toISOString().replace(/[:.]/g, "-")}.before-${before}.yaml`)!;
  // Newest first, as they're listed.
  const sorted = (copies: ConfigCopy[]) => [...copies].sort((a, b) => b.at - a.at);
  // As they come, one at a time.
  const after = (copies: ConfigCopy[], timeZone?: string) => {
    let kept: ConfigCopy[] = [];
    for (const c of [...copies].reverse()) {
      kept = sorted([...kept, c]);
      const gone = copiesToDrop(kept, c.name, c.at, timeZone);
      kept = kept.filter((k) => !gone.includes(k));
    }
    return kept;
  };
  const edits = (day: string, n: number) => Array.from({ length: n }, (_, i) => at(`${day}T${String(9 + Math.floor((i * 6) / 60)).padStart(2, "0")}:${String((i * 6) % 60).padStart(2, "0")}:00`));

  it("is the last ten", () => {
    const ten = sorted(Array.from({ length: MAX_COPIES }, (_, i) => at(`2026-12-${10 + i}T09:00:00`)));
    expect(copiesToDrop(ten)).toEqual([]);
    expect(copiesToDrop([at("2026-12-31T09:00:00"), ...ten])).toEqual([ten.at(-1)]);
  });

  it("keeps the newest from before an import, an upgrade and going back, whatever's edited after", () => {
    const special = [at("2026-10-01T09:00:00", "upgrade"), at("2026-10-02T09:00:00", "import"), at("2026-11-02T09:00:00", "import"), at("2026-11-03T09:00:00", "restore")];
    const days = Array.from({ length: 12 }, (_, i) => edits(`2026-12-${20 + i}`, 10)).flat();
    const left = after(sorted([...special, ...days]));
    expect(left).toHaveLength(MAX_COPIES);
    expect(left.filter((c) => c.before !== "save")).toEqual(sorted([special[0], special[2], special[3]]));
  });

  it("keeps how each day began, where a long day of edits would push out the days before", () => {
    const left = after(sorted([...edits("2026-12-29", 1), ...edits("2026-12-30", 20), ...edits("2026-12-31", 40)]));
    expect(left).toHaveLength(MAX_COPIES);
    const first = (day: string) => edits(day, 1)[0].name;
    expect(left.map((c) => c.name)).toEqual(expect.arrayContaining([first("2026-12-29"), first("2026-12-30"), first("2026-12-31")]));
    // The newest stay as they came.
    expect(left.slice(0, 5)).toEqual(sorted(edits("2026-12-31", 40)).slice(0, 5));
  });

  // Chicago's evening is the next day already in UTC, which a server is often on.
  const evenings = [24, 25, 26, 27, 28, 29].flatMap((d) => [at(`2026-12-${d}T17:00:00-06:00`), at(`2026-12-${d}T18:30:00-06:00`), at(`2026-12-${d}T20:00:00-06:00`)]);
  const began = evenings.filter((_, i) => i % 3 === 0);

  it("goes by the home's days, whatever clock the server is on", () => {
    const left = after(sorted(evenings), "America/Chicago");
    expect(left).toHaveLength(MAX_COPIES);
    expect(left).toEqual(expect.arrayContaining(began));
    // By UTC's, they began an hour and a half later.
    expect(after(sorted(evenings), "UTC")).not.toEqual(expect.arrayContaining(began));
  });

  it("takes the home's time zone from its settings when it saves", async () => {
    await fs.writeFile(file, FILE.replace("settings:\n", "settings:\n  timezone: America/Chicago\n"));
    await fs.mkdir(path.join(dir, "config-copies"));
    for (const c of evenings) await fs.writeFile(path.join(dir, "config-copies", c.name), "settings: {}\n");
    await rename("Den");
    expect(await names()).toHaveLength(MAX_COPIES);
    expect(await names()).toEqual(expect.arrayContaining(began.map((c) => c.name)));
  });

  it("knows where a day begins on either side of a change to summer time", () => {
    // Clocks went forward in Chicago on March 8. Two a day: ten past midnight,
    // and ten to.
    const days = [5, 6, 7, 8, 9, 10, 11].map((d) => {
      const on = `2026-03-${String(d).padStart(2, "0")}`;
      return { first: at(`${on}T00:10:00${d > 8 ? "-05:00" : "-06:00"}`), last: at(`${on}T23:50:00${d > 7 ? "-05:00" : "-06:00"}`) };
    });
    const left = after(sorted(days.flatMap((d) => [d.first, d.last])), "America/Chicago");
    expect(left).toEqual(sorted([...days.map((d) => d.first), ...days.slice(-3).map((d) => d.last)]));
  });

  it("keeps last week's through an evening of changes and going back", () => {
    const week = [18, 22, 25, 29, 30].flatMap((d) => edits(`2026-12-${d}`, 3));
    const evening = Array.from({ length: 20 }, (_, i) => at(`2026-12-31T20:${10 + i}:00`, i % 2 ? "restore" : "save"));
    const left = after(sorted([...week, ...evening]));
    expect(left).toHaveLength(MAX_COPIES);
    for (const d of [18, 22, 25, 29, 30]) expect(left.map((c) => c.name)).toContain(edits(`2026-12-${d}`, 1)[0].name);
    expect(left.slice(0, 3)).toEqual(sorted(evening).slice(0, 3));
  });

  it("drops the ones dated ahead of now first, which say nothing of when", () => {
    const ahead = sorted(Array.from({ length: MAX_COPIES }, (_, i) => at(`2031-03-${10 + i}T09:00:00`, i === 4 ? "import" : "save")));
    let kept = ahead;
    const fresh = edits("2026-12-31", 12);
    fresh.forEach((c, i) => {
      kept = [...fresh.slice(0, i + 1).reverse().filter((f) => f === c || kept.includes(f)), ...kept.filter((k) => ahead.includes(k))];
      const gone = copiesToDrop(kept, c.name, c.at);
      kept = kept.filter((k) => !gone.includes(k));
      expect(kept).toHaveLength(MAX_COPIES);
      expect(kept.filter((k) => fresh.includes(k))).toHaveLength(Math.min(i + 1, MAX_COPIES));
    });
  });

  it("never drops the one just made, though the clock went back", () => {
    const ten = sorted(Array.from({ length: MAX_COPIES }, (_, i) => at(`2026-12-${10 + i}T09:00:00`)));
    const early = at("1970-01-01T00:00:10");
    expect(copiesToDrop([...ten, early], early.name)).toEqual([ten.at(-1)]);
  });

  it("knows a copy by its whole name alone", () => {
    for (const name of ["../config.yaml", "2026-12-31T18-05-12-345Z.before-save.yaml/..", "2026-12-31T18-05-12-345Z.before-lunch.yaml", "2026-13-41T18-05-12-345Z.before-save.yaml", "config.yaml"])
      expect(copyFromName(name)).toBeNull();
  });
});

describe("a new encryption key", () => {
  it("is what the copies are under too, so they still open", async () => {
    const { decryptValue } = await import("../config-crypto");
    const { mutate } = await import("./store");
    await mutate((c) => void c.integrations.push({ id: "sonarr", type: "sonarr", name: "", enabled: true, url: "http://sonarr.local", username: "", password: "", apiKey: "abc123", allowInsecureTls: false, allowActions: false } as never));
    now += 10 * MINUTE;
    await rename("Den");
    const key = async () => Buffer.from((await fs.readFile(path.join(dir, "config.key"), "utf8")).trim(), "base64url");
    const old = await key();
    const sealed = (s: string) => /enc:v1:[\w-]+/.exec(s)![0];
    const copy = async () => (await held())[1];
    expect(decryptValue(sealed(await copy()), [old])?.plain).toBe("abc123");
    await config.rotateConfigKey();
    expect(decryptValue(sealed(await copy()), [old])).toBeNull();
    expect(decryptValue(sealed(await copy()), [await key()])?.plain).toBe("abc123");
    // The rest of it is as it was, comments and all.
    expect(await copy()).toContain("# what it's called");
  });
});
