import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import { metricsOf } from "@/lib/monitor-history";
import { MAX_FIGURES, RESPONSE_FIGURE, appInputSchema } from "@/lib/schema";
import { LITE_CATALOG } from "@/lib/services/catalog";
import { LITE_IDS, SERVICE_IDS, isLiteType, type ServiceId } from "@/lib/services/ids";
import { mapLiteSnapshot } from "@/lib/services/lite";
import { NOW, SNAPSHOTS } from "@/lib/testing/leak-snapshots";
import { DEFAULT_COUNT, blankFigures, figuresOf, readFigures as fill, seesFigure, shownKeys } from "./figures";
import { tileContent, type TileView } from "./glances";
import { amberCounts } from "./trouble";

const VIEWS: TileView[] = ["admin", "member", "playing", "health", "public"];
const entry = (type: ServiceId, data: unknown) =>
  ({ id: type, type, label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error: null, at: NOW }) as MonitorEntry;
const readFigures = (e: MonitorEntry, picked: string[] | undefined, view: TileView, now: number) => fill(e, blankFigures(e.type, shownKeys(e.type, picked), view, view !== "public"), now);
const checked = (type: (typeof LITE_IDS)[number]) =>
  mapLiteSnapshot(LITE_CATALOG[type], JSON.parse(readFileSync(path.join(process.cwd(), `lib/services/catalog/checked/${type}.json`), "utf8")).replies);

type Data = Record<string, never>;
const of = (type: ServiceId) => SNAPSHOTS[type] as Data;
const landedArr = (d: Data) =>
  ["error", "warning"].map((type) => ({ ...d, recent: ["imported", "imported", "grabbed"].map((event) => ({ title: "x", subtitle: "", event, at: NOW - 3600_000 })), health: [{ type, message: "x" }] }));
// What its page lists, and a card counts (#1486).
const BESIDE = { health: [], downloads: { total: 7, stuck: [{}, {}] }, missingCount: 42, leastFree: 5 * 1024 ** 3 };
// Each kind as it's read, and again as it is when what its tile leads with is
// something else, so that every figure has a tile that says it.
const READINGS = (type: ServiceId): unknown[] => {
  // A lighter one's problems take the place of its figures.
  if (isLiteType(type)) {
    const read = checked(type);
    // A rate has nothing to say on a first reading.
    const fields = read.fields.map((f, i) => (f.value === null ? { ...f, value: `${31 + i}%`, number: 31 + i } : f));
    return [read, { ...read, fields, trouble: [], playing: undefined }];
  }
  const d = of(type);
  const more: Partial<Record<ServiceId, () => unknown[]>> = {
    qbittorrent: () => [
      { ...d, counts: { total: 9, downloading: 0, seeding: 5, paused: 1, errored: 2, stalled: 3 }, errored: [], torrents: [] },
    ],
    docker: () => [{ ...d, totals: { running: 7, stopped: 0, unhealthy: 0, total: 7 } }],
    portainer: () => [
      { ...d, totals: { running: 7, stopped: 0, unhealthy: 0, total: 7 }, endpoints: [{}, {}] },
      { ...d, totals: { running: 7, stopped: 0, unhealthy: 2, total: 7 } },
    ],
    npm: () => [{ ...d, expired: 2 }],
    truenas: () => [{ ...d, alerts: [], apps: [{ name: "a", running: true, upgradeAvailable: true }] }],
    sonarr: () => [...landedArr(d), { ...d, ...BESIDE }],
    radarr: () => [...landedArr(d), { ...d, ...BESIDE }],
    seerr: () => [{ ...d, pending: 0 }],
    adguard: () => [{ ...d, avgProcessingMs: 12.4 }],
    unifi: () => [{ ...d, devices: { online: 4, disconnected: 0, pending: 0 }, internet: { ...(d.internet as object), downRate: 5_000_000, upRate: 300_000 } }],
    homeassistant: () => [{ ...d, repairCounts: { red: 0, amber: 0 }, repairs: [], notifications: [], notificationCount: 0, integrations: { total: 20, failed: 0, retrying: 0, unloadFailed: 0, troubled: [] }, entities: { total: 120, unavailable: 3, unknown: 0 } },
      { ...d, repairCounts: { red: 0, amber: 0 }, repairs: [], notifications: [], notificationCount: 0, updateCount: 0, lowBatteries: 4, integrations: { total: 20, failed: 0, retrying: 0, unloadFailed: 0, troubled: [] } }],
    unraid: () => [{ ...d, notifications: { unread: { alert: 0, warning: 0, info: 0, total: 0 }, notices: [], complete: true }, parity: { running: false, paused: false, operation: "check", progress: null }, disks: [] }],
    proxmox: () => [{ ...d, cluster: { name: "", quorate: true, standalone: false, local: "" }, haErrors: [], storages: [], backups: [], backupsCut: [], nodes: [(d.nodes as unknown[])[0]] }],
  };
  return [d, ...(more[type]?.() ?? [])];
};

// Everything a tile says to a viewer, as one run of words: their own, with
// why a member's is amber, and what those below them on the ladder read,
// which is theirs too. Then the numbers its bar is drawn from, and for the
// admin what the integration's page charts.
const BELOW: Record<TileView, TileView[]> = { admin: ["member", "public"], member: ["public"], playing: ["public"], health: ["public"], public: [] };
function said(type: ServiceId, data: unknown, view: TileView): (value: string) => boolean {
  const e = entry(type, data);
  const tiles = [view, ...BELOW[view]].map((v) => tileContent(e, NOW, v));
  const why = view === "public" || view === "playing" ? null : amberCounts(e, NOW);
  const words = [why ?? "", ...tiles.flatMap((t) => [`${t.center} ${t.caption}`, ...t.lines, t.arc ?? "", t.counts ?? "", t.wrong ?? ""])].join(" ⋅ ");
  const drawn = tiles.flatMap((t) => (t.visual?.kind === "segments" ? t.visual.parts.map((p) => p.value) : []));
  const { downloads, missingCount = 0, leastFree = 0 } = data as Partial<typeof BESIDE>;
  const listed = [downloads?.total ?? 0, missingCount, leastFree / 1024];
  const charted = view === "admin" ? [...Object.values(metricsOf(type, data) ?? {}), ...listed] : [];
  const has = (v: string) => new RegExp(`(^|[^\\w./])${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w.%/])`).test(words);
  return (value) => {
    if (has(value) || has(value.replace("/", " of ")) || has(`${value}/${value}`) || has(value.replace(/\/s$/, "")) || has(value.replace(/ ago$/, ""))) return true;
    if (value === "0" && /\bNone \w/.test(words)) return true;
    if (value === "Up" || value === "Down") return /tunnel|VPN/.test(words);
    if (drawn.some((n) => String(n) === value)) return true;
    // A speed or a share, as the reading behind the chart.
    return charted.some((n) => [n, n * 100, n / 1024, n / 1024 ** 2, n / 1000].some((x) => Math.abs(x - Number.parseFloat(value)) < 0.51));
  };
}

describe("an app's figures", () => {
  it("are up to four of the kind's own, each named once", () => {
    for (const type of SERVICE_IDS) {
      const list = figuresOf(type);
      expect(list.length, type).toBeGreaterThan(0);
      expect(new Set(list.map((f) => f.key)).size, type).toBe(list.length);
      expect(new Set(list.map((f) => f.short)).size, type).toBe(list.length);
      for (const f of list) {
        expect(f.key, type).not.toBe(RESPONSE_FIGURE);
        // One a config can hold.
        expect(appInputSchema.safeParse({ name: "x", url: "http://x", figures: [f.key] }).success, `${type} ${f.key}`).toBe(true);
        // What fits under a figure on a phone, two across.
        expect(f.short.length, `${type}: ${f.short}`).toBeLessThanOrEqual(12);
      }
    }
    expect(DEFAULT_COUNT).toBeLessThanOrEqual(MAX_FIGURES);
  });

  // The point of the one list: a card and a tile never disagree, and nobody
  // reads on a card what their tile wouldn't tell them.
  it.each(SERVICE_IDS)("%s: each is in the tile of everyone who gets it", (type) => {
    for (const view of VIEWS) {
      for (const f of figuresOf(type).filter((x) => seesFigure(x, view))) {
        const found = READINGS(type).some((data) => {
          const [shown] = readFigures(entry(type, data), [f.key], view, NOW);
          return shown.value !== null && said(type, data, view)(shown.value);
        });
        expect(found, `${type}'s ${f.key}, as ${view}`).toBe(true);
      }
    }
  });

  it.each(SERVICE_IDS)("%s: no figure is a name", (type) => {
    for (const data of READINGS(type)) expect(JSON.stringify(readFigures(entry(type, data), figuresOf(type).map((f) => f.key), "admin", NOW))).not.toContain("LEAK");
  });

  it("leave out what a viewer may not see, with no sign of it", () => {
    const keys = ["guests", "cpu", "nodes", "memory"];
    const read = (view: TileView) => readFigures(entry("proxmox", SNAPSHOTS.proxmox), keys, view, NOW).map((f) => f.key);
    expect(read("admin")).toEqual(keys);
    for (const view of ["member", "health", "playing", "public"] as const) expect(read(view)).toEqual(["guests", "nodes"]);
    // An *arr's health is for those with Health.
    const arr = (view: TileView) => readFigures(entry("sonarr", SNAPSHOTS.sonarr), ["grabbed", "errors"], view, NOW);
    expect(arr("health")).toEqual([{ key: "grabbed", label: "grabbed", value: "1" }, { key: "errors", label: "error", value: "1", wrong: true }]);
    expect(arr("member")).toEqual(arr("health"));
    expect(arr("public")).toEqual([{ key: "grabbed", label: "grabbed", value: "1" }]);
    expect(arr("playing")).toEqual(arr("public"));
  });

  it("are the kind's own first few until some are picked, and keep the picked order", () => {
    expect(shownKeys("plex", undefined)).toEqual(["streams", "transcoding"]);
    expect(shownKeys("adguard", [])).toEqual(["blocked", "queries", "average"]);
    expect(shownKeys("adguard", ["queries", "blocked"])).toEqual(["queries", "blocked"]);
    // Left from another kind.
    expect(shownKeys("plex", ["blocked"])).toEqual(["streams", "transcoding"]);
    // The app's own time goes with any of them, or alone.
    expect(shownKeys("plex", ["streams", RESPONSE_FIGURE])).toEqual(["streams", RESPONSE_FIGURE]);
    expect(shownKeys("plex", [RESPONSE_FIGURE])).toEqual([RESPONSE_FIGURE]);
    expect(shownKeys(null, ["streams", RESPONSE_FIGURE])).toEqual([RESPONSE_FIGURE]);
    expect(shownKeys(null, undefined)).toEqual([]);
  });

  it("say nothing of what wasn't read, rather than none", () => {
    const read = (data: unknown, type: ServiceId, key: string) => readFigures(entry(type, data), [key], "admin", NOW)[0].value;
    expect(read({ ...of("sonarr"), unread: ["history", "health"] }, "sonarr", "imported")).toBeNull();
    expect(read({ ...of("sonarr"), unread: ["history", "health"] }, "sonarr", "errors")).toBeNull();
    expect(read({ ...of("sonarr"), upcoming: [], unread: ["calendar"] }, "sonarr", "upcoming")).toBeNull();
    expect(read({ ...of("sonarr"), coming: 20 }, "sonarr", "upcoming")).toBe("20");
    expect(read({ ...of("truenas"), apps: [], unread: ["apps"] }, "truenas", "apps")).toBeNull();
    expect(read({ ...of("homeassistant"), held: "starting", entities: { total: 0, unavailable: 0, unknown: 0 } }, "homeassistant", "entities")).toBeNull();
    expect(read({ ...of("proxmox"), unread: ["guests"] }, "proxmox", "guests")).toBeNull();
  });

  it("count one as one", () => {
    const one = (view: TileView) => readFigures(entry("jellyfin", { ...of("jellyfin"), streamCount: 1, transcodeCount: 0 }), undefined, view, NOW);
    expect(one("public")).toEqual([{ key: "streams", label: "stream", value: "1" }, { key: "transcoding", label: "transcoding", value: "0" }]);
  });
});
