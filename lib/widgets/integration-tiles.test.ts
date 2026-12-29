import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Board tiles for integrations (#301). The security property: a tile set to
// "Everyone" is built only from counts and states, so nothing identifying in
// a service's snapshot — names, titles, hosts, users, domains, messages —
// ever reaches a public board.
const { getMonitorSnapshot } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn() }));
vi.mock("../monitor", () => ({ getMonitorSnapshot }));

import { PUBLIC_GLANCES, GLANCES, tileContent } from "@/components/monitor/glances";
import { integrationTiles, shownToGuests, tileShownTo, viewOf } from "./integration-tiles";
import { integrationSchema, newInstance, type InstanceOf } from "../schema";
import { LITE_IDS, PLAYING_IDS, SERVICE_IDS, type LiteServiceId, type ServiceId } from "../services/ids";
import { LITE_CATALOG } from "../services/catalog";
import { mapLiteSnapshot } from "../services/lite";
import type { MonitorEntry } from "../monitor";
import type { Permission } from "@/lib/permissions";
import { asWho } from "../testing/access";

const NOW = Date.UTC(2026, 9, 10, 12);
const L = (what: string) => `LEAK-${what}`;

// A snapshot per type with every free-text field holding a marker.
const SNAPSHOTS: Record<ServiceId, unknown> = {
  qbittorrent: {
    downSpeed: 1000,
    upSpeed: 500,
    counts: { total: 3, downloading: 1, seeding: 1, paused: 1, errored: 0 },
    torrents: [{ name: L("torrent"), state: "downloading", progress: 0.5, eta: 60, hash: L("hash") }],
  },
  sonarr: {
    upcoming: [{ title: L("series"), subtitle: L("episode"), at: NOW + 3600_000 }],
    recent: [{ title: L("recent"), subtitle: L("sub"), event: "grabbed", at: NOW - 3600_000 }],
    health: [{ type: "error", message: L("health") }],
  },
  radarr: {
    upcoming: [{ title: L("movie"), subtitle: L("kind"), at: NOW + 3600_000 }],
    recent: [],
    health: [{ type: "warning", message: L("health") }],
  },
  adguard: {
    protectionEnabled: true,
    totalQueries: 12000,
    blocked: 1200,
    blockedRatio: 0.1,
    avgProcessingMs: null,
    windowLabel: L("window"),
    series: [1, 2, 3],
    blockedSeries: [0, 1, 0],
    topBlocked: [{ domain: L("domain.example"), count: 4 }],
  },
  tautulli: {
    streamCount: 2,
    transcodeCount: 1,
    totalBandwidthKbps: 8000,
    sessions: [{ title: L("title"), user: L("user"), state: "playing", progress: 0.2 }],
  },
  npm: {
    hosts: 12,
    enabled: 11,
    offline: 1,
    certificates: 4,
    expiring: 1,
    expired: 0,
    soonest: { name: L("certificate"), expiresAt: NOW + 3 * 86_400_000 },
  },
  plex: {
    version: L("version"),
    server: L("server"),
    streamCount: 2,
    transcodeCount: 1,
    sessions: [{ title: L("title"), user: L("user"), playback: "transcode", paused: false, progress: 20, player: L("player"), remote: false }],
  },
  jellyfin: {
    version: L("version"),
    streamCount: 2,
    transcodeCount: 1,
    sessions: [{ title: L("title"), user: L("user"), playback: "transcode", paused: false, progress: 20, player: L("player"), remote: false }],
  },
  seerr: {
    pending: 1,
    processing: 2,
    available: 3,
    declined: 0,
    totalRequests: 6,
    requests: [{ id: 1, title: L("request"), requester: L("requester"), status: "processing" }],
  },
  portainer: {
    endpoints: [{ id: 1, name: L("endpoint"), running: 3, stopped: 1, unhealthy: 0, total: 4 }],
    totals: { running: 3, stopped: 1, unhealthy: 0, total: 4 },
  },
  docker: {
    totals: { running: 2, stopped: 1, unhealthy: 1, total: 3 },
    containers: [
      { id: "a".repeat(64), name: L("container"), image: L("image"), project: L("project"), state: "running", status: L("status"), health: "unhealthy" },
    ],
  },
  truenas: {
    pools: [{ name: L("pool"), status: "ONLINE", healthy: true, usedRatio: 0.5, free: 1e12 }],
    apps: [{ name: L("app"), running: true, upgradeAvailable: false, containers: 2 }],
    alerts: [{ id: "a1", level: "critical", message: L("alert") }],
  },
  unraid: {
    array: { state: "STARTED", started: true, size: 1e13, used: 6e12, free: 4e12, usedRatio: 0.6 },
    disks: [
      {
        id: L("disk-id"),
        name: L("disk"),
        label: L("Disk"),
        kind: "data",
        device: L("device"),
        status: "DISK_OK",
        problem: null,
        errors: 2,
        temperature: 40,
        spunDown: false,
        ssd: false,
        size: 1e13,
        fsSize: 1e13,
        fsUsed: 6e12,
        fsFree: 4e12,
        fsType: L("fs"),
      },
    ],
    parity: { status: "RUNNING", running: true, paused: false, operation: "check", progress: 40, errors: 0, startedAt: NOW - 3600_000, duration: 3600, speed: 150 },
    containers: [{ id: "b".repeat(64), name: L("container"), image: L("image"), state: "running", status: L("status"), autoStart: true, updateAvailable: true, health: "ok" }],
    containerTotals: { running: 1, stopped: 0, unhealthy: 0, total: 1 },
    notifications: {
      unread: { alert: 1, warning: 1, info: 2, total: 4 },
      notices: [{ id: L("notice-id"), level: "alert", title: L("title"), message: L("notice"), description: L("description"), at: NOW }],
      complete: true,
    },
  },
  proxmox: {
    version: L("version"),
    release: "9.1",
    cluster: { name: L("cluster"), quorate: false, standalone: false, local: L("local") },
    nodes: [
      { name: L("node"), online: true, cpu: 0.2, cpus: 8, mem: 1e9, maxmem: 4e9, uptime: 3600 },
      { name: L("node-2"), online: false, cpu: null, cpus: null, mem: null, maxmem: null, uptime: null },
    ],
    guests: { running: 3, total: 5, vms: 2, vmsRunning: 1, containers: 3, containersRunning: 2, templates: 1 },
    haErrors: [{ vmid: 101, kind: "qemu", name: L("guest"), node: L("node") }],
    storages: [{ key: L("storage-key"), name: L("storage"), node: L("node"), shared: false, type: L("type"), status: L("status"), used: 95, size: 100, usedRatio: 0.95 }],
    storageCount: 1,
    backupsFrom: NOW - 86_400_000,
    backupCount: 0,
    backupsCut: [L("cut-node")],
    backups: [{ key: L("backup-key"), node: L("node"), vmid: 101, guest: L("guest"), startedAt: NOW, at: NOW, outcome: "failed", status: L("error") }],
  },
  // A home with every list holding a name, and one of each kind of
  // trouble: none of it reaches a visitor, nor what's on (#651).
  homeassistant: {
    version: L("version"),
    location: L("location"),
    state: "RUNNING",
    recoveryMode: false,
    safeMode: false,
    entities: { total: 120, unavailable: 1, unknown: 1 },
    domains: [{ domain: "light", name: "", count: 10 }],
    unavailable: [{ id: L("entity-id"), name: L("entity"), state: "unavailable", since: NOW }],
    unknown: [{ id: L("unknown-id"), name: L("unknown"), state: "unknown", since: NOW }],
    automations: { total: 8, on: 7, unavailable: 1 },
    automationsOff: [],
    updates: [{ id: L("update-id"), name: L("update"), installed: L("installed"), latest: L("latest"), installing: false }],
    updateCount: 1,
    batteries: [{ id: L("battery-id"), name: L("battery"), level: 9 }],
    lowBatteries: 1,
    repairs: [{ id: L("repair-id"), domain: L("domain"), integration: L("integration"), severity: "error", title: L("repair"), at: NOW, breaksIn: null }],
    repairCounts: { red: 1, amber: 0 },
    notifications: [{ id: L("notice-id"), title: L("notice"), message: L("message"), at: NOW }],
    notificationCount: 1,
    integrations: { total: 20, failed: 1, retrying: 1, unloadFailed: 0, troubled: [
      { id: L("entry-id"), domain: L("domain"), integration: L("failed"), entry: "", name: L("failed"), state: "failed", reason: L("reason") },
      { id: L("entry-2"), domain: L("domain"), integration: L("retrying"), entry: "", name: L("retrying"), state: "retrying", reason: L("reason") },
    ] },
  },
  unifi: {
    internet: { up: true, isp: L("isp"), wanIp: L("wan-ip"), latencyMs: 12 },
    clients: { total: 10, wireless: 7, wired: 3, guests: 1 },
    devices: { online: 4, disconnected: 1, pending: 0 },
    issues: [{ level: "warning", message: L("issue") }],
  },
  gluetun: {
    tunnel: "running",
    publicIp: L("exit-ip"),
    location: L("city"),
    forwardedPort: 51413,
    guarding: { id: "qb", label: L("client"), transferring: true, active: 2, address: { v4: L("home-ip"), v6: null } },
  },
  // A lite integration's snapshot (#755) is numbers under its definition's
  // labels, its rules' own sentences, and which ones they found.
  ...Object.fromEntries(
    LITE_IDS.map((id) => [
      id,
      {
        fields: [
          { label: "Blocked", value: "12.5%", number: 12.5 },
          { label: "Clients", value: "8", number: 8 },
        ],
        share: 0.125,
        // Which ones a rule found are the service's own names (#1160).
        trouble: [{ rule: 0, text: "2 servers are down", names: L("10.0.0.5:9100") }],
        // And what a media server plays (#1177), for those who may know.
        playing: [{ title: L("title") }],
      },
    ])
  ),
} as Record<ServiceId, unknown>;

afterEach(() => vi.clearAllMocks());

describe("public views", () => {
  it.each(SERVICE_IDS)("%s shows counts and states, nothing identifying", (type) => {
    const view = (PUBLIC_GLANCES[type] as (d: unknown, now: number) => unknown)(SNAPSHOTS[type], NOW);
    expect(JSON.stringify(view)).not.toContain("LEAK");
  });

  it("the admin glances do carry the details (so the fixtures exercise the fields)", () => {
    const leaky = SERVICE_IDS.filter((type) =>
      JSON.stringify((GLANCES[type] as (d: unknown, now: number) => unknown)(SNAPSHOTS[type], NOW)).includes("LEAK")
    );
    expect(leaky.length).toBeGreaterThan(4);
  });

  it("an offline tile tells the public nothing about why", () => {
    const entry = {
      id: "s",
      type: "sonarr" as const,
      label: "Sonarr",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      data: null,
      error: L("http://10.0.0.5 refused"),
      at: null,
    };
    expect(JSON.stringify(tileContent(entry, NOW, "public"))).not.toContain("LEAK");
    expect(JSON.stringify(tileContent(entry, NOW, "admin"))).toContain("LEAK");
  });
});

// #1165: a tile for anyone signed in shows what a media server plays and how
// many streams, but not who watches, the server's name or an error.
describe("members' views", () => {
  const entry = (type: ServiceId, data: unknown, error: string | null = null) => ({
    id: type,
    type,
    label: "x",
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    data,
    error,
    at: error ? null : NOW,
  }) as MonitorEntry;

  // #1138: a stale card said only "Stale" beside its last figures.
  it("says first why an admin's card shows its last reading", () => {
    const fresh = tileContent(entry("sonarr", SNAPSHOTS.sonarr), NOW, "admin");
    const stale = tileContent(entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), NOW, "admin");
    expect(stale.state).toBe("stale");
    expect(stale.lines).toEqual(["Can’t reach · last reading", ...fresh.lines].slice(0, 3));
    expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr, "HTTP 401"), NOW, "admin").lines[0]).toBe("Key refused · last reading");
    // And how old it is, once mounted (#1136: STALE never said since when).
    const read = { ...entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), readAt: NOW - 12 * 60_000 } as MonitorEntry;
    expect(tileContent(read, NOW, "admin").lines[0]).toBe("Can’t reach · last reading 12m ago");
    expect(tileContent(read, null, "admin").lines[0]).toBe("Can’t reach · last reading");
    // Not for anyone else: no error, nor its kind, reaches them.
    for (const view of ["member", "public"] as const) {
      expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), NOW, view).lines[0]).not.toMatch(/last reading/);
    }
  });

  // #1169: "13 THIS WEEK" in red read as 13 errors, for anyone.
  it("leaves an *arr's week count its own colour when it has an error, for anyone", () => {
    for (const view of ["admin", "member", "public"] as const) {
      expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr), NOW, view)).toMatchObject({ alert: true, calm: true });
    }
  });

  it("has a media server of each kind", () => {
    expect([...PLAYING_IDS].sort()).toEqual(["audiobookshelf", "emby", "jellyfin", "plex", "tautulli"]);
  });

  it.each(PLAYING_IDS)("%s shows the titles playing, and no one watching them", (type) => {
    const view = JSON.stringify(tileContent(entry(type, SNAPSHOTS[type]), NOW, "member"));
    expect(view).toContain("LEAK-title");
    expect(view.replaceAll("LEAK-title", "")).not.toContain("LEAK");
  });

  it.each(SERVICE_IDS.filter((t) => !PLAYING_IDS.includes(t) && !["sonarr", "radarr"].includes(t)))("%s shows what the public sees", (type) => {
    expect(tileContent(entry(type, SNAPSHOTS[type]), NOW, "member")).toEqual(tileContent(entry(type, SNAPSHOTS[type]), NOW, "public"));
  });

  // Its try-out: Radarr's tile was red with nothing saying why.
  it.each(["sonarr", "radarr"] as const)("%s shows what the public sees, and how many health problems, never what they are", (type) => {
    const member = tileContent(entry(type, SNAPSHOTS[type]), NOW, "member");
    const pub = tileContent(entry(type, SNAPSHOTS[type]), NOW, "public");
    expect(member).toEqual({ ...pub, lines: [...pub.lines, type === "sonarr" ? "1 error" : "1 warning"] });
    expect(JSON.stringify(member)).not.toContain("LEAK");
  });

  it("counts the streams, and says how many more than the titles it shows, and how they play", () => {
    const sessions = ["A", "B", "C"].map((title) => ({ title, user: L("user"), playback: "direct", paused: false, progress: 1, player: "p", remote: false }));
    const view = tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 3, transcodeCount: 0, sessions }), NOW, "member");
    expect(view).toMatchObject({ center: "3", caption: "streams", lines: ["A", "B", "and 1 more", "Direct play"] });
    // Its try-out: the public tile's "1 transcode" was missing, leaving the ring's arc unexplained.
    const one = tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 1, transcodeCount: 1, sessions: sessions.slice(0, 1) }), NOW, "member");
    expect(one).toMatchObject({ lines: ["A"], arc: "Transcoding" });
    expect(tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 0, transcodeCount: 0, sessions: [] }), NOW, "member").lines).toEqual([
      "Nothing playing",
    ]);
  });

  // #1177: Emby and Audiobookshelf showed members only their counts. Read
  // from the real ones' answers, where who's playing, on what and from where
  // sits beside each title.
  it("says what a real Emby and Audiobookshelf play, never who or where", () => {
    const read = (type: "emby" | "audiobookshelf") => {
      const { replies } = JSON.parse(readFileSync(path.join(process.cwd(), `lib/services/catalog/checked/${type}.json`), "utf8"));
      const data = mapLiteSnapshot(LITE_CATALOG[type], replies);
      expect(Object.keys(data.playing![0])).toEqual(["title"]);
      return (view: Parameters<typeof tileContent>[2]) => tileContent(entry(type, data), NOW, view);
    };
    const emby = read("emby");
    expect(emby("member")).toMatchObject({ center: "2", caption: "streams", ring: 0, lines: ["Example Show · S01E01 · Example Show - S01E01", "Night of the Living Dead (1968)", "Direct play"] });
    expect(emby("playing").lines).toEqual(emby("member").lines);
    const books = read("audiobookshelf");
    expect(books("member")).toMatchObject({ center: "1", caption: "listening", lines: ["The Time Machine · H. G. Wells", "Libraries 1", "Online 0"] });
    // An admin's says no less, and a set without What's playing nothing.
    expect(books("admin").lines).toEqual(["The Time Machine · H. G. Wells", "Libraries 1", "Online 0"]);
    expect(emby("admin").lines).toEqual(["Example Show · S01E01 · Example S…", "None transcoding", "Movies 2 · Shows 1"]);
    for (const view of ["public", "health"] as const) {
      expect(JSON.stringify(emby(view))).not.toMatch(/Example Show|Living Dead/);
      expect(JSON.stringify(books(view))).not.toMatch(/Time Machine|Wells/);
    }
    for (const seen of [emby, books].flatMap((s) => [s("member"), s("admin")])) expect(JSON.stringify(seen)).not.toMatch(/admin|172\.17|recipe|second/);
  });

  it("keeps a lighter one's counts for a member while nothing plays, and says so of a paused one", () => {
    const read = (sessions: unknown[]) =>
      tileContent(entry("emby", mapLiteSnapshot(LITE_CATALOG.emby, { info: { Version: "4" }, sessions, counts: { MovieCount: 812, SeriesCount: 143 } })), NOW, "member");
    expect(read([{ UserName: "sam", PlayState: { IsPaused: false } }])).toMatchObject({ center: "0", caption: "streams", lines: ["Movies 812", "Shows 143"] });
    const session = (item: object, over: object = {}) => ({ UserName: "sam", NowPlayingItem: item, PlayState: { PlayMethod: "Transcode", ...over } });
    const song = session({ Name: "First Song", AlbumArtist: "The Example Band", ProductionYear: 2020, Type: "Audio" });
    expect(read([session({ Name: "Channel 4", Type: "TvChannel" }, { IsPaused: true }), song, session({ Name: "Special", SeriesName: "Example Show", Type: "Episode" })])).toMatchObject({
      lines: ["The Example Band · First Song", "Example Show · Special", "and 1 more"],
      arc: "3 of 3 transcoding",
    });
    expect(read([session({ Name: "Channel 4", Type: "TvChannel" }, { IsPaused: true })]).lines).toEqual(["Channel 4 · paused"]);
    expect(read([session({})]).lines).toEqual(["(untitled)"]);
  });

  // #1170: a paused film was listed among what's playing, and a long title
  // arrived cut, with the tile's room to spare.
  it("lists a paused stream after those playing, saying so, and leaves a long title whole", () => {
    const long = "A Series With A Rather Long Name · S02E07 · The Long Night";
    const sessions = [
      { title: "Arrival (2016)", user: L("user"), playback: "direct", paused: true, progress: 1, player: "p", remote: false },
      { title: long, user: L("user"), playback: "direct", paused: false, progress: 1, player: "p", remote: false },
    ];
    const view = tileContent(entry("jellyfin", { ...(SNAPSHOTS.jellyfin as object), streamCount: 2, transcodeCount: 0, sessions }), NOW, "member");
    expect(view.lines).toEqual([long, "Arrival (2016) · paused", "Direct play"]);
    const tautulli = tileContent(
      entry("tautulli", { streamCount: 1, transcodeCount: 0, totalBandwidthKbps: 0, sessions: [{ title: "Dune: Part Two (2024)", state: "paused" }] }),
      NOW,
      "member"
    );
    expect(tautulli.lines[0]).toBe("Dune: Part Two (2024) · paused");
  });

  // The review of #1165: Tautulli counts streams it can list none of.
  it("says how they play when it has no title to show, not \"and 2 more\" alone", () => {
    const view = tileContent(entry("tautulli", { streamCount: 2, transcodeCount: 0, totalBandwidthKbps: 0, sessions: [] }), NOW, "member");
    expect(view.lines).toEqual(["Direct play"]);
  });

  it("an offline tile tells members nothing about why", () => {
    expect(JSON.stringify(tileContent(entry("plex", null, L("http://10.0.0.5 refused")), NOW, "member"))).not.toContain("LEAK");
  });

  // Its try-out: a service answering 404 read "offline" to Sam.
  it("says a service that answers wrongly isn't working, not that it's offline, and never why", () => {
    for (const error of ["HTTP 404", "Sign-in refused — check the API key"]) {
      const view = tileContent(entry("plex", null, error), NOW, "member");
      expect(view).toMatchObject({ center: "!", caption: "not working", alert: true, lines: ["It answers, but not as it should"] });
    }
    // #1180: a tile for everyone said "Can't reach" of one that answered.
    // It says neither, in words true of any failure.
    for (const error of ["HTTP 404", "Couldn't connect", L("http://10.0.0.5 refused")]) {
      expect(tileContent(entry("plex", null, error), NOW, "public")).toMatchObject({
        center: "!",
        caption: "",
        alert: true,
        lines: ["Not available right now"],
      });
    }
    expect(tileContent(entry("plex", null, "Couldn't connect"), NOW, "member")).toMatchObject({ caption: "out of reach", lines: ["CtrlCenter can’t reach it"] });
  });
});

describe("integrationTiles", () => {
  const sonarr = integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://s", apiKey: "k" });
  const qbit = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q" });
  const tile = (id: string, integration: string, visibility: "admin" | "members" | "public"): InstanceOf<"integration"> => ({
    ...newInstance("integration", id),
    integration,
    visibility,
  });
  const entry = (i: typeof sonarr) => ({
    id: i.id,
    type: i.type,
    label: "x",
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    data: SNAPSHOTS[i.type],
    error: null,
    at: NOW,
  });

  it("gives a guest only the public tiles, as public views without links", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const out = await integrationTiles(
      [tile("pub", "sonarr", "public"), tile("priv", "qb", "admin")],
      [sonarr, qbit],
      { access: asWho("visitor"), now: NOW }
    );
    expect(Object.keys(out)).toEqual(["pub"]);
    expect(out.pub.href).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("LEAK");
    // The admin-only integration was never even polled for the guest.
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual(["sonarr"]);
  });

  it("gives the admin every tile in full, with its Monitor link (#1178)", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const out = await integrationTiles(
      [tile("pub", "sonarr", "public"), tile("priv", "qb", "admin")],
      [sonarr, qbit],
      { access: asWho("admin"), now: NOW }
    );
    expect(out.priv).toMatchObject({ label: "qBittorrent", href: "/admin/integrations/qb", state: "live" });
    expect(JSON.stringify(out.priv)).toContain("LEAK");
    // An admin gets everything, a tile for everyone too.
    expect(out.pub).toMatchObject({ href: "/admin/integrations/sonarr" });
    expect(JSON.stringify(out.pub)).toContain("LEAK");
    expect(out.pub.newTab).toBeUndefined();
  });

  // #1171's review: each of a board's tiles is read alone, and a Gluetun's
  // read lost the client it guards, which its admin tile says.
  it("reads what an admin's Gluetun guards with it, and not for anyone else", async () => {
    const vpn = integrationSchema.parse({ id: "vpn", type: "gluetun", url: "http://g" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof qbit)[]) => list.map((i) => ({ ...entry(i), data: null, error: "Couldn't connect" })));
    const tiles = [tile("g", "vpn", "public")];
    await integrationTiles(tiles, [vpn, qbit], { access: asWho("admin"), now: NOW });
    expect(getMonitorSnapshot.mock.lastCall![0].map((i: { id: string }) => i.id)).toEqual(["vpn", "qb"]);
    const admin = await integrationTiles(tiles, [vpn, qbit], { access: asWho("admin"), now: NOW });
    expect(Object.keys(admin)).toEqual(["g"]);
    await integrationTiles(tiles, [vpn, qbit], { access: asWho("visitor"), now: NOW });
    expect(getMonitorSnapshot.mock.lastCall![0].map((i: { id: string }) => i.id)).toEqual(["vpn"]);
  });

  // #1169: a member or a visitor got a dashed "Off · Turned off" tile they
  // could do nothing with.
  it("leaves a turned-off or unset integration's tile to the admin", async () => {
    const off = integrationSchema.parse({ id: "off", type: "sonarr", url: "http://s", apiKey: "k", enabled: false });
    const unset = integrationSchema.parse({ id: "unset", type: "qbittorrent", url: "" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof off)[]) =>
      list.map((i) => ({ ...entry(i), configured: false, enabled: i.enabled, urlSet: i.url !== "", data: null }))
    );
    const tiles = [tile("o", "off", "public"), tile("u", "unset", "members")];
    for (const who of ["visitor", "member"] as const) {
      expect(await integrationTiles(tiles, [off, unset], { access: asWho(who), now: NOW })).toEqual({});
    }
    const admin = await integrationTiles(tiles, [off, unset], { access: asWho("admin"), now: NOW });
    expect(admin.o).toMatchObject({ state: "disabled", lines: ["Turned off"] });
    expect(admin.u).toMatchObject({ state: "unconfigured" });
  });

  // #1169: an admin's Deluge tile left the board for Deluge, in the same
  // tab, where its card's Open opens a tab of its own.
  it("sends the admin to a lighter integration in a tab of its own", async () => {
    const deluge = integrationSchema.parse({ id: "deluge", type: "deluge", url: "http://d", password: "p" });
    const exporter = integrationSchema.parse({ id: "node", type: "nodeexporter", url: "http://n" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof deluge)[]) =>
      list.map((i) => ({ ...entry(i), data: null, error: "Couldn't connect" }))
    );
    const tiles = [tile("d", "deluge", "public"), tile("n", "node", "public")];
    const admin = await integrationTiles(tiles, [deluge, exporter], { access: asWho("admin"), now: NOW });
    expect(admin.d).toMatchObject({ href: "/admin/integrations/deluge", newTab: true });
    // One with no page of its own goes to its settings, here.
    expect(admin.n.newTab).toBeUndefined();
    const guest = await integrationTiles(tiles, [deluge, exporter], { access: asWho("visitor"), now: NOW });
    expect(guest.d.href).toBeUndefined();
    expect(guest.d.newTab).toBeUndefined();
    // One with no address yet goes to its settings too.
    getMonitorSnapshot.mockImplementation(async (list: (typeof deluge)[]) => list.map((i) => ({ ...entry(i), configured: false, urlSet: false, data: null })));
    expect((await integrationTiles(tiles, [deluge, exporter], { access: asWho("admin"), now: NOW })).d.newTab).toBeUndefined();
  });

  // #804: the board's Sonarr tile showed a green dot with an indexer down;
  // #1165's try-out: a members' tile said "1 torrent has errored" beside one.
  it("marks a tile whose trouble is all amber for anyone signed in, and leaves a visitor's as it was", async () => {
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), data: warning })));
    const widgets = [tile("pub", "sonarr", "public"), tile("mem", "sonarr", "members"), tile("priv", "sonarr", "admin")];
    const admin = await integrationTiles(widgets, [sonarr], { access: asWho("admin"), now: NOW });
    expect([admin.pub.warn, admin.mem.warn, admin.priv.warn]).toEqual([true, true, true]);
    const member = await integrationTiles(widgets, [sonarr], { access: asWho("member"), now: NOW });
    expect([member.pub.warn, member.mem.warn]).toEqual([true, true]);
    expect(member.pub.lines).toContain("1 warning");
    expect(JSON.stringify(member)).not.toContain("LEAK");
    // Not what a visitor learns of a service's health (#935, #1176).
    const visitor = await integrationTiles(widgets, [sonarr], { access: asWho("visitor"), now: NOW });
    expect(visitor.pub.warn).toBeUndefined();
    expect(visitor.pub.lines).not.toContain("1 warning");
    expect(JSON.stringify(visitor)).not.toContain("LEAK");
    // The fixtures' Sonarr has a health error: red, not amber.
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const red = await integrationTiles([tile("mem", "sonarr", "members")], [sonarr], { access: asWho("member"), now: NOW });
    expect(red.mem).toMatchObject({ alert: true });
    expect(red.mem.warn).toBeUndefined();
  });

  // Its second try-out: qBittorrent's members' tile went amber over
  // "5 seeding · 1 paused", with nothing saying why.
  it("says why a members' tile is amber by count, naming nothing", async () => {
    const errored = {
      ...(SNAPSHOTS.qbittorrent as object),
      counts: { total: 7, downloading: 0, seeding: 5, paused: 1, errored: 2 },
      errored: [{ hash: "h1", name: L("torrent-a") }, { hash: "h2", name: L("torrent-b") }],
      stalled: [],
    };
    getMonitorSnapshot.mockImplementation(async (list: (typeof qbit)[]) => list.map((i) => ({ ...entry(i), data: errored })));
    const widgets = [tile("mem", "qb", "members"), tile("pub", "qb", "public"), tile("priv", "qb", "admin")];
    const member = await integrationTiles(widgets, [qbit], { access: asWho("member"), now: NOW });
    expect(member.mem).toMatchObject({ warn: true });
    expect(member.mem.lines[0]).toBe("2 errored torrents");
    expect(member.mem.lines.length).toBeLessThanOrEqual(3);
    // A tile for everyone the same, for a member (#1178).
    expect(member.pub).toEqual(member.mem);
    expect(JSON.stringify(member)).not.toContain("LEAK");
    // Not a visitor's, which isn't amber (#935, #1176), nor the admin's,
    // whose lines name them.
    const visitor = await integrationTiles(widgets, [qbit], { access: asWho("visitor"), now: NOW });
    expect(visitor.pub.warn).toBeUndefined();
    expect(visitor.pub.lines).not.toContain("2 errored torrents");
    const admin = await integrationTiles(widgets, [qbit], { access: asWho("admin"), now: NOW });
    expect(admin.priv.lines).not.toContain("2 errored torrents");
  });

  // #1176: a visitor's Deluge tile said "1 torrent has errored" beside a
  // green dot. What's worth a look is for those signed in.
  it("leaves a lighter one's amber lines out of a visitor's tile, and keeps its red ones", () => {
    const deluge = (warn: boolean) =>
      ({ id: "d", type: "deluge", label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: NOW,
        data: { fields: [{ label: "Downloading", value: "2", number: 2 }], share: null, trouble: [{ rule: 0, text: "1 torrent has errored", warn }] } }) as unknown as MonitorEntry;
    expect(tileContent(deluge(true), NOW, "public").lines).toEqual(["Connected"]);
    expect(tileContent(deluge(true), NOW, "member").lines).toEqual(["1 torrent has errored"]);
    expect(tileContent(deluge(false), NOW, "public")).toMatchObject({ alert: true, lines: ["1 torrent has errored"] });
  });

  // #1160: a rule's names can be internal addresses. What each lighter
  // service really answered, its names swapped for markers, reaches nobody
  // but an admin, on a tile set to anyone.
  it("tells only an admin which server, check or target a lighter one is about", async () => {
    const dir = path.join(process.cwd(), "lib/services/catalog/checked");
    const snaps = new Map(
      LITE_IDS.flatMap((id) => {
        const { replies } = JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8"));
        const data = mapLiteSnapshot(LITE_CATALOG[id], replies);
        return data.trouble.some((t) => t.names) ? [[id, { ...data, trouble: data.trouble.map((t) => (t.names ? { ...t, names: L(t.names), found: t.found?.map(L) } : t)) }] as const] : [];
      })
    );
    expect([...snaps.keys()].sort()).toEqual(["autobrr", "beszel", "caddy", "gatus", "grafana", "healthchecks", "lidarr", "prometheus", "prowlarr", "traefik"]);
    const list = [...snaps.keys()].map((type) => integrationSchema.parse({ id: type, type, url: "http://x", apiKey: "k" }));
    getMonitorSnapshot.mockImplementation(async (wanted: typeof list) => wanted.map((i) => ({ ...entry(i as typeof sonarr), data: snaps.get(i.type as LiteServiceId) })));
    const tiles = list.flatMap((i) => (["public", "members"] as const).map((v) => tile(`${i.id}-${v}`, i.id, v)));
    const visitor = await integrationTiles(tiles, list, { access: asWho("visitor"), now: NOW });
    const member = await integrationTiles(tiles, list, { access: asWho("member"), now: NOW });
    expect(Object.keys(visitor)).toHaveLength(list.length);
    expect(Object.keys(member)).toHaveLength(tiles.length);
    expect(JSON.stringify([visitor, member])).not.toContain("LEAK");
    const admin = await integrationTiles(tiles, list, { access: asWho("admin"), now: NOW });
    for (const i of list) expect(JSON.stringify(admin[`${i.id}-public`]), i.id).toContain("LEAK");
  });

  it("skips a tile with no integration picked, or a gone one, without polling", async () => {
    const out = await integrationTiles([tile("a", "", "public"), tile("b", "gone", "public")], [sonarr], {
      access: asWho("admin"),
      now: NOW,
    });
    expect(out).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("knows which tiles a guest may receive", () => {
    expect(shownToGuests(tile("a", "s", "public"))).toBe(true);
    expect(shownToGuests(tile("a", "s", "members"))).toBe(false);
    expect(shownToGuests(tile("a", "s", "admin"))).toBe(false);
  });

  // #1165
  it("knows which tiles each viewer may receive", () => {
    const seen = (who: "admin" | "member" | "visitor") =>
      (["admin", "members", "public"] as const).filter((v) => tileShownTo(tile("a", "s", v), asWho(who)));
    expect(seen("visitor")).toEqual(["public"]);
    expect(seen("member")).toEqual(["members", "public"]);
    expect(seen("admin")).toEqual(["admin", "members", "public"]);
  });

  // #1165's try-out: Tautulli set to Everyone gave a member less than set
  // to Members. The maintainer's ladder (#1178): Everyone, Members and
  // Admins nest, and each viewer sees any tile at their own level.
  it("builds a tile at the viewer's level, whatever it's set to", () => {
    expect((["visitor", "member", "admin"] as const).map((who) => viewOf(asWho(who)))).toEqual(["public", "member", "admin"]);
  });

  it("gives a member the members' tile without a link, amber when it's worth a look, and never polls an admin's", async () => {
    const plex = integrationSchema.parse({ id: "plex", type: "plex", url: "http://p", token: "t" });
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) =>
      list.map((i) => ({ ...entry(i), data: i.type === "sonarr" ? warning : SNAPSHOTS[i.type] }))
    );
    const widgets = [tile("media", "plex", "members"), tile("arr", "sonarr", "members"), tile("priv", "qb", "admin"), tile("all", "plex", "public")];
    const out = await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("member"), now: NOW });
    expect(Object.keys(out)).toEqual(["media", "arr", "all"]);
    // The fixture's two streams with one title read, one transcoding.
    // Its third try-out: "and 1 more · 1 transcode" read as the one more.
    expect(out.media).toMatchObject({ center: "2", caption: "streams", lines: ["LEAK-title", "and 1 more"], arc: "1 of 2 transcoding" });
    expect(out.media.href).toBeUndefined();
    expect(out.arr.warn).toBe(true);
    // A tile for everyone shows them the same (#1178); a visitor gets
    // only its counts.
    expect(out.all).toEqual(out.media);
    expect((await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("visitor"), now: NOW })).all).toMatchObject({ lines: [], arc: "1 of 2 transcoding" });
    expect(JSON.stringify(out).replaceAll("LEAK-title", "")).not.toContain("LEAK");
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual(["plex", "sonarr"]);
    // A visitor gets neither.
    getMonitorSnapshot.mockClear();
    expect(await integrationTiles(widgets.slice(0, 2), [plex, sonarr], { access: asWho("visitor"), now: NOW })).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
    const admin = await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("admin"), now: NOW });
    // The admin gets the Monitor's own tile, everything in it (#1178).
    const plexEntry = { ...entry(plex as unknown as typeof sonarr), data: SNAPSHOTS.plex } as MonitorEntry;
    expect(admin.media).toMatchObject({ ...tileContent(plexEntry, NOW, "admin"), href: "/admin/integrations/plex" });
    expect(admin.arr.warn).toBe(true);
  });

  // #1183: what a viewer sees of a tile is their set's to say, tile by tile.
  it("shows each viewer what their set gives, and doesn't read a tile their set has no counts for", async () => {
    const plex = integrationSchema.parse({ id: "plex", type: "plex", url: "http://p", token: "t" });
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), data: i.type === "sonarr" ? warning : SNAPSHOTS[i.type] })));
    const widgets = [tile("media", "plex", "public"), tile("arr", "sonarr", "public"), tile("theirs", "plex", "members")];
    const as = (who: "member" | "visitor", ...can: Permission[]) => integrationTiles(widgets, [plex, sonarr], { access: { who, can: new Set(can) }, now: NOW });

    const playing = await as("visitor", "counts", "playing");
    expect(Object.keys(playing)).toEqual(["media", "arr"]);
    expect(playing.media.lines).toEqual(["LEAK-title", "and 1 more"]);
    expect(playing.arr.warn).toBeUndefined();
    expect(playing.arr.lines).not.toContain("1 warning");

    const health = await as("visitor", "counts", "health");
    expect(health.media.lines).toEqual([]);
    expect(health.arr).toMatchObject({ warn: true });
    expect(health.arr.lines).toContain("1 warning");

    // A member whose set has neither gets a visitor's view, of the tiles that are theirs.
    const plain = await as("member", "counts");
    expect(Object.keys(plain)).toEqual(["media", "arr", "theirs"]);
    expect(plain.theirs.lines).toEqual([]);
    expect(plain.arr.warn).toBeUndefined();
    // Whatever the set, no one, no server and no error is named.
    for (const seen of [playing, health, plain]) expect(JSON.stringify(seen).replaceAll("LEAK-title", "")).not.toContain("LEAK");

    getMonitorSnapshot.mockClear();
    expect(await as("member", "playing", "health")).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });
});
