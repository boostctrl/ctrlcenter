import { describe, it, expect } from "vitest";
import type { ArrHealthItem } from "@/lib/services/arr";
import { GLANCES, PUBLIC_GLANCES, arrWeek, liteGlance } from "./glances";

const NOW = Date.parse("2026-11-14T12:00:00Z");

// An *arr instance with nothing landed this week, so the tile falls back to
// its schedule and health lines.
const quiet = (health: ArrHealthItem["type"][]) => ({
  upcoming: [],
  recent: [],
  health: health.map((type) => ({ type, message: `a ${type}` })),
});

describe("Sonarr and Radarr glance health line", () => {
  // #491: every health entry was counted as a warning, errors and notices too.
  it("counts errors as errors, not warnings", () => {
    const g = GLANCES.sonarr(quiet(["error"]), NOW);
    expect(g.alert).toBe(true);
    expect(g.lines).toEqual(["No recent activity", "1 error"]);
  });

  it("counts only warnings as warnings", () => {
    expect(GLANCES.radarr(quiet(["warning", "notice", "warning"]), NOW).lines).toEqual([
      "No recent activity",
      "2 warnings",
    ]);
  });

  it("leaves a notice out of the count", () => {
    const g = GLANCES.sonarr(quiet(["notice"]), NOW);
    expect(g.alert).toBe(false);
    expect(g.lines).toEqual(["No recent activity"]);
  });

  // #850: "6 upcomings".
  it("says how many are upcoming without an s", () => {
    const d = { ...quiet([]), upcoming: Array.from({ length: 6 }, () => ({})) } as unknown as Parameters<typeof GLANCES.sonarr>[0];
    expect(GLANCES.sonarr(d, NOW).lines).toEqual(["6 upcoming"]);
    expect(PUBLIC_GLANCES.sonarr(d, NOW).lines).toContain("6 upcoming");
  });
});

// #205: the VPN guard's card.
describe("Gluetun's glance", () => {
  const client = { id: "qb", label: "qBittorrent", transferring: true, active: 3, address: { v4: "203.0.113.42", v6: null } };
  const up = { tunnel: "running" as const, publicIp: "203.0.113.42", location: "Amsterdam, Netherlands", forwardedPort: 51413 };

  it("shows where the tunnel comes out, what is behind it and the forwarded port", () => {
    expect(GLANCES.gluetun({ ...up, guarding: client }, NOW)).toEqual({
      center: "VPN",
      caption: "tunnel up",
      ring: 1,
      alert: false,
      lines: ["203.0.113.42 · Amsterdam, Netherl…", "qBittorrent: moving data", "Port 51413 forwarded"],
    });
    expect(GLANCES.gluetun({ ...up, forwardedPort: null }, NOW).lines).toEqual(["203.0.113.42 · Amsterdam, Netherl…"]);
  });

  it("is loud when torrents move while the tunnel is down", () => {
    const g = GLANCES.gluetun({ tunnel: "stopped", publicIp: null, location: null, forwardedPort: null, guarding: client }, NOW);
    expect(g).toMatchObject({ center: "!", caption: "tunnel down", ring: 1, alert: true });
    expect(g.lines).toEqual(["VPN is down", "⚠ qBittorrent is moving data"]);
  });

  it("is loud when the client moves data from another address, and calm when it only last saw one", () => {
    const elsewhere = { ...client, address: { v4: "198.51.100.7", v6: null } };
    const exposed = GLANCES.gluetun({ ...up, guarding: elsewhere }, NOW);
    expect(exposed).toMatchObject({ center: "!", caption: "exposed", ring: 1, alert: true });
    expect(exposed.lines[1]).toBe("⚠ qBittorrent isn't behind it");
    const idle = GLANCES.gluetun({ ...up, guarding: { ...elsewhere, transferring: false } }, NOW);
    expect(idle).toMatchObject({ center: "VPN", caption: "tunnel up", ring: 1, alert: false });
    expect(idle.lines[1]).toBe("qBittorrent: 3 torrents running");
  });
});

// #702: the card counted the rows its list keeps, 14 at most.
describe("Sonarr and Radarr's week", () => {
  const HOUR = 3_600_000;
  const recent = Array.from({ length: 14 }, (_, i) => ({ title: `Show ${i}`, subtitle: "", event: "grabbed" as const, at: NOW - (i + 1) * HOUR }));
  const week = Array.from({ length: 20 }, (_, i) => ({ event: i % 2 ? ("grabbed" as const) : ("imported" as const), at: NOW - (i + 1) * HOUR }));

  it("counts every grab and import of the week, not the list's rows", () => {
    const d = { upcoming: [], recent, week, health: [] };
    expect(GLANCES.sonarr(d, NOW).center).toBe("20");
    expect(arrWeek(d, NOW)).toMatchObject({ thisWeek: 20, grabbed: 10, imported: 10 });
  });

  it("counts the list's rows when the week couldn't be read", () => {
    expect(arrWeek({ upcoming: [], recent, health: [] }, NOW).thisWeek).toBe(14);
  });

  // #752: the days were the browser's, whatever zone the viewer chose.
  it("puts each grab on its day in the zone given", () => {
    // Friday 3 PM in Chicago, already Saturday 5 AM in Tokyo. The import
    // came at 9 AM Friday in Chicago, 11 PM Friday in Tokyo.
    const now = Date.parse("2026-07-10T20:00:00Z");
    const d = {
      upcoming: [],
      recent: [],
      health: [],
      week: [
        { event: "imported" as const, at: Date.parse("2026-07-10T14:00:00Z") },
        { event: "grabbed" as const, at: Date.parse("2026-07-10T19:00:00Z") },
      ],
    };
    expect(arrWeek(d, now, "America/Chicago").values.slice(-2)).toEqual([0, 2]);
    expect(arrWeek(d, now, "Asia/Tokyo").values.slice(-2)).toEqual([1, 1]);
    // A board tile, built on the server, takes the site's zone the same way.
    expect(GLANCES.sonarr(d, now, "Asia/Tokyo").visual).toEqual({ kind: "days", values: [0, 0, 0, 0, 0, 1, 1] });
  });
});

// #723: devices allowed offline, like Wi-Fi cameras that come and go, aren't
// trouble on the tile.
describe("UniFi's glance", () => {
  const unifi = (disconnected: number, allowed?: number) => ({
    internet: { up: true, isp: "Fiber", wanIp: null, latencyMs: 9, downRate: null, upRate: null },
    clients: { total: 20, wireless: 15, wired: 5, guests: 0 },
    devices: { online: 10, disconnected, pending: 0, ...(allowed !== undefined ? { allowed } : {}) },
    issues: [],
  });

  it("says devices are down past the number allowed offline, and not before", () => {
    expect(GLANCES.unifi(unifi(2), NOW)).toMatchObject({ alert: true, lines: ["15 wifi · 5 wired", "Fiber · 9 ms", "2 devices down"] });
    expect(GLANCES.unifi(unifi(2, 2), NOW)).toMatchObject({ alert: false, lines: ["15 wifi · 5 wired", "Fiber · 9 ms", "10 devices online · 2 offline"] });
    expect(GLANCES.unifi(unifi(3, 2), NOW).alert).toBe(true);
    expect(PUBLIC_GLANCES.unifi(unifi(2, 2), NOW).alert).toBe(false);
    expect(PUBLIC_GLANCES.unifi(unifi(3, 2), NOW).alert).toBe(true);
  });
});

describe("qBittorrent glance", () => {
  const torrent = (name: string, state: string, progress = 0.42) => ({ hash: name, name, state, progress, eta: 600, size: 1, dlspeed: 0, upspeed: 0, ratio: 0, category: "" });
  const qb = (torrents: ReturnType<typeof torrent>[], counts: Partial<{ downloading: number; seeding: number; paused: number; errored: number; stalled: number }>) =>
    GLANCES.qbittorrent(
      {
        counts: { total: torrents.length, downloading: 0, seeding: 0, paused: 0, errored: 0, stalled: 0, ...counts },
        torrents,
        downSpeed: 1_000_000,
        upSpeed: 0,
      } as unknown as Parameters<typeof GLANCES.qbittorrent>[0],
      NOW
    );

  it("shows the headline download's progress", () => {
    const g = qb([torrent("Debian 13", "downloading")], { downloading: 1 });
    expect(g.lines.slice(1)).toEqual(["Debian 13", "42% · 10m"]);
  });

  // #722, reopened: the stalled and errored line went while anything downloaded.
  it("says what is stalled or errored while others download", () => {
    const g = qb(
      [torrent("Debian 13", "downloading"), torrent("Fedora", "downloading"), torrent("Arch", "stalled"), torrent("Mint", "error")],
      { downloading: 2, stalled: 1, errored: 1 }
    );
    expect(g).toMatchObject({ center: "2", caption: "downloading" });
    expect(g.lines.slice(1)).toEqual(["Debian 13", "1 stalled · 1 errored"]);
  });

  it("says it when nothing downloads", () => {
    const g = qb([torrent("Arch", "stalled"), torrent("Mint", "seeding", 1)], { stalled: 1, seeding: 1 });
    expect(g.lines.slice(1)).toEqual(["1 seeding · 0 paused", "1 stalled"]);
  });
});

// #755's try-out: "7 up" beside "1 monitor is down" was drawn red. The
// trouble is still an alert (the deck's list, the ring, the Overview), but a
// calm one, so the good headline isn't.
describe("a lighter integration's tile", () => {
  const fields = [
    { label: "Up", value: "7", number: 7 },
    { label: "Down", value: "1", number: 1 },
  ];
  it("raises its trouble as a calm alert", () => {
    const g = liteGlance({ fields, share: null, trouble: [{ rule: 0, text: "1 monitor is down" }] });
    expect(g).toMatchObject({ center: "7", alert: true, calm: true, trouble: "1 monitor is down" });
  });
  it("is neither without trouble", () => {
    const g = liteGlance({ fields, share: null, trouble: [] });
    expect(g.alert).toBeUndefined();
    expect(g.calm).toBeUndefined();
  });
});
