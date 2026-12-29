import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  PrefsTooLargeError,
  PrefsUnreadableError,
  pruneAccountPrefs,
  cleanPrefs,
  cleanTimes,
  countFontAccounts,
  exportAccountPrefs,
  importAccountPrefs,
  parseBundledPrefs,
  patchAccountPrefs,
  patchAccountPrefsFrom,
  readAccountPrefs,
  readStoredPrefs,
  removeAccountPrefs,
  replaceAccountPrefs,
  resetAccountPrefsCache,
  startBoardOf,
} from "./account-prefs";
import { MAX_ACCOUNT_PREFS_BYTES } from "./account-prefs-keys";
import { THEME_KEY } from "@/components/prefs/useLook";
import { MODE_KEY } from "./account-prefs-keys";

// Preferences kept with the account (#637).
const dir = () => path.join(path.dirname(process.env.CONFIG_PATH!), "prefs");

beforeEach(async () => {
  resetAccountPrefsCache();
  await fs.rm(dir(), { recursive: true, force: true });
});

describe("account preferences", () => {
  it("reads an account's start board (#643), never a visitor's or a token's", async () => {
    const sam = { account: { id: "sam" } };
    expect(await startBoardOf(sam)).toBeNull();
    await replaceAccountPrefs("sam", { "ctrlcenter:dashboard": JSON.stringify({ hiddenApps: [], hiddenGroups: [], start: "media" }) });
    expect(await startBoardOf(sam)).toBe("media");
    expect(await startBoardOf({ ...sam, token: { id: "t" } })).toBeNull();
    expect(await startBoardOf(null)).toBeNull();
    await replaceAccountPrefs("sam", { "ctrlcenter:dashboard": "not json" });
    expect(await startBoardOf(sam)).toBeNull();
  });

  it("counts My board as the start board while there is one (#1219)", async () => {
    const sam = { account: { id: "sam" } };
    const keep = (d: object) => replaceAccountPrefs("sam", { "ctrlcenter:dashboard": JSON.stringify({ hiddenApps: [], hiddenGroups: [], start: "@mine", ...d }) });
    await keep({ mine: [] });
    expect(await startBoardOf(sam)).toBe("@mine");
    await keep({});
    expect(await startBoardOf(sam)).toBeNull();
  });

  it("names the look's mode key as the look does", () => {
    expect(MODE_KEY).toBe(THEME_KEY);
  });

  it("reads none until something is kept, then each account's own, from its own file", async () => {
    expect(await readAccountPrefs("sam")).toBeNull();
    await replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' });
    await replaceAccountPrefs("kim", { "ctrlcenter:theme": "light" });
    resetAccountPrefsCache();
    expect(await readAccountPrefs("sam")).toEqual({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' });
    expect(await readAccountPrefs("kim")).toEqual({ "ctrlcenter:theme": "light" });
    const stat = await fs.stat(path.join(dir(), "sam.json"));
    expect(stat.mode & 0o777).toBe(0o600);
  });

  it("changes some keys and removes others, leaving the rest", async () => {
    await replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' });
    const after = await patchAccountPrefs("sam", {
      "ctrlcenter:theme": "light",
      "ctrlcenter:font": null,
      "ctrlcenter:favorites": "[]",
      "ctrlcenter:not-ours": "x",
    });
    expect(after).toEqual({ "ctrlcenter:theme": "light", "ctrlcenter:favorites": "[]" });
  });

  it("keeps only known keys with string values", () => {
    expect(cleanPrefs({ "ctrlcenter:theme": "dark", "ctrlcenter:signin-name": "sam", "ctrlcenter:motion": 3 })).toEqual({
      "ctrlcenter:theme": "dark",
    });
    expect(cleanPrefs("nope")).toEqual({});
  });

  it("refuses more than an account keeps, and keeps what it had", async () => {
    await replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark" });
    const huge = "x".repeat(MAX_ACCOUNT_PREFS_BYTES);
    await expect(patchAccountPrefs("sam", { "ctrlcenter:themes": huge })).rejects.toBeInstanceOf(PrefsTooLargeError);
    expect(await readAccountPrefs("sam")).toEqual({ "ctrlcenter:theme": "dark" });
  });

  it("lands writes in the order they were made", async () => {
    await Promise.all([
      patchAccountPrefs("sam", { "ctrlcenter:theme": "dark" }),
      patchAccountPrefs("sam", { "ctrlcenter:font": "a" }),
      patchAccountPrefs("sam", { "ctrlcenter:theme": "light" }),
    ]);
    resetAccountPrefsCache();
    expect(await readAccountPrefs("sam")).toEqual({ "ctrlcenter:theme": "light", "ctrlcenter:font": "a" });
  });

  it("goes with the account", async () => {
    await replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark" });
    await removeAccountPrefs("sam");
    resetAccountPrefsCache();
    expect(await readAccountPrefs("sam")).toBeNull();
  });

  it("never takes an id that isn't an account's as a file name", async () => {
    await expect(replaceAccountPrefs("../config", {})).rejects.toThrow("Not an account id");
  });

  it("rides along in a backup, and comes back for the accounts the instance has", async () => {
    await replaceAccountPrefs("sam", { "ctrlcenter:theme": "dark" });
    await replaceAccountPrefs("kim", {});
    const bundle = await exportAccountPrefs(["sam", "kim", "lee"]);
    expect(bundle).toEqual({ sam: { "ctrlcenter:theme": "dark" } });

    await removeAccountPrefs("sam");
    const parsed = parseBundledPrefs({ ...bundle, gone: { "ctrlcenter:theme": "light" } })!;
    await importAccountPrefs(parsed, ["sam"]);
    expect(await readAccountPrefs("sam")).toEqual({ "ctrlcenter:theme": "dark" });
    expect(await readAccountPrefs("gone")).toBeNull();

    expect(parseBundledPrefs(undefined)).toEqual({});
    expect(parseBundledPrefs([])).toBeNull();
    expect(parseBundledPrefs({ "../x": {} })).toBeNull();
  });
});

describe("never losing what an account keeps (#654)", () => {
  const file = (id: string) => path.join(dir(), `${id}.json`);

  it("doesn't take a file it can't read for none, or write over it", async () => {
    // A directory where the file goes: reading it fails, as EACCES would.
    await fs.mkdir(file("sam"), { recursive: true });
    await expect(readAccountPrefs("sam")).rejects.toBeInstanceOf(PrefsUnreadableError);
    await expect(patchAccountPrefs("sam", { [MODE_KEY]: "dark" })).rejects.toBeInstanceOf(PrefsUnreadableError);
    await expect(replaceAccountPrefs("sam", { [MODE_KEY]: "dark" })).rejects.toBeInstanceOf(PrefsUnreadableError);
    // The failure isn't remembered: once it reads, it's read.
    await fs.rm(file("sam"), { recursive: true });
    await fs.writeFile(file("sam"), JSON.stringify({ version: 1, values: { [MODE_KEY]: "light" } }));
    expect(await readAccountPrefs("sam")).toEqual({ [MODE_KEY]: "light" });
  });

  // #1386: skipped, deleting a font could say nobody uses it.
  it("counts an account that can't be read as using an uploaded font", async () => {
    await fs.mkdir(file("sam"), { recursive: true });
    expect(await countFontAccounts(["font-a"], ["sam", "kim"])).toEqual({ "font-a": 1 });
  });

  it("starts afresh over a file that isn't JSON, as nothing in it can be kept", async () => {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(file("sam"), "{ not json");
    expect(await readAccountPrefs("sam")).toBeNull();
    expect(await patchAccountPrefs("sam", { [MODE_KEY]: "dark" })).toEqual({ [MODE_KEY]: "dark" });
  });

  it("reads after a write in progress, never before it", async () => {
    await replaceAccountPrefs("sam", { [MODE_KEY]: "light" });
    resetAccountPrefsCache();
    const writing = patchAccountPrefs("sam", { [MODE_KEY]: "dark" });
    expect(await readAccountPrefs("sam")).toEqual({ [MODE_KEY]: "dark" });
    await writing;
  });

  it("removes what's kept for accounts that are gone", async () => {
    await replaceAccountPrefs("sam", { [MODE_KEY]: "dark" });
    await replaceAccountPrefs("lee", { [MODE_KEY]: "light" });
    await pruneAccountPrefs(["sam"]);
    expect(await fs.readdir(dir())).toEqual(["sam.json"]);
    expect(await readAccountPrefs("lee")).toBeNull();
  });

  it("starts a new account with none, whatever an account of its id left", async () => {
    await replaceAccountPrefs("newbie", { [MODE_KEY]: "dark" });
    const { addAccount } = await import("./config");
    const { userSchema } = await import("./schema/auth");
    await addAccount(userSchema.parse({ id: "newbie", role: "member", passwordHash: "h", passwordSalt: "s" }));
    expect(await readAccountPrefs("newbie")).toBeNull();
  });
});

// #1055: a change set back on another device (Reduced, As themed, Reduced)
// left the account holding what a waiting change was made from, so the
// older change was made over the newest choice.
describe("when each key last changed (#1055)", () => {
  const MOTION = "ctrlcenter:motion";
  const UNITS = "ctrlcenter:prefs";
  const file = (id: string) => path.join(dir(), `${id}.json`);
  const onDisk = async (id: string) => JSON.parse(await fs.readFile(file(id), "utf8"));
  let clock: number;
  beforeEach(() => {
    clock = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps the server's time for each key as its value changes, beside the values an older version reads", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced", [UNITS]: '{"units":"metric"}' });
    expect(await onDisk("sam")).toEqual({
      version: 1,
      values: { [MOTION]: "reduced", [UNITS]: '{"units":"metric"}' },
      changed: { [MOTION]: 1_000_000, [UNITS]: 1_000_000 },
    });
    // Only what changes gets a new time; the same value sent again, none.
    clock = 2_000_000;
    await patchAccountPrefs("sam", { [MOTION]: "full", [UNITS]: '{"units":"metric"}' });
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 2_000_000, [UNITS]: 1_000_000 });
    // A key removed keeps its time: its removal is the newest change to it.
    clock = 3_000_000;
    await patchAccountPrefs("sam", { [MOTION]: null });
    resetAccountPrefsCache();
    expect(await readStoredPrefs("sam")).toEqual({ values: { [UNITS]: '{"units":"metric"}' }, changed: { [MOTION]: 3_000_000, [UNITS]: 1_000_000 } });
    // So does one a whole replace leaves out.
    clock = 4_000_000;
    await replaceAccountPrefs("sam", {});
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 3_000_000, [UNITS]: 4_000_000 });
  });

  it("only goes up, though the clock is set back between restarts, or two writes land in the same moment", async () => {
    await patchAccountPrefs("sam", { [MOTION]: "reduced" });
    // Restarted, with the clock an hour behind.
    resetAccountPrefsCache();
    clock -= 3_600_000;
    await patchAccountPrefs("sam", { [UNITS]: "a" });
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 1_000_000, [UNITS]: 1_000_001 });
    await Promise.all([patchAccountPrefs("sam", { [MOTION]: "full" }), patchAccountPrefs("sam", { [UNITS]: "b" })]);
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 1_000_002, [UNITS]: 1_000_003 });
  });

  it("refuses a waiting change once the key has changed since, even back to what it was changed from", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced" });
    const seen = (await readStoredPrefs("sam"))!.changed[MOTION]!;
    // The laptop, offline, sets Full from Reduced. Meanwhile the phone sets
    // As themed, then Reduced again.
    clock += 1000;
    await patchAccountPrefs("sam", { [MOTION]: "themed" });
    clock += 1000;
    await patchAccountPrefs("sam", { [MOTION]: "reduced" });
    // The laptop's change arrives: older than the phone's newest.
    clock += 1000;
    const late = await patchAccountPrefsFrom("sam", { [MOTION]: "full" }, { [MOTION]: "reduced" }, { [MOTION]: seen });
    expect(late.conflicts).toEqual({ [MOTION]: "reduced" });
    expect(late.values[MOTION]).toBe("reduced");
    // Judged by what it was changed from alone, as before, it got through.
    // A page of an older version, sending no time, is judged so still.
    const old = await patchAccountPrefsFrom("sam", { [MOTION]: "full" }, { [MOTION]: "reduced" });
    expect(old.conflicts).toEqual({});
    expect(old.values[MOTION]).toBe("full");
  });

  it("makes a waiting change when nothing changed the key since, or the account holds what's sent", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced", [UNITS]: "a" });
    const seen = (await readStoredPrefs("sam"))!.changed;
    clock += 1000;
    // Units changed elsewhere since; Motion didn't.
    await patchAccountPrefs("sam", { [UNITS]: "b" });
    const res = await patchAccountPrefsFrom(
      "sam",
      { [MOTION]: "full", [UNITS]: "b" },
      { [MOTION]: "reduced", [UNITS]: "a" },
      { [MOTION]: seen[MOTION]!, [UNITS]: seen[UNITS]! }
    );
    expect(res.conflicts).toEqual({});
    expect(res.values).toEqual({ [MOTION]: "full", [UNITS]: "b" });
  });

  it("judges a key without a time by what it was changed from, as in a file an older version wrote", async () => {
    await fs.mkdir(dir(), { recursive: true });
    // 3.7.0 writes the values alone.
    await fs.writeFile(file("sam"), JSON.stringify({ version: 1, values: { [MOTION]: "reduced", [UNITS]: "a" } }));
    expect(await readStoredPrefs("sam")).toEqual({ values: { [MOTION]: "reduced", [UNITS]: "a" }, changed: {} });
    // A time sent for a key the file has none for: judged by its base.
    const res = await patchAccountPrefsFrom("sam", { [MOTION]: "full", [UNITS]: "c" }, { [MOTION]: "reduced", [UNITS]: "b" }, { [MOTION]: 0, [UNITS]: 0 });
    expect(res.conflicts).toEqual({ [UNITS]: "a" });
    // What changed gets a time from then on; the rest has none yet.
    expect(res.changed).toEqual({ [MOTION]: 1_000_000 });
    // And 3.7.0, reading it back, finds its values where they were.
    expect((await onDisk("sam")).values).toEqual({ [MOTION]: "full", [UNITS]: "a" });
    expect((await onDisk("sam")).version).toBe(1);
  });

  it("drops what isn't a time for a known key", () => {
    expect(cleanTimes({ [MOTION]: 5, [UNITS]: "5", "ctrlcenter:not-ours": 5, "ctrlcenter:theme": -1, "ctrlcenter:font": 1.5 })).toEqual({ [MOTION]: 5 });
    expect(cleanTimes(null)).toEqual({});
  });

  it("stamps a backup's keys with the time it's put back, so a change waiting from before is older", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced", [UNITS]: "a" });
    const seen = (await readStoredPrefs("sam"))!.changed;
    const bundle = await exportAccountPrefs(["sam"]);
    // The backup holds no times.
    expect(bundle).toEqual({ sam: { [MOTION]: "reduced", [UNITS]: "a" } });
    clock = 5_000_000;
    await importAccountPrefs(parseBundledPrefs(bundle)!, ["sam"]);
    // Every key the backup brings, changed or not.
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 5_000_000, [UNITS]: 5_000_000 });
    const late = await patchAccountPrefsFrom("sam", { [MOTION]: "full" }, { [MOTION]: "reduced" }, { [MOTION]: seen[MOTION]! });
    expect(late.conflicts).toEqual({ [MOTION]: "reduced" });
  });

  it("starts an empty file afresh, and times what's written over it", async () => {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(file("sam"), "");
    expect(await readStoredPrefs("sam")).toBeNull();
    expect(await patchAccountPrefs("sam", { [MOTION]: "reduced" })).toEqual({ [MOTION]: "reduced" });
    expect((await onDisk("sam")).changed).toEqual({ [MOTION]: 1_000_000 });
    // A file with nothing in it but braces holds nothing, and no times.
    resetAccountPrefsCache();
    await fs.writeFile(file("kim"), "{}");
    expect(await readStoredPrefs("kim")).toEqual({ values: {}, changed: {} });
  });

  it("times nothing for a write past what an account keeps, and reads a file already past it with its times", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced" });
    clock += 1000;
    const huge = "x".repeat(MAX_ACCOUNT_PREFS_BYTES);
    await expect(patchAccountPrefs("sam", { "ctrlcenter:themes": huge })).rejects.toBeInstanceOf(PrefsTooLargeError);
    expect(await onDisk("sam")).toEqual({ version: 1, values: { [MOTION]: "reduced" }, changed: { [MOTION]: 1_000_000 } });
    // A file over it (written by hand): read with its times; a change that
    // leaves it over is refused, one that brings it under is made.
    await fs.writeFile(file("sam"), JSON.stringify({ version: 1, values: { "ctrlcenter:themes": huge }, changed: { "ctrlcenter:themes": 7 } }));
    resetAccountPrefsCache();
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ "ctrlcenter:themes": 7 });
    await expect(patchAccountPrefs("sam", { [MOTION]: "full" })).rejects.toBeInstanceOf(PrefsTooLargeError);
    await patchAccountPrefs("sam", { "ctrlcenter:themes": null, [MOTION]: "full" });
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ "ctrlcenter:themes": 1_001_000, [MOTION]: 1_001_000 });
  });

  it("makes only the first of two waiting changes to a key that race, from the same time", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced" });
    const seen = (await readStoredPrefs("sam"))!.changed[MOTION]!;
    const [first, second] = await Promise.all([
      patchAccountPrefsFrom("sam", { [MOTION]: "full" }, { [MOTION]: "reduced" }, { [MOTION]: seen }),
      patchAccountPrefsFrom("sam", { [MOTION]: "themed" }, { [MOTION]: "reduced" }, { [MOTION]: seen }),
    ]);
    expect(first.conflicts).toEqual({});
    expect(second.conflicts).toEqual({ [MOTION]: "full" });
    expect(await readAccountPrefs("sam")).toEqual({ [MOTION]: "full" });
  });

  it("keeps each account's times in its own file", async () => {
    await replaceAccountPrefs("sam", { [MOTION]: "reduced" });
    clock += 1000;
    await replaceAccountPrefs("kim", { [UNITS]: "a" });
    expect((await readStoredPrefs("sam"))!.changed).toEqual({ [MOTION]: 1_000_000 });
    expect((await readStoredPrefs("kim"))!.changed).toEqual({ [UNITS]: 1_001_000 });
  });
});

// #1056: Jellyfin pinned on a laptop offline, Mealie on the phone: the
// laptop's change, older, lost to the phone's list, and Jellyfin went.
describe("merging a waiting change to your dashboard (#1056)", () => {
  const FAV = "ctrlcenter:favorites";
  const DASH = "ctrlcenter:dashboard";
  const list = (...ids: string[]) => JSON.stringify(ids);
  let clock: number;
  beforeEach(() => {
    clock = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => ++clock);
  });
  afterEach(() => vi.restoreAllMocks());

  it("merges favorites pinned on two devices, and keeps the merge", async () => {
    await replaceAccountPrefs("sam", { [FAV]: list("plex") });
    const seen = (await readStoredPrefs("sam"))!.changed[FAV]!;
    await patchAccountPrefs("sam", { [FAV]: list("plex", "mealie") });
    const res = await patchAccountPrefsFrom("sam", { [FAV]: list("plex", "jellyfin") }, { [FAV]: list("plex") }, { [FAV]: seen });
    expect(res.conflicts).toEqual({});
    expect(res.merged).toEqual({ [FAV]: list("plex", "mealie", "jellyfin") });
    resetAccountPrefsCache();
    expect(await readAccountPrefs("sam")).toEqual({ [FAV]: list("plex", "mealie", "jellyfin") });
    // A time of its own, so a change waiting from before it is older too.
    expect((await readStoredPrefs("sam"))!.changed[FAV]).toBe(res.changed[FAV]);
    expect(res.changed[FAV]).toBeGreaterThan(seen);
  });

  it("merges only where the key's time is later than the change's", async () => {
    await replaceAccountPrefs("sam", { [FAV]: list("plex"), [DASH]: JSON.stringify({ hiddenApps: [], hiddenGroups: [], start: "home" }) });
    const seen = (await readStoredPrefs("sam"))!.changed;
    // Nothing changed since: made as sent, a reorder and all.
    const res = await patchAccountPrefsFrom("sam", { [FAV]: list("nas", "plex") }, { [FAV]: list("plex") }, { [FAV]: seen[FAV]! });
    expect(res.merged).toEqual({});
    expect(res.values[FAV]).toBe(list("nas", "plex"));
    // No time to go by (a page of 3.7.0): the newer one stays, unmerged, as before.
    const old = await patchAccountPrefsFrom("sam", { [FAV]: list("plex", "jellyfin") }, { [FAV]: list("plex") });
    expect(old).toMatchObject({ conflicts: { [FAV]: list("nas", "plex") }, merged: {} });
    // Nor a file 3.7.0 wrote, without times.
    await fs.writeFile(path.join(dir(), "sam.json"), JSON.stringify({ version: 1, values: { [FAV]: list("mealie") } }));
    resetAccountPrefsCache();
    const unstamped = await patchAccountPrefsFrom("sam", { [FAV]: list("plex", "jellyfin") }, { [FAV]: list("plex") }, { [FAV]: 0 });
    expect(unstamped).toMatchObject({ conflicts: { [FAV]: list("mealie") }, merged: {} });
  });

  it("merges the rest of the dashboard, and leaves out of merged favorites what it comes to hide", async () => {
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    await replaceAccountPrefs("sam", { [FAV]: list("plex"), [DASH]: board({ start: "home" }) });
    const seen = (await readStoredPrefs("sam"))!.changed;
    // The phone pins Mealie, hides the Media group, and starts on Kitchen.
    await patchAccountPrefs("sam", { [FAV]: list("plex", "mealie"), [DASH]: board({ hiddenGroups: ["media"], start: "kitchen" }) });
    // The laptop, offline, had pinned the NAS, hidden Mealie and the
    // Network group, and started on Media.
    const res = await patchAccountPrefsFrom(
      "sam",
      { [FAV]: list("plex", "nas"), [DASH]: board({ hiddenApps: ["mealie"], hiddenGroups: ["network"], start: "media" }) },
      { [FAV]: list("plex"), [DASH]: board({ start: "home" }) },
      { [FAV]: seen[FAV]!, [DASH]: seen[DASH]! }
    );
    expect(JSON.parse(res.values[DASH]!)).toEqual({ hiddenApps: ["mealie"], hiddenGroups: ["media", "network"], start: "kitchen" });
    // Mealie, hidden, is unpinned.
    expect(res.values[FAV]).toBe(list("plex", "nas"));
    expect(Object.keys(res.merged).sort()).toEqual([DASH, FAV]);
    // The laptop's start board wasn't kept, and the answer says so.
    expect(res.replaced).toEqual([DASH]);
  });

  it("keeps the pins of two waiting changes that race from the same time", async () => {
    await replaceAccountPrefs("sam", { [FAV]: list("plex") });
    const seen = (await readStoredPrefs("sam"))!.changed[FAV]!;
    const [laptop, tablet] = await Promise.all([
      patchAccountPrefsFrom("sam", { [FAV]: list("plex", "jellyfin") }, { [FAV]: list("plex") }, { [FAV]: seen }),
      patchAccountPrefsFrom("sam", { [FAV]: list("mealie") }, { [FAV]: list("plex") }, { [FAV]: seen }),
    ]);
    expect(laptop.merged).toEqual({});
    // The tablet unpinned Plex and pinned Mealie, after the laptop's pin.
    expect(tablet.merged).toEqual({ [FAV]: list("jellyfin", "mealie") });
    // Nothing of either was left out.
    expect([...laptop.replaced, ...tablet.replaced]).toEqual([]);
    expect(await readAccountPrefs("sam")).toEqual({ [FAV]: list("jellyfin", "mealie") });
  });
});
