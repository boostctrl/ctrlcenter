import { describe, it, expect } from "vitest";
import type { MonitorEntry, MonitorSnapshot } from "@/lib/monitor";
import { deckTrouble, listedProblems, needFixing, trendSaid, vitalColumns, vitalsOf } from "./CommandDeck";
import { countedElsewhere } from "@/lib/streams";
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
const jellyfin = (id: string, streams: number, server = ""): MonitorEntry => ({ id, type: "jellyfin", label: id, ...status, data: { ...media(streams, 0), server } });
const emby = (id: string, count: number, server?: string): MonitorEntry =>
  ({
    id,
    type: "emby",
    label: id,
    ...status,
    data: { fields: [{ label: "Streams", value: String(count), number: count }], share: null, trouble: [], ...(server ? { server } : {}) },
  }) as unknown as MonitorEntry;
const streams = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Streams");

// #1482: a screen reader heard nothing of a total's line.
describe("a total's line in words", () => {
  it("says where it's gone, and since when", () => {
    const hour = (first: number, last: number) => [first, ...Array.from({ length: 58 }, () => 3), last];
    expect(trendSaid(hour(0, 5e6))).toBe("up from an hour ago");
    expect(trendSaid(hour(5e6, 0))).toBe("down from an hour ago");
    expect(trendSaid(hour(100, 103))).toBe("about as an hour ago");
    expect(trendSaid([0, 0])).toBe("about as 1 minute ago");
    expect(trendSaid([1, 2, 3])).toBe("up from 2 minutes ago");
  });
});

describe("the Streams total", () => {
  it("counts a server Plex and a Tautulli both watch once, by Plex", () => {
    const snapshot = [plex("plex", "abc", 3), tautulli("tautulli", "abc", 3), jellyfin("jellyfin", 2)];
    expect(countedElsewhere(snapshot)).toEqual(new Map([["tautulli", "plex"]]));
    // Opening every stream together (#721).
    expect(streams(snapshot)).toMatchObject({ value: "5", sub: "1 transcoding", href: STREAMS_PATH });
  });

  it("counts a Tautulli watching another server, or one that didn't say which", () => {
    expect(streams([plex("plex", "abc", 3), tautulli("t2", "xyz", 2)])?.value).toBe("5");
    expect(streams([plex("plex", "abc", 3), tautulli("t3", undefined, 2)])?.value).toBe("5");
    expect(streams([tautulli("t4", "abc", 2)])?.value).toBe("2");
  });

  // #1357: two Embys, or two Jellyfins, on one server each counted it.
  it("counts a server once however many integrations read it, by one that answers", () => {
    expect(streams([jellyfin("j", 2, "abc"), jellyfin("k", 2, "abc"), jellyfin("other", 1, "def")])?.value).toBe("3");
    expect(streams([emby("e", 2, "abc"), emby("f", 2, "abc"), emby("g", 1)])?.value).toBe("3");
    expect(streams([plex("p", "abc", 3), plex("q", "abc", 3)])?.value).toBe("3");
    // An id is its own kind of server's.
    expect(streams([jellyfin("j", 2, "abc"), emby("e", 2, "abc")])?.value).toBe("4");
    // Two that don't say aren't taken for one.
    expect(streams([jellyfin("j", 2), jellyfin("k", 2)])?.value).toBe("4");
    // The first isn't answering, so the second counts it, and it isn't missed.
    const down = { ...jellyfin("j", 2, "abc"), error: "Timed out" } as MonitorEntry;
    expect(streams([down, jellyfin("k", 1, "abc")])).toMatchObject({ value: "1", sub: "All direct" });
  });

  // #1482, #1495: Emby and Jellyfin don't always send how a stream plays.
  it("doesn't call them all direct when one doesn't say", () => {
    const quiet = { ...emby("e", 2), data: { ...emby("e", 2).data, unsaid: 1 } } as MonitorEntry;
    expect(streams([emby("e", 2)])?.sub).toBe("All direct");
    expect(streams([quiet])).toMatchObject({ value: "2", sub: "Playing now" });
    expect(streams([quiet, plex("p", "abc", 3)])?.sub).toBe("1 transcoding");
    const j = { ...jellyfin("j", 2), data: { ...jellyfin("j", 2).data, unsaid: 1 } } as MonitorEntry;
    expect(streams([j])).toMatchObject({ value: "2", sub: "Playing now" });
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
      counts: { total: 4, downloading: 1, seeding: 1, paused: 0, errored: errored.length, stalled: 0, active: 2 },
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

  // #1136: Scrutiny's failing drive was in "and 14 more", under the ones
  // that couldn't be reached.
  it("puts a failing drive and a critical alert ahead of one out of reach", () => {
    const off = { ...npm(0, 0), data: null, error: "Couldn't connect" } as MonitorEntry;
    const tripped = (type: "scrutiny" | "prometheus", rule: number) => {
      const { says, pressing } = LITE_CATALOG[type].health[rule];
      const trouble = [{ rule, text: says, ...(pressing ? { pressing: true } : {}) }];
      return { id: type, type, label: type, ...status, data: { fields: [], share: null, trouble } } as unknown as MonitorEntry;
    };
    const critical = LITE_CATALOG.prometheus.health.findIndex((h) => h.says.includes("critical"));
    const t = deckTrouble([portainer(1), off, tripped("prometheus", critical), tripped("scrutiny", 0)]);
    expect(t.problems.map((p) => p.source)).toEqual(["prometheus", "scrutiny", "Proxy", "Portainer"]);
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
  const lite = (type: "pihole" | "transmission" | "deluge" | "technitium" | "sabnzbd" | "nzbget", fields: Record<string, number>, trouble: string[] = []): MonitorEntry => {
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
      counts: { total: 4, downloading, seeding: 1, paused: 0, errored: 0, stalled: 0, active: 0 },
      torrents: [],
      stalled: [],
      errored: [],
      external: null,
    },
  });
  const vital = (snapshot: MonitorSnapshot, label: string) => vitalsOf(snapshot, 0, { qbittorrent: [1, 2] }).find((v) => v.label === label);

  it("counts Pi-hole's queries with AdGuard's, and what each blocked", () => {
    // 1,000 at 10% and 3,000 at 30%: 1,000 of 4,000 blocked.
    expect(vital([adguard(1000, 0.1), lite("pihole", { "Queries in 24 hours": 3000, Blocked: 30 })], "DNS queries")).toMatchObject({
      value: "4000",
      // Both count their last 24 hours (#1136).
      sub: "25% blocked\u00a0· last 24 hours",
      // Both, not AdGuard's page alone (#797).
      sums: ["adguard", "pihole"],
    });
  });

  // #797's review: two Pi-holes, one not saying its queries, and an
  // AdGuard read "DNS queries 3" over the two it added up.
  it("opens the cards of the ones it adds up, not every one of their kinds", () => {
    const main = { ...lite("pihole", { "Queries in 24 hours": 3000, Blocked: 30 }), id: "pihole-main" } as MonitorEntry;
    const quiet = { ...lite("pihole", {}), id: "pihole-garage" } as MonitorEntry;
    expect(vital([adguard(1000, 0.1), main, quiet], "DNS queries")).toMatchObject({ value: "4000", sums: ["adguard", "pihole-main"] });
  });

  // #1441: as its other totals have one.
  it("draws DNS queries' last hour", () => {
    const line = [2900, 2950, 3000];
    const entries = [lite("pihole", { "Queries in 24 hours": 3000, Blocked: 30 })];
    expect(vitalsOf(entries, 0, { adguard: line }).find((v) => v.label === "DNS queries")?.trend).toBe(line);
  });
  it("shows DNS queries for a Pi-hole alone, and says when its blocking is off", () => {
    expect(vital([lite("pihole", { "Queries in 24 hours": 500, Blocked: 12 })], "DNS queries")).toMatchObject({
      value: "500",
      sub: "12% blocked\u00a0· last 24 hours",
      href: "/admin/integrations/pihole",
    });
    expect(vital([lite("pihole", { "Queries in 24 hours": 500, Blocked: 0 }, ["Blocking is off"])], "DNS queries")).toMatchObject({ sub: "Protection off", tone: "down" });
  });

  // One of two off read "Protection off" for both, the share blocked gone.
  it("says which one isn't blocking, where the others are", () => {
    const at = (name: string, trouble: string[] = []) => ({ ...lite("pihole", { "Queries in 24 hours": 1000, Blocked: 20 }, trouble), id: name, label: name }) as MonitorEntry;
    expect(vital([at("Upstairs"), at("Attic", ["Blocking is off"])], "DNS queries")).toMatchObject({
      value: "2000",
      sub: "Attic isn't blocking. 20% blocked",
      tone: "down",
    });
    expect(vital([at("Upstairs"), at("Attic", ["Blocking is off"]), at("Shed", ["Blocking is off"])], "DNS queries")!.sub).toBe("2 aren't blocking. 20% blocked");
    expect(vital([at("Attic", ["Blocking is off"]), at("Shed", ["Blocking is off"])], "DNS queries")!.sub).toBe("Protection off");
  });

  // #1441: the last figures of one that had stopped were added in, with no
  // word of it, under a line that had dropped.
  it("counts the DNS servers that answered, and says how many didn't", () => {
    const at = (name: string, over: object = {}) => ({ ...lite("pihole", { "Queries in 24 hours": 1000, Blocked: 20 }), id: name, label: name, ...over }) as MonitorEntry;
    const stale = { error: "Timed out" };
    const down = { data: null, error: "Timed out" };
    expect(vital([at("Upstairs"), at("Attic", stale)], "DNS queries")).toMatchObject({ value: "1000", sub: "20% blocked · 1 not answering", href: "/admin/integrations/Upstairs" });
    expect(vital([at("Upstairs"), at("Attic", down), adguard(500, 0.2, false)], "DNS queries")).toMatchObject({ value: "1500", sub: "AdGuard Home isn't blocking. 20% blocked · 1 not answering", tone: "down" });
    const none = vital([at("Upstairs", stale), at("Attic", down)], "DNS queries");
    expect(none).toMatchObject({ value: "–", sub: "Not answering", sums: ["Upstairs", "Attic"] });
    expect(none?.tone).toBeUndefined();
    // One that answers and doesn't say how many isn't quiet, nor is one off.
    expect(vital([lite("pihole", {}), at("Attic", down)], "DNS queries")).toBeUndefined();
    expect(vital([at("Attic", { ...down, configured: false })], "DNS queries")).toBeUndefined();
  });

  it("adds Transmission's and Deluge's speeds to qBittorrent's", () => {
    const deluge = lite("deluge", { Down: 2_000_000, Up: 500_000, Downloading: 2 });
    const both = vital([qbit(1_000_000, 500_000, 1), deluge], "Downloads");
    expect(both).toMatchObject({ value: `↓ ${vital([qbit(3_000_000, 0, 0)], "Downloads")!.value.slice(2)}`, sums: ["qbittorrent", "deluge"] });
    expect(both!.sub).toMatch(/ · 3 downloading$/);
    // Its trend is every client's, summed (#1357).
    expect(both!.trend).toEqual([1, 2]);
  });

  // #1136: an AdGuard Home set to keep a week beside a Pi-hole's day.
  it("says which time the queries are over, and when that isn't one", () => {
    const over = (windowLabel: string | null) => {
      const e = adguard(1000, 0.1);
      return { ...e, data: { ...e.data, windowLabel } } as MonitorEntry;
    };
    expect(vital([over("last 7 days")], "DNS queries")!.sub).toBe("10% blocked\u00a0· last 7 days");
    expect(vital([over("last 7 days"), lite("pihole", { "Queries in 24 hours": 1000, Blocked: 10 })], "DNS queries")!.sub).toBe("10% blocked, over different times");
    expect(vital([over(null)], "DNS queries")!.sub).toBe("10% blocked");
  });

  // #1131: Technitium says how many it blocked, where Pi-hole says the share.
  it("counts Technitium's queries and what it blocked with the others'", () => {
    const tech = lite("technitium", { "Queries in 24 hours": 6000, Blocked: 1500 });
    // 3,000 at 30% from the Pi-hole and 1,500 of 6,000 from Technitium: 2,400 of 9,000.
    expect(vital([lite("pihole", { "Queries in 24 hours": 3000, Blocked: 30 }), tech], "DNS queries")).toMatchObject({
      value: "9000",
      sub: "27% blocked\u00a0· last 24 hours",
      sums: ["pihole", "technitium"],
    });
  });

  it("adds SABnzbd's and NZBGet's speeds, and gives Usenet alone its queue", () => {
    const sab = lite("sabnzbd", { Down: 2_000_000, "In the queue": 4 });
    const nzb = lite("nzbget", { Down: 1_000_000, "In the queue": 2 });
    const all = vital([qbit(1_000_000, 500_000, 1), sab, nzb], "Downloads");
    expect(all).toMatchObject({ value: vital([qbit(4_000_000, 0, 0)], "Downloads")!.value, sums: ["qbittorrent", "sabnzbd", "nzbget"] });
    expect(all!.sub).toMatch(/^↑ /);
    // Without a torrent client there's no upload to say, so the queue.
    expect(vital([sab, nzb], "Downloads")).toMatchObject({ sub: "6 in the queue" });
  });

  it("leaves the count out with a Transmission, which counts seeding as active", () => {
    const sub = vital([qbit(1_000_000, 0, 1), lite("transmission", { Down: 1_000_000, Up: 0, Active: 5 })], "Downloads")!.sub;
    expect(sub).not.toContain("downloading");
    expect(vital([lite("deluge", { Down: 0, Up: 0, Downloading: 0 })], "Downloads")).toMatchObject({ href: "/admin/integrations/deluge" });
  });
});

// #1136: Downloads had a row to itself.
describe("how many totals to a row", () => {
  it("never leaves one alone on the last, on a tablet or a desktop", () => {
    for (let n = 2; n <= 10; n++) {
      const classes = vitalColumns(n).split(" ");
      const at = (prefix: string) => Number(classes.find((c) => c.startsWith(`${prefix}:`))?.replace(/\D+/g, "") ?? 0);
      const sm = at("sm");
      const lg = at("lg") || sm;
      const xl = at("xl") || lg;
      // Seven are too many for the narrowest, where four wouldn't fit.
      for (const columns of n === 7 ? [lg, xl] : [sm, lg, xl]) expect(n % columns, `${n} in ${columns}`).not.toBe(1);
    }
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

  // #1100: with three Radarrs down, Library counted the rest without a word.
  it("says how many it couldn't count, and that none answered when none did", () => {
    const down = (id: string) => ({ ...arr(id, "radarr"), data: null, error: "Couldn't connect" }) as MonitorEntry;
    expect(library([arr("sonarr", "sonarr"), down("radarr"), down("radarr-4k")])).toMatchObject({
      sub: "grabbed or imported this week · 2 not answering",
      href: "/admin/integrations/sonarr",
    });
    expect(library([down("radarr")])).toMatchObject({ value: "–", sub: "Not answering", href: "/admin/integrations/radarr" });
    // Turned off, it isn't counted or missed.
    const off = { ...down("radarr-old"), configured: false, enabled: false, error: null } as MonitorEntry;
    expect(library([arr("sonarr", "sonarr"), off])!.sub).toBe("grabbed or imported this week");
    expect(library([off])).toBeUndefined();
  });

  it("says one that answered, but not for its week, isn't counted", () => {
    const unsaid = { ...arr("radarr", "radarr"), data: { upcoming: [], recent: [], health: [], unread: ["history"] } } as unknown as MonitorEntry;
    expect(library([arr("sonarr", "sonarr"), unsaid])).toMatchObject({ value: "0", sub: "grabbed or imported this week · 1 not counted", href: "/admin/integrations/sonarr" });
    expect(library([unsaid])).toMatchObject({ value: "–", sub: "Couldn't read this week", href: "/admin/integrations/radarr" });
  });

  // #1081: a lighter one's week is a number, already counted.
  it("counts Lidarr's week with the others', and opens Lidarr's page when it's alone", () => {
    const lidarr = (grabbed: number | null, imported: number | null) => {
      const field = (label: string, number: number | null) => ({ label, value: number === null ? null : String(number), number });
      return { id: "lidarr", type: "lidarr", label: "Lidarr", ...status, data: { fields: [field("Imported this week", imported), field("Grabbed this week", grabbed)], share: null, trouble: [] } } as unknown as MonitorEntry;
    };
    const grabbed = { ...arr("sonarr", "sonarr"), data: { upcoming: [], recent: [], health: [], week: [{ event: "grabbed", at: 0 }] } } as unknown as MonitorEntry;
    expect(library([grabbed, lidarr(2, 3)])).toMatchObject({ value: "6", sums: ["sonarr", "lidarr"] });
    expect(library([lidarr(2, 3)])).toMatchObject({ value: "5", href: "/admin/integrations/lidarr", sub: "grabbed or imported this week" });
    expect(library([lidarr(0, 0)])).toMatchObject({ value: "0", sub: "grabbed or imported this week" });
    // One that answered, but not for its week, isn't left out without a word.
    for (const unsaid of [lidarr(null, null), lidarr(2, null), lidarr(null, 3)]) {
      expect(library([grabbed, unsaid])).toMatchObject({ value: "1", sub: "grabbed or imported this week · 1 not counted", href: "/admin/integrations/sonarr" });
    }
    expect(library([lidarr(null, null)])).toMatchObject({ value: "–", sub: "Couldn't read this week", href: "/admin/integrations/lidarr" });
  });
});

// #1133: Unraid's free space joins TrueNAS's in the Storage total, and its
// unread notifications are on the list as TrueNAS's alerts are.
describe("Unraid on the deck", () => {
  const TB = 1024 ** 4;
  const truenas = (free: number, usedRatio: number): MonitorEntry =>
    ({
      id: "truenas",
      type: "truenas",
      label: "TrueNAS",
      ...status,
      data: { pools: [{ name: "tank", status: "ONLINE", healthy: true, usedRatio, free }], apps: [], alerts: [] },
    }) as unknown as MonitorEntry;
  const unraid = (array: Partial<Record<string, unknown>> = {}, notices: { level: string; message: string }[] = []): MonitorEntry =>
    ({
      id: "unraid",
      type: "unraid",
      label: "Tower",
      ...status,
      data: {
        array: { state: "STARTED", started: true, size: 10 * TB, used: 6 * TB, free: 4 * TB, usedRatio: 0.6, ...array },
        disks: [],
        parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
        notifications: {
          unread: { alert: notices.filter((n) => n.level === "alert").length, warning: notices.filter((n) => n.level === "warning").length, info: 0, total: notices.length },
          notices: notices.map((n, i) => ({ id: `n${i}`, title: "", description: "", at: null, ...n })),
          complete: true,
        },
      },
    }) as unknown as MonitorEntry;
  const storage = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Storage");

  // Unraid counts its own in TB, TrueNAS in TiB (#1134).
  it("adds its free space to TrueNAS's, and the fullest of both", () => {
    expect(storage([truenas(2 * TB, 0.85), unraid()])).toMatchObject({ value: "6.0 TiB free", sub: "Fullest 85%", note: "Unraid's 4.40\u00a0TB is 4.0\u00a0TiB", tone: "warn", sums: ["truenas", "unraid"] });
    expect(storage([unraid()])).toMatchObject({ value: "4.40 TB free", sub: "Array 60% used", href: "/admin/integrations/unraid" });
    expect(storage([truenas(2 * TB, 0.5)])).toMatchObject({ sub: "Fullest pool 50%" });
  });

  it("says when an array isn't started", () => {
    expect(storage([unraid({ state: "STOPPED", started: false, size: null, used: null, free: null, usedRatio: null })])).toMatchObject({
      value: "0 B free",
      sub: "An array not started",
      tone: "down",
    });
  });

  it("lists its unread notifications, an alert red and a warning amber, and says whose they are", () => {
    const warned = deckTrouble([unraid({}, [{ level: "warning", message: "Disk 2 is hot (51 C)" }])]);
    expect(warned).toMatchObject({ attention: false, degraded: true });
    expect(warned.problems.map((p) => [p.tone, p.message, p.source])).toEqual([["warn", "Disk 2 is hot (51 C)", "Tower"]]);
    // Red, it says why in red, as any integration does.
    const t = deckTrouble([unraid({}, [{ level: "alert", message: "Disk 4 has read errors" }, { level: "warning", message: "Disk 2 is hot (51 C)" }])]);
    expect(t.problems.map((p) => [p.tone, p.message, p.source])).toEqual([["down", "Disk 4 has read errors", "Tower"]]);
    expect(t.alerts).toEqual([{ of: "Unraid", word: "alert", count: 1 }]);
  });

  it("counts the alerts and warnings further back than it reads", () => {
    const e = unraid({}, [{ level: "warning", message: "Disk 2 is hot (51 C)" }]);
    const n = (e.data as { notifications: { unread: Record<string, number> } }).notifications;
    n.unread = { alert: 1, warning: 3, info: 900, total: 904 };
    expect(deckTrouble([e]).problems.map((p) => [p.tone, p.message])).toEqual([["down", "1 more unread alert in Unraid"]]);
    // Counted as the notifications they are, not as one line (#1133's review).
    n.unread = { alert: 3, warning: 1, info: 900, total: 904 };
    expect(deckTrouble([e]).alerts).toEqual([{ of: "Unraid", word: "alert", count: 3 }]);
    n.unread = { alert: 0, warning: 3, info: 900, total: 903 };
    expect(deckTrouble([e]).problems.map((p) => [p.tone, p.message])).toEqual([
      ["warn", "Disk 2 is hot (51 C)"],
      ["warn", "2 more unread warnings in Unraid"],
    ]);
  });

  it("calls Unraid's amber ones warnings, where another integration is red", () => {
    const portainer = { id: "portainer", type: "portainer", label: "Portainer", ...status, data: { totals: { running: 1, stopped: 0, unhealthy: 1, total: 2 }, endpoints: [], containers: [] } } as unknown as MonitorEntry;
    const t = deckTrouble([portainer, unraid({}, [{ level: "warning", message: "Disk 2 is hot (51 C)" }, { level: "warning", message: "Disk 3 is hot (50 C)" }])]);
    expect(t.alerts).toEqual([{ of: "Unraid", word: "warning", count: 2 }]);
  });

  // #1138: "4 Unraid alerts" of a Tower with three and a Backup with one.
  it("says which server's its alerts are, where there are two", () => {
    const named = (label: string, n: number) => ({ ...unraid({}, Array.from({ length: n }, (_, i) => ({ level: "alert", message: `Disk ${i}` }))), id: label, label }) as MonitorEntry;
    expect(deckTrouble([named("Tower", 3), named("Backup", 1)]).alerts).toEqual([
      { of: "Tower", word: "alert", count: 3 },
      { of: "Backup", word: "alert", count: 1 },
    ]);
  });

  it("adds its containers to the Containers total, while Docker answers", () => {
    const withContainers = (unread?: string[]) => {
      const e = unraid();
      const d = e.data as { containerTotals: Record<string, number>; unread?: string[] };
      d.containerTotals = { running: 8, paused: 0, stopped: 2, unhealthy: 1, total: 10 };
      if (unread) d.unread = unread;
      return e;
    };
    const containers = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0, { portainer: [1, 2] }).find((v) => v.label === "Containers");
    expect(containers([withContainers()])).toMatchObject({ value: "8/10", sub: "1 unhealthy", tone: "down", href: "/admin/integrations/unraid", trend: undefined });
    expect(containers([withContainers(["containers"])])).toBeUndefined();
  });

  it("leaves a server not set up yet out of Storage", () => {
    expect(storage([unraid({ state: "NO_DATA_DISKS", started: false, size: null, used: null, free: null, usedRatio: null })])).toBeUndefined();
  });

  it("lists the array's trouble in its own words", () => {
    const t = deckTrouble([unraid({ state: "STOPPED", started: false, usedRatio: null })]);
    expect(t.problems).toEqual([{ tone: "down", message: "The array is stopped", source: "Tower", href: "/admin/integrations/unraid" }]);
  });
});

// #1136: a service that stopped answering kept adding its last speed, and
// one that was down was left out of Streams without a word.
describe("a right-now total, with a service that isn't answering", () => {
  const stale = <E extends MonitorEntry>(e: E): E => ({ ...e, error: "Timed out" });
  const down = <E extends MonitorEntry>(e: E): E => ({ ...e, data: null, error: "Timed out" }) as E;
  const qbit = (id: string, down: number): MonitorEntry => ({
    id,
    type: "qbittorrent",
    label: id,
    ...status,
    data: {
      downSpeed: down,
      upSpeed: 0,
      counts: { total: 1, downloading: 1, seeding: 0, paused: 0, errored: 0, stalled: 0, active: 1 },
      torrents: [],
      stalled: [],
      errored: [],
      external: null,
    },
  });
  const downloads = (snapshot: MonitorSnapshot) => vitalsOf(snapshot, 0).find((v) => v.label === "Downloads");

  it("counts only what answered this time, and says how many didn't", () => {
    const both = downloads([qbit("a", 1_000_000), qbit("b", 2_000_000)])!;
    const one = downloads([qbit("a", 1_000_000), stale(qbit("b", 2_000_000))])!;
    expect(one.value).toBe(downloads([qbit("a", 1_000_000)])!.value);
    expect(one.value).not.toBe(both.value);
    expect(one.sub).toMatch(/ · 1 not answering$/);
    expect(streams([plex("p", "abc", 3), down(jellyfin("j", 2))])).toMatchObject({ value: "3", sub: "1 transcoding · 1 not answering" });
  });

  it("says when none of them is answering, rather than going", () => {
    expect(downloads([stale(qbit("a", 1_000_000))])).toMatchObject({ value: "–", sub: "Not answering", href: "/admin/integrations/a" });
    expect(streams([down(plex("p", "abc", 3))])).toMatchObject({ value: "–", sub: "Not answering" });
  });

  // The review: a server counted by the other wasn't missed.
  it("doesn't miss a server another one counts", () => {
    // A Tautulli down with nothing read, beside a Plex that answers.
    expect(streams([plex("p", "abc", 3), down(tautulli("t", "abc", 2))])).toMatchObject({ value: "3", sub: "1 transcoding" });
    // A stale Plex whose Tautulli answered for its server.
    expect(streams([stale(plex("p", "abc", 3)), tautulli("t", "abc", 2)])).toMatchObject({ value: "2", sub: "All direct" });
  });

  it("doesn't say Downloads isn't answering when one answered without a speed", () => {
    const noSpeed = { id: "sab", type: "sabnzbd", label: "SABnzbd", ...status, data: { fields: [], share: null, trouble: [] } } as unknown as MonitorEntry;
    expect(downloads([noSpeed, stale(qbit("a", 1_000_000))])).toBeUndefined();
  });

  it("lets a Tautulli count a server whose Plex isn't answering", () => {
    expect(streams([stale(plex("p", "abc", 3)), tautulli("t", "abc", 2), down(jellyfin("j", 1))])).toMatchObject({ value: "2", sub: "All direct · 1 not answering" });
    // Answering, the Plex counts it, and the Tautulli isn't missed.
    expect(streams([plex("p", "abc", 3), stale(tautulli("t", "abc", 2))])).toMatchObject({ value: "3", sub: "1 transcoding" });
  });
});

// #1159: "Requests" meant Seerr's waiting requests on the deck, and the
// proxies' requests a second on their cards.
describe("Seerr's total", () => {
  it("is named for what it counts", () => {
    const seerr = { id: "seerr", type: "seerr", label: "Seerr", ...status, data: { pending: 3, processing: 2 } } as unknown as MonitorEntry;
    expect(vitalsOf([seerr], 0).find((v) => v.value === "3 waiting")).toMatchObject({ label: "Media requests", sub: "2 processing" });
  });
});

// #802: "Tunnel up" in plain ink over a qBittorrent that others can't reach.
describe("the VPN's total", () => {
  it("says a client that isn't on the forwarded port, once the guard itself holds", () => {
    const vpn = (id: string, listensOn: number, over = {}) =>
      ({
        id,
        type: "gluetun",
        label: id,
        ...status,
        data: { tunnel: "running", publicIp: "203.0.113.42", location: "Amsterdam", forwardedPort: 51413, guarding: { id: "qb", label: "qBittorrent", transferring: false, active: 0, address: null, listensOn }, ...over },
      }) as unknown as MonitorEntry;
    const total = (...entries: MonitorEntry[]) => vitalsOf(entries, 0).find((v) => v.label === "VPN");
    expect(total(vpn("a", 51413))).toMatchObject({ sub: "Amsterdam", tone: undefined });
    expect(total(vpn("a", 51413), vpn("b", 6881))).toMatchObject({ value: "Tunnel up", sub: "qBittorrent isn't on its port", tone: "warn", href: "/admin/integrations/b" });
    expect(total(vpn("a", 6881), vpn("b", 6881, { tunnel: "stopped" }))).toMatchObject({ sub: "Nothing gets out", tone: "down" });
  });
});
