import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LITE_CATALOG, LITE_IDS } from "./services/catalog";
import { fieldKey } from "./services/catalog/schema";
import { diskMetric } from "./disk-metric";
import { dayLine, historyOf, loadHistory, metricsOf, recordSnapshot, resetHistory, forgetHistory, writeSpool } from "./monitor-history";

// The Monitor's recorded history (#530): readings from the snapshots, a
// minute to a slot, charted as the last hour or the last day, and kept
// across a restart in a spool beside the config.
const MIN = 60_000;
const T0 = Date.parse("2026-11-15T12:00:00Z");
let dir: string;

beforeEach(() => {
  resetHistory();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-history-"));
  vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
});
afterEach(() => {
  resetHistory();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("metricsOf", () => {
  it("takes each type's numbers worth charting, and nothing it can't read", () => {
    expect(metricsOf("qbittorrent", { downSpeed: 100, upSpeed: 20, torrents: [] })).toEqual({ down: 100, up: 20 });
    expect(metricsOf("unifi", { clients: { total: 20, wireless: 13, wired: 7 }, internet: { latencyMs: 11, downRate: null } })).toEqual({
      clients: 20,
      wifi: 13,
      wired: 7,
      latency: 11,
    });
    expect(metricsOf("truenas", { pools: [{ usedRatio: 0.4 }, { usedRatio: 0.9 }], apps: [{ running: true }, { running: false }] })).toEqual({
      used: 0.9,
      apps: 1,
    });
    // Nor its apps where TrueNAS didn't list them: that isn't none running.
    expect(metricsOf("truenas", { pools: [{ usedRatio: 0.4 }], apps: [], unread: ["apps"] })).toEqual({ used: 0.4 });
    // Unraid's array and its containers (#1133); a stopped array has no
    // space to chart.
    const unraid = (started: boolean) => ({ array: { started, usedRatio: started ? 0.72 : null }, containerTotals: { running: 8 } });
    expect(metricsOf("unraid", unraid(true))).toEqual({ used: 0.72, containers: 8 });
    // Stopped, there's no reading of either.
    expect(metricsOf("unraid", unraid(false))).toBeNull();
    // Docker not answering isn't every container down.
    expect(metricsOf("unraid", { ...unraid(true), unread: ["containers"] })).toEqual({ used: 0.72 });
    // Proxmox VE's CPU (each node's weighed by its CPUs) and memory across
    // the nodes online, and the guests running (#651).
    const pve = {
      nodes: [
        { name: "pve1", online: true, cpu: 0.5, cpus: 4, mem: 2, maxmem: 8 },
        { name: "pve2", online: true, cpu: 0.1, cpus: 12, mem: 6, maxmem: 8 },
        { name: "pve3", online: false, cpu: null, cpus: null, mem: null, maxmem: null },
      ],
      guests: { running: 14 },
    };
    expect(metricsOf("proxmox", pve)).toEqual({ cpu: 0.2, mem: 0.5, guests: 14 });
    // Guests the token can't read aren't none running.
    expect(metricsOf("proxmox", { ...pve, unread: ["guests"] })).toEqual({ cpu: 0.2, mem: 0.5 });
    // Home Assistant's entities, and the ones unavailable (#651).
    expect(metricsOf("homeassistant", { entities: { total: 155, unavailable: 4, unknown: 2 } })).toEqual({ entities: 155, unavailable: 4 });
    // Nothing while it starts, stops or recovers: none counted isn't none
    // unavailable (#651's try-out: the chart dropped to 0 in recovery mode).
    expect(metricsOf("homeassistant", { held: "recovery", entities: { total: 0, unavailable: 0, unknown: 0 } })).toBeNull();
    expect(metricsOf("homeassistant", { unread: ["entities"], entities: { total: 0, unavailable: 0, unknown: 0 } })).toBeNull();
    // A Docker host's containers chart as Portainer's do (#650).
    expect(metricsOf("docker", { totals: { running: 9, stopped: 2, unhealthy: 1, total: 12 }, containers: [] })).toEqual({
      running: 9,
      stopped: 2,
      unhealthy: 1,
    });
    // AdGuard Home's total, for the deck's DNS queries (#1441).
    expect(metricsOf("adguard", { totalQueries: 4_200, blockedRatio: 0.1 })).toEqual({ queries: 4_200 });
    expect(metricsOf("sonarr", { upcoming: [] })).toBeNull();
    expect(metricsOf("qbittorrent", null)).toBeNull();
    expect(metricsOf("seerr", { pending: "3" })).toBeNull();
  });
});

// A lighter integration's fields (#844), each by its label.
describe("a lighter integration's readings", () => {
  const field = (label: string, number: number | null) => ({ label, value: number === null ? null : String(number), number });

  it("are every figure its definition reads, but those it didn't say", () => {
    const glances = { fields: [field("CPU", 12), field("Memory", 40.5), field("Load", 0.42), field("Fullest disk", null)] };
    expect(metricsOf("glances", glances)).toEqual({ cpu: 12, memory: 40.5, load: 0.42 });
    expect(metricsOf("glances", { fields: [field("CPU", null)] })).toBeNull();
  });

  // The deck adds them to the full ones' (TREND in CommandDeck.tsx).
  it("have the names the full integrations' speeds and streams have", () => {
    for (const type of ["transmission", "deluge"] as const) expect(metricsOf(type, { fields: [field("Down", 2_000_000), field("Up", 0)] })).toEqual({ down: 2_000_000, up: 0 });
    for (const type of ["sabnzbd", "nzbget"] as const) expect(metricsOf(type, { fields: [field("Down", 2_000_000)] })).toEqual({ down: 2_000_000 });
    expect(metricsOf("emby", { fields: [field("Streams", 3), field("Transcoding", 1)] })).toEqual({ streams: 3, transcoding: 1 });
  });

  it("each have a name of their own, in every definition", () => {
    for (const id of LITE_IDS) {
      const keys = LITE_CATALOG[id].fields.map((f) => fieldKey(f.label));
      expect(new Set(keys).size, id).toBe(keys.length);
      expect(keys.every((k) => /^[a-z0-9-]+$/.test(k)), id).toBe(true);
    }
  });
});

describe("recording and reading back", () => {
  it("keeps one reading a minute, the latest winning, and charts the hour with gaps", () => {
    recordSnapshot("qb", "qbittorrent", { downSpeed: 10, upSpeed: 1 }, T0 - 5 * MIN);
    recordSnapshot("qb", "qbittorrent", { downSpeed: 30, upSpeed: 3 }, T0 - 2 * MIN + 1_000);
    recordSnapshot("qb", "qbittorrent", { downSpeed: 50, upSpeed: 5 }, T0 - 2 * MIN + 40_000);
    // An older reading than the last is out of order and dropped.
    recordSnapshot("qb", "qbittorrent", { downSpeed: 99, upSpeed: 9 }, T0 - 10 * MIN);
    const h = historyOf("qb", "hour", T0);
    expect(h.at).toHaveLength(60);
    expect(h.at[59]).toBe(T0);
    expect(h.series.down.slice(-6)).toEqual([10, null, null, 50, null, null]);
    expect(h.series.up.filter((v) => v !== null)).toEqual([1, 5]);
    expect(historyOf("nobody", "hour", T0).series).toEqual({});
  });

  it("averages the day into 15-minute steps, up to its last reading, and lets readings past a day go", () => {
    recordSnapshot("tt", "tautulli", { streamCount: 1, transcodeCount: 0 }, T0 - 25 * 60 * MIN);
    recordSnapshot("tt", "tautulli", { streamCount: 6, transcodeCount: 0 }, T0 - 24 * MIN);
    recordSnapshot("tt", "tautulli", { streamCount: 7, transcodeCount: 1 }, T0 - 23 * MIN);
    recordSnapshot("tt", "tautulli", { streamCount: 2, transcodeCount: 0 }, T0 - 14 * MIN);
    recordSnapshot("tt", "tautulli", { streamCount: 4, transcodeCount: 1 }, T0 - 13 * MIN);
    const h = historyOf("tt", "day", T0);
    expect(h.at).toHaveLength(96);
    // The step so far isn't averaged (#1442): the figure over the chart says 4.
    expect(h.series.streams.filter((v) => v !== null)).toEqual([6.5, 4]);
    expect(h.series.transcodes.filter((v) => v !== null)).toEqual([0.5, 1]);
  });

  // #1444: two minutes at 100% were a day that peaked at 31%.
  it("has the day's highest readings beside its averages, and when they were", () => {
    for (let m = 40; m >= 0; m--) recordSnapshot("tower", "unraid", { load: { cpu: m === 30 || m === 31 ? 100 : 10, memory: 33 } }, T0 - m * MIN);
    const { series, peaks } = historyOf("tower", "day", T0);
    expect(Math.max(...series.cpu.filter((v) => v !== null))).toBeLessThan(0.3);
    expect(peaks).toEqual({ cpu: { at: T0 - 31 * MIN, value: 1 }, mem: { at: T0 - 40 * MIN, value: 0.33 } });
    expect(historyOf("tower", "hour", T0).peaks).toBeUndefined();
  });

  it("forgets the integrations that are gone", () => {
    recordSnapshot("a", "seerr", { pending: 1, processing: 0 }, T0);
    recordSnapshot("b", "seerr", { pending: 2, processing: 0 }, T0);
    forgetHistory((id) => id === "b");
    expect(historyOf("a", "hour", T0).series).toEqual({});
    expect(historyOf("b", "hour", T0).series.pending.at(-1)).toBe(2);
  });
});

// A card's small line (#1441).
// #1444: how busy a NAS is, and how warm its disks are.
describe("a NAS's own figures", () => {
  const disk = (id: string, temperature: number | null) => ({ id, name: id, temperature });
  const tower = (disks: unknown[], started = true) => ({ array: { started, usedRatio: started ? 0.72 : null }, containerTotals: { running: 8 }, disks, load: { cpu: 17.4321, memory: 33.3 } });

  it("are recorded beside the array's, each disk under a name that isn't its own", () => {
    const [warm, cool] = ["tower:WD_1", "tower:WD_2"].map(diskMetric);
    expect(metricsOf("unraid", tower([disk("tower:WD_1", 41), disk("tower:WD_2", 34)]))).toEqual({ used: 0.72, containers: 8, cpu: 0.174, mem: 0.333, [warm]: 41, [cool]: 34 });
    // One that's spun down gives none, and a stopped array has them all the same.
    expect(metricsOf("unraid", tower([disk("tower:WD_1", null), disk("tower:WD_2", 34)], false))).toEqual({ cpu: 0.174, mem: 0.333, [cool]: 34 });
    expect(warm).toMatch(/^disk-[0-9a-f]{8}$/);
    const nas = { pools: [], apps: [], figures: { load: 2.41, memory: { services: 0.2501, cache: 0.55 }, temperatures: { [warm]: 52 } } };
    expect(metricsOf("truenas", nas)).toEqual({ apps: 0, load: 2.41, services: 0.25, cache: 0.55, [warm]: 52 });
    expect(metricsOf("truenas", { ...nas, figures: { load: null, memory: null, temperatures: {} } })).toEqual({ apps: 0 });
  });

  it("are of the first 48 disks as it lists them, whichever of them are awake", () => {
    const many = (awake: (i: number) => boolean) => tower(Array.from({ length: 60 }, (_, i) => disk(`d${i}`, awake(i) ? 30 + (i % 9) : null)));
    const recorded = (data: unknown) => {
      recordSnapshot("tower", "unraid", data, T0);
      return Object.keys(historyOf("tower", "hour", T0).series).filter((k) => k.startsWith("disk-"));
    };
    expect(recorded(many(() => true))).toEqual(Array.from({ length: 48 }, (_, i) => diskMetric(`d${i}`)));
    expect(recorded(many((i) => i > 39))).toEqual(Array.from({ length: 8 }, (_, i) => diskMetric(`d${i + 40}`)));
  });

  // The file is written whole every five minutes.
  it("take a few KB of the file a disk, a third of a MB at the most", async () => {
    const day = (disks: number) => {
      resetHistory();
      for (let m = 24 * 60 - 1; m >= 0; m--) recordSnapshot("tower", "unraid", tower(Array.from({ length: disks }, (_, i) => disk(`d${i}`, 30 + ((i + m) % 25)))), Date.now() - m * MIN);
      return writeSpool().then(() => fs.statSync(path.join(dir, "monitor-history.json")).size);
    };
    const [none, eight, most] = [await day(0), await day(8), await day(64)];
    expect((eight - none) / 8).toBeLessThan(5 * 1024);
    expect(most).toBeLessThan(330 * 1024);
    // And come back from it, each to its own disk.
    const { series } = historyOf("tower", "hour");
    resetHistory();
    await loadHistory();
    expect(historyOf("tower", "hour").series).toEqual(series);
  });
});

describe("dayLine", () => {
  const cpu = (n: number | null) => ({ fields: [{ label: "CPU", value: n === null ? null : `${n}%`, number: n }] });
  const line = () => dayLine("g", "glances", "cpu", T0);

  it("is half an hour to a point, a gap held at the one before it, and ends at the last reading", () => {
    recordSnapshot("g", "glances", cpu(90), T0 - 25 * 60 * MIN);
    recordSnapshot("g", "glances", cpu(10), T0 - 120 * MIN);
    recordSnapshot("g", "glances", cpu(20), T0 - 100 * MIN);
    // Nothing for an hour, but for one that didn't say.
    recordSnapshot("g", "glances", cpu(null), T0 - 60 * MIN);
    recordSnapshot("g", "glances", cpu(90), T0 - 12 * MIN);
    recordSnapshot("g", "glances", cpu(40), T0 - 10 * MIN);
    expect(line()).toEqual({ values: [15, 15, 15, 40], hours: 2 });
  });

  it("is nothing until there's an hour of it, or for another kind under the same id", () => {
    expect(line()).toBeNull();
    recordSnapshot("g", "glances", cpu(10), T0 - 61 * MIN);
    recordSnapshot("g", "glances", cpu(10), T0 - 31 * MIN);
    expect(line()).toBeNull();
    recordSnapshot("g", "glances", cpu(10), T0 - 1 * MIN);
    expect(line()).toEqual({ values: [10, 10, 10], hours: 1 });
    expect(dayLine("g", "beszel", "cpu", T0)).toBeNull();
    expect(dayLine("g", "glances", "memory", T0)).toBeNull();
  });
});

describe("the spool", () => {
  it("writes the readings privately and reads them back after a restart", async () => {
    recordSnapshot("qb", "qbittorrent", { downSpeed: 10, upSpeed: 1 }, Date.now() - 3 * MIN);
    await writeSpool();
    const file = path.join(dir, "monitor-history.json");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    resetHistory();
    // A reading made before the spool is read is kept beside it.
    recordSnapshot("qb", "qbittorrent", { downSpeed: 20, upSpeed: 2 }, Date.now());
    await loadHistory();
    expect(historyOf("qb", "hour").series.down.filter((v) => v !== null)).toEqual([10, 20]);
  });

  it("names each metric once, not in every reading", async () => {
    const now = Date.now();
    recordSnapshot("pi", "pihole", { fields: [{ label: "Blocked", value: "18%", number: 18.123456789 }, { label: "Clients", value: null, number: null }] }, now - 2 * MIN);
    recordSnapshot("pi", "pihole", { fields: [{ label: "Blocked", value: "18%", number: 18 }, { label: "Clients", value: "9", number: 9 }] }, now);
    await writeSpool();
    const { version, series } = JSON.parse(fs.readFileSync(path.join(dir, "monitor-history.json"), "utf8"));
    expect(version).toBe(2);
    expect(series.pi).toMatchObject({ type: "pihole", metrics: ["blocked", "clients"] });
    expect(series.pi.readings.map((r: number[]) => r.slice(1))).toEqual([[18.1235, null], [18, 9]]);
    resetHistory();
    await loadHistory();
    const { blocked, clients } = historyOf("pi", "hour").series;
    expect(blocked.filter((v) => v !== null)).toEqual([18.1235, 18]);
    expect(clients.filter((v) => v !== null)).toEqual([9]);
  });

  it("reads the one 3.9 left, so an update keeps the day", async () => {
    const at = Date.now() - 3 * MIN;
    const readings = [{ at, values: { down: 10, up: 1 } }, { at, values: { down: "10" } }, { at }, null, [at, 5]];
    fs.writeFileSync(path.join(dir, "monitor-history.json"), JSON.stringify({ version: 1, series: { qb: { type: "qbittorrent", readings } } }));
    await loadHistory();
    expect(historyOf("qb", "hour").series.down.filter((v) => v !== null)).toEqual([10]);
  });

  it("starts empty from a missing, corrupt or foreign spool", async () => {
    await loadHistory();
    expect(historyOf("qb", "hour").series).toEqual({});
    for (const text of ["{nope", JSON.stringify({ version: 3, series: { qb: { type: "qbittorrent", readings: [] } } })]) {
      resetHistory();
      fs.writeFileSync(path.join(dir, "monitor-history.json"), text);
      await loadHistory();
      expect(historyOf("qb", "hour").series).toEqual({});
    }
  });
});
