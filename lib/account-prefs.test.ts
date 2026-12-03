import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  PrefsTooLargeError,
  cleanPrefs,
  exportAccountPrefs,
  importAccountPrefs,
  parseBundledPrefs,
  patchAccountPrefs,
  readAccountPrefs,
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
