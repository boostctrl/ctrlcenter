import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ownPrefsMark } from "./own-prefs-mark";

// What the own-settings cookie calls an account (#1394).
describe("ownPrefsMark", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "ctrl-mark-"));
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("is the same each time for an account, another's for another, and says neither", async () => {
    const sam = await ownPrefsMark("sam");
    expect(sam).toMatch(/^[\w-]{22}$/);
    expect(await ownPrefsMark("sam")).toBe(sam);
    expect(await ownPrefsMark("ana")).not.toBe(sam);
  });

  it("goes by the server's secret", async () => {
    vi.stubEnv("SESSION_SECRET", "one");
    const one = await ownPrefsMark("sam");
    vi.stubEnv("SESSION_SECRET", "two");
    expect(await ownPrefsMark("sam")).not.toBe(one);
  });

  it("never goes by the admin's password, even with nowhere to keep a secret", async () => {
    await writeFile(path.join(dir, "file"), "");
    vi.stubEnv("CONFIG_PATH", path.join(dir, "file", "config.yaml"));
    vi.stubEnv("ADMIN_PASSWORD", "one");
    const one = await ownPrefsMark("sam");
    vi.stubEnv("ADMIN_PASSWORD", "two");
    expect(await ownPrefsMark("sam")).toBe(one);
  });
});
