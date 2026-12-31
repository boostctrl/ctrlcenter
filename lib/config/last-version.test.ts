import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AppVersion } from "../version";

// Which version last ran on the config folder (#1458): the note, the copy kept
// before a version runs there for the first time, and what's said when a newer
// one ran there before.
const FILE = `# mine
schemaVersion: 3
settings:
  title: Home
`;
const DAY = 86_400_000;
const START = Date.parse("2026-12-31T18:05:12.345Z");
const v = (version: string, tag?: string, commit: string | null = null): AppVersion => ({ version, build: tag ? { tag, commit } : null });

let dir: string;
let now: number;
let last: typeof import("./last-version");
let info: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
const made: string[] = [];

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-version-"));
  made.push(dir);
  process.env.CONFIG_PATH = path.join(dir, "config.yaml");
  now = START;
  vi.resetModules();
  for (const k of Object.keys(globalThis)) if (k.startsWith("__ctrlcenterConfig")) delete (globalThis as Record<string, unknown>)[k];
  last = await import("./last-version");
  const { log } = await import("../log");
  info = vi.spyOn(log, "info").mockImplementation(() => {});
  warn = vi.spyOn(log, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  delete process.env.CONFIG_PATH;
  for (const d of made) await fs.rm(d, { recursive: true, force: true });
});

const at = (...p: string[]) => path.join(dir, ...p);
const write = (text: string) => fs.writeFile(at("config.yaml"), text);
const note = async () => JSON.parse(await fs.readFile(at("last-version.json"), "utf8"));
const copies = async () => (await fs.readdir(at("config-copies")).catch(() => [])).sort();
const said = (spy: typeof info) => spy.mock.calls.map(([line]: unknown[]) => String(line));
// A start of one version, a minute after the one before, and what it logs.
async function start(version: AppVersion, after = 60_000) {
  now += after;
  info.mockClear();
  warn.mockClear();
  await last.noteVersion(version, now);
  return { info: said(info), warn: said(warn) };
}

describe("noteVersion", () => {
  it("notes the version and when it started, at each start", async () => {
    await write(FILE);
    await start(v("3.10.0"));
    expect(await note()).toEqual({ version: "3.10.0", started: new Date(now).toISOString() });
    expect((await fs.stat(at("last-version.json"))).mode & 0o777).toBe(0o600);
    const was = await copies();
    expect(await start(v("3.10.0"))).toEqual({ info: [], warn: [] });
    expect((await note()).started).toBe(new Date(now).toISOString());
    // The same version again keeps nothing.
    await write(`${FILE}apps: []\n`);
    await start(v("3.10.0"));
    expect(await copies()).toEqual(was);
  });

  it("keeps no copy and says nothing for a new install, or an empty file made ahead of it", async () => {
    expect(await start(v("3.10.0"))).toEqual({ info: [], warn: [] });
    expect(await note()).toMatchObject({ version: "3.10.0" });
    await expect(fs.access(at("config.yaml"))).rejects.toThrow();
    await fs.rm(at("last-version.json"));
    await write("# nothing yet\n");
    expect(await start(v("3.10.0"))).toEqual({ info: [], warn: [] });
    expect(await copies()).toEqual([]);
  });

  it("keeps the config as 3.9 left it, byte for byte, before the first start of a version with notes", async () => {
    await write(FILE);
    const { info, warn } = await start(v("3.10.0"));
    const [copy, ...more] = await copies();
    expect(more).toEqual([]);
    expect(copy).toMatch(/\.before-upgrade\.yaml$/);
    expect(await fs.readFile(at("config-copies", copy), "utf8")).toBe(FILE);
    expect(await fs.readFile(at("config.yaml"), "utf8")).toBe(FILE);
    expect(info).toEqual([`CtrlCenter 3.10.0 runs on this config folder for the first time, after 3.9 or older, or a version whose note is gone. The config as it was is kept as config-copies/${copy}.`]);
    expect(warn).toEqual([]);
    expect(await last.wentBackFrom(v("3.10.0"), now)).toBeNull();
  });

  it.each([
    ["a candidate, then its next", v("3.10.0-rc.1"), v("3.10.0-rc.2")],
    ["a candidate, then the release", v("3.10.0-rc.2"), v("3.10.0")],
    ["a release, then a nightly after it", v("3.10.0"), v("3.10.0", "nightly-20270105", "1a2b3c4")],
    ["a nightly, then the next night's", v("3.10.0", "nightly-20270105"), v("3.10.0", "nightly-20270106")],
    ["a nightly, then the release after it", v("3.10.0", "nightly-20270106"), v("3.11.0")],
    ["two builds that can't be told apart", v("3.10.0", "mine"), v("3.10.0", "yours")],
  ])("keeps a copy at an upgrade: %s", async (_, from, to) => {
    await start(from);
    await write(FILE);
    const { info, warn } = await start(to);
    expect((await copies()).map((c) => c.slice(25))).toEqual(["before-upgrade.yaml"]);
    expect(info).toHaveLength(1);
    expect(info[0]).toContain(`CtrlCenter ${to.build?.tag ?? to.version} runs on this config folder for the first time, after ${from.build?.tag ?? from.version}.`);
    expect(warn).toEqual([]);
    expect(await last.wentBackFrom(to, now)).toBeNull();
    expect((await start(to)).info).toEqual([]);
  });

  it.each([
    ["the release before", v("3.11.0"), v("3.10.0")],
    ["from a release to its candidate", v("3.10.0"), v("3.10.0-rc.2")],
    ["from a candidate to the one before", v("3.10.0-rc.10"), v("3.10.0-rc.2")],
    ["from a nightly to the release it follows", v("3.10.0", "nightly-20270105"), v("3.10.0")],
    ["from a nightly to an earlier one", v("3.10.0", "nightly-20270106"), v("3.10.0", "nightly-20270105")],
  ])("says a newer version ran here, and keeps a copy: %s", async (_, from, to) => {
    await start(from);
    await write(FILE);
    const { info, warn } = await start(to);
    const [copy] = await copies();
    expect(copy).toMatch(/\.before-downgrade\.yaml$/);
    expect(info).toEqual([]);
    const names = [from, to].map((x) => x.build?.tag ?? x.version);
    expect(warn).toEqual([
      `${names[0]}, a newer CtrlCenter than this one (${names[1]}), ran on this config folder before it. What the newer one added, if anything, does nothing here and stays in config.yaml. The config as it was is kept as config-copies/${copy}. Going back: https://boostctrl.github.io/ctrlcenter/start/upgrading/#going-back`,
    ]);
    expect(await last.wentBackFrom(to, now)).toEqual({ newer: names[0], here: names[1] });
  });

  it("goes on saying so at later starts, for two weeks", async () => {
    await start(v("3.11.0"));
    await write(FILE);
    await start(v("3.10.0"));
    const back = now;
    expect((await start(v("3.10.0"))).warn).toHaveLength(1);
    expect(await copies()).toHaveLength(1);
    expect(await last.wentBackFrom(v("3.10.0"), back + 14 * DAY - 1)).not.toBeNull();
    expect(await last.wentBackFrom(v("3.10.0"), back + 14 * DAY)).toBeNull();
    expect((await start(v("3.10.0"), 14 * DAY)).warn).toEqual([]);
  });

  it("remembers the newest of several, till one as new runs", async () => {
    await start(v("3.12.0"));
    await write(FILE);
    await start(v("3.10.0"));
    // Newer than the last, and still older than the one before that.
    const { info, warn } = await start(v("3.11.0"));
    expect(info[0]).toContain("after 3.10.0.");
    expect(warn[0]).toContain("3.12.0, a newer CtrlCenter than this one (3.11.0)");
    await start(v("3.10.1"));
    expect(await last.wentBackFrom(v("3.10.1"), now)).toEqual({ newer: "3.12.0", here: "3.10.1" });
    expect((await start(v("3.12.0"))).warn).toEqual([]);
    expect(await note()).toEqual({ version: "3.12.0", started: new Date(now).toISOString() });
  });

  it("leaves ten versions: how the home's days began, and by the server's clock where the config can't be read", async () => {
    // Five in the afternoon in Chicago, then after midnight UTC, on six days.
    const evenings = [1, 2, 3, 4, 5, 6].flatMap((d) => [`2026-06-0${d}T22-00-00-000Z`, `2026-06-0${d + 1}T00-30-00-000Z`, `2026-06-0${d + 1}T02-00-00-000Z`]).map((t) => `${t}.before-save.yaml`);
    await fs.mkdir(at("config-copies"));
    for (const name of evenings) await fs.writeFile(at("config-copies", name), "settings: {}\n");
    await write(FILE.replace("settings:\n", "settings:\n  timezone: America/Chicago\n"));
    await start(v("3.10.0"));
    expect(await copies()).toHaveLength(10);
    expect(await copies()).toEqual(expect.arrayContaining(evenings.filter((_, i) => i % 3 === 0)));
    await write("settings: [\n");
    await start(v("3.11.0"));
    expect(await copies()).toHaveLength(10);
    expect((await copies()).at(-1)).toMatch(/\.before-upgrade\.yaml$/);
  });

  it("starts, and writes a new one, when the note can't be read", async () => {
    await write(FILE);
    for (const text of ["", "{", "null", "[]", '"3.10.0"', "{}", '{"version":3}', '{"version":"latest"}', '{"version":"3.11.0\\nfake line"}', "\0\0\0\0"]) {
      await fs.writeFile(at("last-version.json"), text);
      const { info, warn } = await start(v("3.10.0"));
      expect(info, text).toHaveLength(1);
      expect(info[0], text).toContain("after one that can't be told, as last-version.json can't be read.");
      expect(warn, text).toEqual([]);
      expect(await note(), text).toEqual({ version: "3.10.0", started: new Date(now).toISOString() });
    }
    // The config was the same at each, so there's the one copy.
    expect(await copies()).toHaveLength(1);
  });

  it("takes nothing from the note but what a version can be", async () => {
    await write(FILE);
    await fs.writeFile(at("last-version.json"), JSON.stringify({ version: "3.11.0", build: "<img src=x>", newer: { version: "4.0.0", build: "a\nb", since: "whenever" }, more: 1 }));
    expect(await last.wentBackFrom(v("3.10.0"), now)).toEqual({ newer: "3.11.0", here: "3.10.0" });
    await start(v("3.10.0"));
    expect(await note()).toEqual({ version: "3.10.0", started: new Date(now).toISOString(), newer: { version: "3.11.0", since: new Date(now).toISOString() } });
  });

  it("starts when nothing can be written, and still says a newer version ran here", async () => {
    await write(FILE);
    // The copies' folder is a file, and the note's place has a folder in it.
    await fs.writeFile(at("config-copies"), "");
    await fs.mkdir(at("last-version.json", "in the way"), { recursive: true });
    const { warn } = await start(v("3.10.0"));
    expect(warn).toHaveLength(2);
    expect(warn[0]).toContain("couldn't keep a dated copy of config.yaml");
    expect(warn[1]).toContain("couldn't note in last-version.json which version of CtrlCenter ran here");
    expect(await fs.readFile(at("config.yaml"), "utf8")).toBe(FILE);
    expect(await last.wentBackFrom(v("3.10.0"), now)).toBeNull();
    await fs.rm(at("last-version.json"), { recursive: true });
    await fs.writeFile(at("last-version.json"), JSON.stringify({ version: "3.11.0" }));
    await fs.chmod(dir, 0o500);
    try {
      expect(await last.wentBackFrom(v("3.10.0"), now)).toEqual({ newer: "3.11.0", here: "3.10.0" });
    } finally {
      await fs.chmod(dir, 0o700);
    }
  });

  it("is before anything rewrites an older file, whose one copy is what was there", async () => {
    const old = await fs.readFile(path.join(__dirname, "../__fixtures__/config-2.13.yaml"), "utf8");
    await write(old);
    await start(v("3.10.0"));
    const { readConfigInternal } = await import("../config");
    await readConfigInternal();
    expect(await fs.readFile(at("config.yaml"), "utf8")).not.toBe(old);
    const kept = await copies();
    expect(kept).toHaveLength(1);
    expect(await fs.readFile(at("config-copies", kept[0]), "utf8")).toBe(old);
  });

  it("comes first when the server starts: whatever reads the config comes after", async () => {
    await write(FILE);
    const order: string[] = [];
    const starts = (name: string) => ({ [name]: () => void order.push(existsSync(at("last-version.json")) && existsSync(at("config-copies")) ? "after" : "before") });
    vi.doMock("../status-poller", () => starts("startStatusPoller"));
    vi.doMock("../monitor-sampler", () => starts("startMonitorSampler"));
    vi.doMock("../widget-alerts", () => starts("startWidgetAlerts"));
    vi.doMock("../discovery-server", () => starts("startDiscoveryReader"));
    try {
      await (await import("../../instrumentation-node")).registerNode();
    } finally {
      for (const m of ["status-poller", "monitor-sampler", "widget-alerts", "discovery-server"]) vi.doUnmock(`../${m}`);
    }
    expect(order).toEqual(["after", "after", "after", "after"]);
    expect(await copies()).toHaveLength(1);
  });

  it("keeps a copy of a config in a format of a newer version's own", async () => {
    await start(v("4.0.0"));
    const newer = "schemaVersion: 9\nsettings: { title: Later }\n";
    await write(newer);
    const { warn } = await start(v("3.10.0"));
    expect(warn[0]).toContain("4.0.0, a newer CtrlCenter");
    expect(await fs.readFile(at("config-copies", (await copies())[0]), "utf8")).toBe(newer);
    expect(await fs.readFile(at("config.yaml"), "utf8")).toBe(newer);
  });
});
