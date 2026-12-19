import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as YAML from "js-yaml";
import { settingsInputSchema } from "../schema";
import { log } from "../log";
import { keptBefore } from "./kept-before";

// #1094: the save that can edit the file neither in place nor once its
// anchors are spelled out. It's rare (no file known reaches it), so the
// edit is made to decline here, and the save is what's tested: what the
// read couldn't take is gone from config.yaml, but the file as it was is
// kept in config.yaml.bak, noted as kept before a save, and the log says so.
const declined = vi.hoisted(() => ({ on: false }));
vi.mock("../config-yaml", async (real) => {
  const mod = await real<typeof import("../config-yaml")>();
  return { ...mod, updateYamlText: (...args: Parameters<typeof mod.updateYamlText>) => (declined.on ? null : mod.updateYamlText(...args)) };
});

let config: typeof import("../config");
let configPath: string;

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-snapshot-"));
  configPath = path.join(dir, "config.yaml");
  process.env.CONFIG_PATH = configPath;
  config = await import("../config");
});

afterAll(async () => {
  await fs.rm(path.dirname(configPath), { recursive: true, force: true });
});

describe("a save that can't keep what the read couldn't take", () => {
  it("keeps the file as it was in config.yaml.bak, noted as before a save", async () => {
    const file = [
      "schemaVersion: 3",
      "base: &b",
      "  title: Home",
      "settings:",
      "  <<: *b",
      "apps:",
      '  - { id: one, name: One, url: "https://one.example.com" }',
      '  - { id: two, nmae: Two, url: "https://two.example.com" }',
      "",
    ].join("\n");
    await fs.writeFile(configPath, file, "utf8");
    await config.readConfigInternal();
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toContain('app "two"');

    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    declined.on = true;
    try {
      await config.updateSettings(settingsInputSchema.parse({ title: "Renamed" }));
    } finally {
      declined.on = false;
    }

    const after = YAML.load(await fs.readFile(configPath, "utf8")) as { apps: { id: string }[]; settings: { title: string } };
    expect(after.settings.title).toBe("Renamed");
    expect(after.apps.map((a) => a.id)).toEqual(["one"]);
    const bak = `${configPath}.bak`;
    expect(await fs.readFile(bak, "utf8")).toBe(file);
    expect(await keptBefore(bak, file)).toBe("save");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^config\.yaml was saved without what CtrlCenter couldn't read in it: .*app "two".*config\.yaml\.bak\.$/));
    warn.mockRestore();
  });
});
