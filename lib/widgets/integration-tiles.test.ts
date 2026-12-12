import { afterEach, describe, expect, it, vi } from "vitest";

// Board tiles for integrations (#301). The security property: a tile set to
// "Everyone" is built only from counts and states, so nothing identifying in
// a service's snapshot — names, titles, hosts, users, domains, messages —
// ever reaches a public board.
const { getMonitorSnapshot } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn() }));
vi.mock("../monitor", () => ({ getMonitorSnapshot }));

import { PUBLIC_GLANCES, GLANCES, tileContent } from "@/components/monitor/glances";
import { integrationTiles, shownToGuests } from "./integration-tiles";
import { integrationSchema, newInstance, type InstanceOf } from "../schema";
import { LITE_IDS, SERVICE_IDS, type ServiceId } from "../services/ids";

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
  // labels, and its rules' own sentences: nothing the service named.
  ...Object.fromEntries(
    LITE_IDS.map((id) => [
      id,
      {
        fields: [
          { label: "Blocked", value: "12.5%", number: 12.5 },
          { label: "Clients", value: "8", number: 8 },
        ],
        share: 0.125,
        trouble: [{ rule: 0, text: "Blocking is off" }],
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

describe("integrationTiles", () => {
  const sonarr = integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://s", apiKey: "k" });
  const qbit = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q" });
  const tile = (id: string, integration: string, visibility: "admin" | "public"): InstanceOf<"integration"> => ({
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
      { isAdmin: false, now: NOW }
    );
    expect(Object.keys(out)).toEqual(["pub"]);
    expect(out.pub.href).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("LEAK");
    // The admin-only integration was never even polled for the guest.
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual(["sonarr"]);
  });

  it("gives the admin both, the private one in full with its Monitor link", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const out = await integrationTiles(
      [tile("pub", "sonarr", "public"), tile("priv", "qb", "admin")],
      [sonarr, qbit],
      { isAdmin: true, now: NOW }
    );
    expect(out.priv).toMatchObject({ label: "qBittorrent", href: "/admin/integrations/qb", state: "live" });
    expect(JSON.stringify(out.priv)).toContain("LEAK");
    // A public tile reads the same for the admin as for visitors.
    expect(JSON.stringify(out.pub)).not.toContain("LEAK");
  });

  // #804: the board's Sonarr tile showed a green dot with an indexer down.
  it("marks a signed-in tile whose trouble is all amber, and leaves a public one as it was", async () => {
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), data: warning })));
    const out = await integrationTiles([tile("pub", "sonarr", "public"), tile("priv", "sonarr", "admin")], [sonarr], { isAdmin: true, now: NOW });
    expect(out.pub.warn).toBeUndefined();
    expect(out.pub.lines).not.toContain("1 warning");
    expect(JSON.stringify(out.pub)).not.toContain("LEAK");
    expect(out.priv.warn).toBe(true);
    // The fixtures' Sonarr has a health error: red, not amber.
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const red = await integrationTiles([tile("pub", "sonarr", "public")], [sonarr], { isAdmin: false, now: NOW });
    expect(red.pub.warn).toBeUndefined();
  });

  it("skips a tile with no integration picked, or a gone one, without polling", async () => {
    const out = await integrationTiles([tile("a", "", "public"), tile("b", "gone", "public")], [sonarr], {
      isAdmin: true,
      now: NOW,
    });
    expect(out).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("knows which tiles a guest may receive", () => {
    expect(shownToGuests(tile("a", "s", "public"))).toBe(true);
    expect(shownToGuests(tile("a", "s", "admin"))).toBe(false);
  });
});
