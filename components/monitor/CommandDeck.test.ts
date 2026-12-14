import { describe, it, expect } from "vitest";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import { deckTrouble, listedProblems, needFixing, vitalsOf } from "./CommandDeck";
import { shadowedTautullis } from "@/lib/streams";
import { STREAMS_PATH } from "@/lib/admin-nav";
import { LITE_CATALOG } from "@/lib/services/catalog";
import type { LiteSnapshot } from "@/lib/services/registry";

// The Integrations page's Streams total (#545, #664): Plex's streams, read
// directly or through Tautulli, and Jellyfin's, a server counted once.
const status = { configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: 1 };
const media = (streamCount: number, transcodeCount: number) => ({ version: "", streamCount, transcodeCount, sessions: [] });
const plex = (id: string, server: string, streams: number): MonitorEntry => ({ id, type: "plex", label: id, ...status, data: { ...media(streams, 1), server } });
const tautulli = (id: string, server: string | undefined, streams: number): MonitorEntry => ({
  id,
  type: "tautulli",
  label: id,
  ...status,
  data: { streamCount: streams, transcodeCount: 0, totalBandwidthKbps: null, sessions: [], ...(server ? { server } : {}) },
});
const jellyfin = (id: string, streams: number): MonitorEntry => ({ id, type: "jellyfin", label: id, ...status, data: media(streams, 0) });
const streams = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Streams");

describe("the Streams total", () => {
  it("counts a server Plex and a Tautulli both watch once, by Plex", () => {
    const snapshot = [plex("plex", "abc", 3), tautulli("tautulli", "abc", 3), jellyfin("jellyfin", 2)];
    expect(shadowedTautullis(snapshot)).toEqual(new Set(["tautulli"]));
    // Opening every stream together (#721).
    expect(streams(snapshot)).toMatchObject({ value: "5", sub: "1 transcoding", href: STREAMS_PATH });
  });

  it("counts a Tautulli watching another server, or one that didn't say which", () => {
    expect(streams([plex("plex", "abc", 3), tautulli("t2", "xyz", 2)])?.value).toBe("5");
    expect(streams([plex("plex", "abc", 3), tautulli("t3", undefined, 2)])?.value).toBe("5");
    expect(streams([tautulli("t4", "abc", 2)])?.value).toBe("2");
  });

  it("isn't there with nothing to count", () => {
    expect(streams([])).toBeUndefined();
  });
});

// #722: an errored torrent never reached the deck's Problems.
describe("the deck's problems", () => {
  const qbit = (errored: { hash: string; name: string }[]): MonitorEntry => ({
    id: "qbittorrent",
    type: "qbittorrent",
    label: "Downloads",
    ...status,
    data: {
      downSpeed: 0,
      upSpeed: 0,
      counts: { total: 4, downloading: 1, seeding: 1, paused: 0, errored: errored.length, stalled: 0 },
      torrents: [],
      stalled: [],
      errored,
      external: null,
    },
  });

  it("lists a client's errored torrents, as a warning", () => {
    const one = deckTrouble([qbit([{ hash: "h1", name: "Debian 13" }])]);
    expect(one.degraded).toBe(true);
    expect(one.attention).toBe(false);
    expect(one.problems).toEqual([
      { tone: "warn", message: "A torrent errored: Debian 13", source: "Downloads", href: expect.stringContaining("qbittorrent") },
    ]);
    const three = deckTrouble([qbit(["a", "b", "c"].map((n, i) => ({ hash: `h${i}`, name: n })))]);
    expect(three.problems[0].message).toBe("3 torrents errored: a, b and 1 more");
  });

  it("has nothing to say about a client with none", () => {
    expect(deckTrouble([qbit([])])).toMatchObject({ degraded: false, attention: false, problems: [] });
  });
});

// #743: the ring went red for a tile's own trouble while the list left it
// out and the verdict said "All systems normal".
describe("the deck's red tiles", () => {
  const adguard = (on: boolean): MonitorEntry =>
    ({
      id: "adguard",
      type: "adguard",
      label: "AdGuard Home",
      ...status,
      data: {
        protectionEnabled: on,
        totalQueries: 100,
        blocked: 10,
        blockedRatio: 0.1,
        avgProcessingMs: 2,
        windowLabel: null,
        series: [],
        blockedSeries: [],
        topBlocked: [],
        topQueried: [],
        topClients: [],
        safeBrowsing: 0,
        parental: 0,
        filters: null,
      },
    }) as MonitorEntry;
  const npm = (expired: number, offline: number): MonitorEntry => ({
    id: "npm",
    type: "npm",
    label: "Proxy",
    ...status,
    data: { hosts: 5, enabled: 5, offline, certificates: 5, expiring: 0, expired, soonest: null },
  });
  const portainer = (unhealthy: number): MonitorEntry =>
    ({
      id: "portainer",
      type: "portainer",
      label: "Portainer",
      ...status,
      data: { totals: { running: 9, stopped: 0, unhealthy, total: 9 }, endpoints: [], containers: [] },
    }) as unknown as MonitorEntry;

  it("lists what turned a tile red, in its own words, and says Attention needed", () => {
    const t = deckTrouble([adguard(false), npm(2, 1), portainer(1)]);
    expect(t.attention).toBe(true);
    expect(t.counts.tile).toBe(3);
    expect(t.fixing).toEqual(["AdGuard Home", "Proxy", "Portainer"]);
    expect(t.problems.map((p) => [p.tone, p.source, p.message])).toEqual([
      ["down", "AdGuard Home", "Protection is off, so nothing is being blocked"],
      ["down", "Proxy", "2 certificates have expired, and a proxy host is offline"],
      ["down", "Portainer", "A container is unhealthy"],
    ]);
  });

  // #1072: "3 problems" named nothing.
  it("says whose tiles need fixing, the first few by name", () => {
    expect(needFixing([])).toBeNull();
    expect(needFixing(["Prowlarr"])).toBe("Prowlarr needs fixing");
    expect(needFixing(["Prowlarr", "Scrutiny"])).toBe("Prowlarr and Scrutiny need fixing");
    expect(needFixing(["Prowlarr", "Scrutiny", "Deluge"])).toBe("Prowlarr, Scrutiny and Deluge need fixing");
    expect(needFixing(["Prowlarr", "Scrutiny", "Deluge", "Proxy"])).toBe("Prowlarr, Scrutiny and 2 more need fixing");
  });

  it("has nothing to say of a tile that isn't red", () => {
    expect(deckTrouble([adguard(true), npm(0, 0), portainer(0)])).toMatchObject({ attention: false, problems: [] });
  });

  it("puts red before amber, so the few it shows are the worst", () => {
    const truenas = {
      id: "truenas",
      type: "truenas",
      label: "TrueNAS",
      ...status,
      data: { pools: [], alerts: [{ level: "warning", message: "Space usage for pool backup is 91%." }], apps: [], system: null },
    } as unknown as MonitorEntry;
    const t = deckTrouble([truenas, portainer(1)]);
    expect(t.problems.map((p) => [p.tone, p.source])).toEqual([
      ["down", "Portainer"],
      ["warn", "TrueNAS"],
    ]);
  });

  it("names an integration out of reach once, as out of reach", () => {
    const off = { ...adguard(false), data: null, error: "fetch failed: ECONNREFUSED" } as MonitorEntry;
    const t = deckTrouble([off]);
    expect(t.problems).toHaveLength(1);
    expect(t.problems[0].message).toMatch(/ECONNREFUSED$/);
  });
});

// #804: an *arr that can't fetch read "1 warning" in grey, and the list
// folded it into "and 12 more" behind the red.
describe("the deck's amber", () => {
  const sonarr = (id: string, message: string): MonitorEntry =>
    ({
      id,
      type: "sonarr",
      label: id,
      ...status,
      data: { upcoming: [], recent: [], health: [{ type: "warning", message }] },
    }) as unknown as MonitorEntry;

  it("is running degraded for an indexer that's unavailable, and lists it", () => {
    const t = deckTrouble([sonarr("Sonarr", "Indexer Nyaa is unavailable due to failures for more than 6 hours")]);
    expect(t).toMatchObject({ attention: false, degraded: true });
    expect(t.problems.map((p) => [p.tone, p.source])).toEqual([["warn", "Sonarr"]]);
    expect(deckTrouble([sonarr("Sonarr", "New update is available")])).toMatchObject({ degraded: false, problems: [] });
  });

  it("doesn't list a red integration's amber: it's red, and says why", () => {
    const both = {
      ...sonarr("Radarr", "Missing root folder: /movies"),
      data: {
        upcoming: [],
        recent: [],
        health: [
          { type: "error", message: "All download clients are unavailable due to failures" },
          { type: "warning", message: "Missing root folder: /movies" },
        ],
      },
    } as unknown as MonitorEntry;
    const t = deckTrouble([both]);
    expect(t.attention).toBe(true);
    expect(t.problems.every((p) => p.tone === "down")).toBe(true);
  });

  it("shows what's worth a look under the red, and only once every red one is shown", () => {
    const red = (n: number) => ({ tone: "down" as const, message: `Red ${n}`, source: `R${n}`, href: "/r" });
    const amber = (n: number) => ({ tone: "warn" as const, message: `Amber ${n}`, source: `A${n}`, href: "/a" });
    const many = listedProblems([...[1, 2, 3, 4, 5, 6, 7].map(red), ...[1, 2, 3, 4].map(amber)]);
    expect(many.shown.map((p) => p.message)).toEqual(["Red 1", "Red 2", "Red 3", "Red 4", "Red 5"]);
    expect(many.rest.map((p) => p.source)).toEqual(["R6", "R7", "A1", "A2", "A3", "A4"]);
    // Five red: all shown, and three amber under them.
    expect(listedProblems([...[1, 2, 3, 4, 5].map(red), ...[1, 2, 3, 4].map(amber)]).shown.map((p) => p.message)).toEqual([
      "Red 1",
      "Red 2",
      "Red 3",
      "Red 4",
      "Red 5",
      "Amber 1",
      "Amber 2",
      "Amber 3",
    ]);
    // With little or nothing red, the five as before.
    expect(listedProblems([...[1, 2, 3, 4, 5, 6].map(amber)]).shown).toHaveLength(5);
    expect(listedProblems([red(1), ...[1, 2, 3, 4, 5, 6].map(amber)]).shown.map((p) => p.message)).toEqual([
      "Red 1",
      "Amber 1",
      "Amber 2",
      "Amber 3",
      "Amber 4",
    ]);
  });
});

// #723: the deck's Network vital, past the devices allowed offline.
describe("the Network vital", () => {
  const unifi = (disconnected: number, allowed: number): MonitorEntry => ({
    id: "unifi",
    type: "unifi",
    label: "UniFi",
    ...status,
    data: {
      internet: { up: true, isp: null, wanIp: null, latencyMs: null, downRate: null, upRate: null },
      clients: { total: 20, wireless: 15, wired: 5, guests: 0 },
      devices: { online: 10, disconnected, pending: 0, allowed },
      issues: [],
    },
  });
  const network = (e: MonitorEntry) => vitalsOf([e], 0).find((v) => v.label === "Network");

  it("warns only past the devices allowed offline", () => {
    expect(network(unifi(2, 0))).toMatchObject({ sub: "2 devices down", tone: "warn" });
    expect(network(unifi(2, 2))).toMatchObject({ sub: "Internet up", tone: undefined });
  });
});

// #916: the totals left the lighter integrations out: DNS queries was
// AdGuard's alone, Downloads qBittorrent's.
describe("the totals with the lighter integrations", () => {
  // A lighter integration's reading, its fields by the labels its
  // definition gives them.
  const lite = (type: "pihole" | "transmission" | "deluge", fields: Record<string, number>, trouble: string[] = []): MonitorEntry => {
    const labels = LITE_CATALOG[type].fields.map((f) => f.label);
    for (const label of Object.keys(fields)) expect(labels).toContain(label);
    const data: LiteSnapshot = {
      fields: labels.map((label) => ({ label, value: label in fields ? String(fields[label]) : null, number: fields[label] ?? null })),
      share: null,
      trouble: trouble.map((text, rule) => ({ rule, text })),
    };
    return { id: type, type, label: type, ...status, data } as MonitorEntry;
  };
  const adguard = (totalQueries: number, blockedRatio: number, on = true): MonitorEntry =>
    ({
      id: "adguard",
      type: "adguard",
      label: "AdGuard Home",
      ...status,
      data: { protectionEnabled: on, totalQueries, blocked: 0, blockedRatio, avgProcessingMs: null, windowLabel: null, series: [], blockedSeries: [], topBlocked: [], topQueried: [], topClients: [], safeBrowsing: 0, parental: 0, filters: null },
    }) as MonitorEntry;
  const qbit = (down: number, up: number, downloading: number): MonitorEntry => ({
    id: "qbittorrent",
    type: "qbittorrent",
    label: "qBittorrent",
    ...status,
    data: {
      downSpeed: down,
      upSpeed: up,
      counts: { total: 4, downloading, seeding: 1, paused: 0, errored: 0, stalled: 0 },
      torrents: [],
      stalled: [],
      errored: [],
      external: null,
    },
  });
  const vital = (snapshot: MonitorSnapshot, label: string) => vitalsOf(snapshot, 0, { qbittorrent: [1, 2] }).find((v) => v.label === label);

  it("counts Pi-hole's queries with AdGuard's, and what each blocked", () => {
    // 1,000 at 10% and 3,000 at 30%: 1,000 of 4,000 blocked.
    expect(vital([adguard(1000, 0.1), lite("pihole", { "Queries today": 3000, Blocked: 30 })], "DNS queries")).toMatchObject({
      value: "4000",
      sub: "25% blocked",
      // Both, not AdGuard's page alone (#797).
      sums: ["adguard", "pihole"],
    });
  });

  // #797's review: two Pi-holes, one not saying its queries, and an
  // AdGuard read "DNS queries 3" over the two it added up.
  it("opens the cards of the ones it adds up, not every one of their kinds", () => {
    const main = { ...lite("pihole", { "Queries today": 3000, Blocked: 30 }), id: "pihole-main" } as MonitorEntry;
    const quiet = { ...lite("pihole", {}), id: "pihole-garage" } as MonitorEntry;
    expect(vital([adguard(1000, 0.1), main, quiet], "DNS queries")).toMatchObject({ value: "4000", sums: ["adguard", "pihole-main"] });
  });

  it("shows DNS queries for a Pi-hole alone, and says when its blocking is off", () => {
    expect(vital([lite("pihole", { "Queries today": 500, Blocked: 12 })], "DNS queries")).toMatchObject({
      value: "500",
      sub: "12% blocked",
      href: "/admin/integrations/pihole",
      // Its address is Pi-hole's own: a tab of its own, as its card's Open
      // (the try-out of #797).
      newTab: true,
    });
    expect(vital([lite("pihole", { "Queries today": 500, Blocked: 0 }, ["Blocking is off"])], "DNS queries")).toMatchObject({ sub: "Protection off", tone: "down" });
  });

  it("adds Transmission's and Deluge's speeds to qBittorrent's", () => {
    const deluge = lite("deluge", { Down: 2_000_000, Up: 500_000, Downloading: 2 });
    const both = vital([qbit(1_000_000, 500_000, 1), deluge], "Downloads");
    expect(both).toMatchObject({ value: `↓ ${vital([qbit(3_000_000, 0, 0)], "Downloads")!.value.slice(2)}`, sums: ["qbittorrent", "deluge"] });
    expect(both!.sub).toMatch(/ · 3 downloading$/);
    // Its trend is qBittorrent's alone, which would end somewhere else.
    expect(both!.trend).toBeUndefined();
    expect(vital([qbit(1, 1, 1)], "Downloads")!.trend).toEqual([1, 2]);
  });

  it("leaves the count out with a Transmission, which counts seeding as active", () => {
    const sub = vital([qbit(1_000_000, 0, 1), lite("transmission", { Down: 1_000_000, Up: 0, Active: 5 })], "Downloads")!.sub;
    expect(sub).not.toContain("downloading");
    expect(vital([lite("deluge", { Down: 0, Up: 0, Downloading: 0 })], "Downloads")).toMatchObject({ href: "/admin/integrations/deluge", newTab: true });
  });
});

// #797: Library added up every Sonarr and Radarr and opened the first, whose
// page said a part of it.
describe("where a total leads", () => {
  const arr = (id: string, type: "sonarr" | "radarr"): MonitorEntry =>
    ({ id, type, label: id, ...status, data: { upcoming: [], recent: [], health: [] } }) as unknown as MonitorEntry;
  const library = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Library");

  it("opens the page of the one it reads", () => {
    expect(library([arr("sonarr", "sonarr")])).toMatchObject({ href: "/admin/integrations/sonarr" });
    expect(library([arr("sonarr", "sonarr")])!.sums).toBeUndefined();
    // A page of CtrlCenter's own, in the same tab.
    expect(library([arr("sonarr", "sonarr")])!.newTab).toBeUndefined();
    // One answering, one not: it reads the one.
    expect(library([arr("sonarr", "sonarr"), { ...arr("radarr", "radarr"), data: null, error: "Couldn't connect" } as MonitorEntry])).toMatchObject({
      href: "/admin/integrations/sonarr",
    });
  });

  it("says the ones it adds up, two or more of them, rather than the first's page", () => {
    expect(library([arr("sonarr", "sonarr"), arr("sonarr-4k", "sonarr"), arr("radarr", "radarr")])).toMatchObject({
      href: "/admin/integrations",
      sums: ["sonarr", "sonarr-4k", "radarr"],
    });
    // One not answering, or turned off, isn't among them (#797's review).
    const off = { ...arr("sonarr-old", "sonarr"), data: null, enabled: false } as MonitorEntry;
    expect(library([arr("sonarr", "sonarr"), off, arr("radarr", "radarr")])!.sums).toEqual(["sonarr", "radarr"]);
  });
});
