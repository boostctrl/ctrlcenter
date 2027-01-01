import { describe, it, expect } from "vitest";
import type { ArrHealthItem } from "@/lib/services/arr";
import type { MonitorEntry } from "@/lib/monitor";
import { GLANCES, PUBLIC_GLANCES, arrWeek, liteGlance, tileContent, withRest } from "./glances";
import { LITE_CATALOG } from "@/lib/services/catalog";
import { listNames } from "@/lib/services/catalog/schema";
import { mapLiteSnapshot } from "@/lib/services/lite";
import type { LiteSnapshot } from "@/lib/services/registry";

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
    // The list has the soonest six of them.
    expect(GLANCES.sonarr({ ...d, coming: 20 }, NOW).lines).toEqual(["20 upcoming"]);
    expect(PUBLIC_GLANCES.sonarr({ ...d, coming: 20 }, NOW).lines).toContain("20 upcoming");
    expect(PUBLIC_GLANCES.sonarr({ ...quiet([]), unread: ["calendar"] }, NOW).lines).toContain("Couldn't read its calendar");
  });
});

// Its history unread, it said "0 this week" and "No recent activity".
it("doesn't say nothing landed in Sonarr or Radarr when their history couldn't be read", () => {
  const d = { ...quiet(["warning"]), unread: ["history" as const] };
  expect(GLANCES.sonarr(d, NOW)).toMatchObject({ center: "–", lines: ["Couldn't read its history", "1 warning"] });
  expect(PUBLIC_GLANCES.radarr(d, NOW)).toMatchObject({ center: "–", lines: ["Couldn't read its history", "Nothing upcoming"] });
  // Known to be none, it still says so.
  expect(PUBLIC_GLANCES.radarr(quiet([]), NOW)).toMatchObject({ center: "0", lines: ["Nothing grabbed or imported", "Nothing upcoming"] });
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

  it("says a port that isn't the client's in place of the one forwarded (#802)", () => {
    const line = (listensOn: number, over = {}) => GLANCES.gluetun({ ...up, ...over, guarding: { ...client, listensOn } }, NOW).lines[2];
    expect([line(51413), line(6881)]).toEqual(["Port 51413 forwarded", "qBittorrent isn't on port 51413"]);
    const two = { forwardedPorts: [51413, 51414] };
    expect([line(51414, two), line(6881, two)]).toEqual(["Ports 51413 and 51414 forwarded", "qBittorrent isn't on its port"]);
    // To an admin alone.
    expect(PUBLIC_GLANCES.gluetun({ ...up, guarding: { ...client, listensOn: 6881 } }, NOW).lines).toEqual(["Connected"]);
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

  // "Connected" beside "tunnel up", "VPN is down" beside "tunnel down" (#1355).
  it("tells a visitor whether it's up once", () => {
    expect(PUBLIC_GLANCES.gluetun({ ...up, guarding: client }, NOW)).toMatchObject({ center: "VPN", caption: "", lines: ["Connected"] });
    expect(PUBLIC_GLANCES.gluetun({ ...up, tunnel: "stopped", guarding: null } as never, NOW)).toMatchObject({ center: "!", caption: "", alert: true, lines: ["VPN is down"] });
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
    expect(GLANCES.sonarr(d, now, "Asia/Tokyo").visual).toEqual({ kind: "days", values: [0, 0, 0, 0, 0, 1, 1], days: expect.any(Array) });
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
    expect(GLANCES.unifi(unifi(2), NOW)).toMatchObject({ alert: true, lines: ["Fiber · 9 ms", "2 devices down"], arc: "15 wifi · 5 wired" });
    expect(GLANCES.unifi(unifi(2, 2), NOW)).toMatchObject({ alert: false, lines: ["Fiber · 9 ms", "10 devices online · 2 offline"], arc: "15 wifi · 5 wired" });
    expect(GLANCES.unifi(unifi(3, 2), NOW).alert).toBe(true);
    expect(PUBLIC_GLANCES.unifi(unifi(2, 2), NOW).alert).toBe(false);
    expect(PUBLIC_GLANCES.unifi(unifi(3, 2), NOW).alert).toBe(true);
    // Its ring is the clients on wifi, which a device down doesn't make red.
    for (const g of [GLANCES, PUBLIC_GLANCES]) {
      expect(g.unifi(unifi(3, 2), NOW).calm).toBe(true);
      expect(g.unifi({ ...unifi(0), internet: { ...unifi(0).internet, up: false } }, NOW)).toMatchObject({ alert: true, calm: false });
    }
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

// #1415: a container's update is news. Nothing turns amber for it, and which
// containers they are is an admin's to know.
it("names what's news to an admin, and holds nothing against the service for it", () => {
  const at = (audience: "admin" | "public", ...updates: string[]) =>
    liteGlance(
      mapLiteSnapshot(LITE_CATALOG.wud, {
        app: {},
        containers: ["jellyfin", "mealie"].map((name) => ({ name, displayName: name, updateAvailable: updates.includes(name), result: { tag: "9.9" }, updateKind: { remoteValue: "9.9" } })),
      }),
      audience
    );
  expect(at("admin", "jellyfin")).toEqual({ center: "1", caption: "update", lines: ["jellyfin 9.9", "Containers 2"] });
  expect(at("admin", "jellyfin", "mealie").lines).toEqual(["jellyfin 9.9, mealie 9.9", "Containers 2"]);
  expect(at("public", "jellyfin")).toEqual({ center: "1", caption: "update", lines: ["Containers 2"] });
  expect(at("admin").lines).toEqual(["Everything is up to date", "Containers 2"]);
  // Under one that couldn't be checked, its names read as more of those.
  const container = (name: string, over: object) => ({ name, displayName: name, updateAvailable: false, ...over });
  const update = { updateAvailable: true, result: { tag: "10.11.2" }, updateKind: { remoteValue: "10.11.2" } };
  const mixed = { app: {}, containers: [container("immich", { error: { message: "no" } }), ...["jellyfin", "mealie", "vikunja"].map((n) => container(n, update))] };
  const lines = liteGlance(mapLiteSnapshot(LITE_CATALOG.wud, mixed), "admin").lines;
  expect(lines).toEqual(["1 container couldn't be checked", "immich", "New: jellyfin 10.11.2 and 2 more"]);
  mixed.containers[1].displayName = "a-container-with-a-long-name";
  expect(liteGlance(mapLiteSnapshot(LITE_CATALOG.wud, mixed), "admin").lines[2]).toMatch(/^New: a-container-wi.*… and 2 more$/);
  expect(liteGlance(mapLiteSnapshot(LITE_CATALOG.wud, mixed), "admin").lines[2].length).toBeLessThanOrEqual(34);
});

// #1419: during a first scan its card said "Songs 312" and "Last scan 3d ago",
// as if the music had gone.
describe("Navidrome's card", () => {
  const HOUR = 3_600_000;
  const card = (scan: object, audience: "admin" | "member" | "public" = "admin") =>
    liteGlance(
      mapLiteSnapshot(LITE_CATALOG.navidrome, {
        scan: { "subsonic-response": { scanStatus: { count: 312, ...scan } } },
        playing: { "subsonic-response": { nowPlaying: {} } },
      }),
      audience
    );
  const lastScan = new Date(Date.now() - 72 * HOUR).toISOString();

  it("says it's scanning while it is, to an admin", () => {
    expect(card({ scanning: false, lastScan }).lines).toEqual(["Songs 312", "Last scan 3d ago"]);
    expect(card({ scanning: true, lastScan }).lines).toEqual(["Songs 312", "Scanning now"]);
    // Its first, which was "Not scanned yet".
    expect(card({ scanning: true }).lines).toEqual(["Songs 312", "Scanning now"]);
    expect(card({ scanning: false }).lines).toEqual(["Songs 312", "Not scanned yet"]);
    for (const who of ["member", "public"] as const) expect(card({ scanning: true, lastScan }, who).lines).toEqual(["Songs 312", "Last scan 3d ago"]);
  });
});

describe("FreshRSS's card", () => {
  it("has no last article where it follows no feed", () => {
    const newest = `${Date.now() - 120_000}000`;
    const card = (feeds: number) =>
      liteGlance(
        mapLiteSnapshot(LITE_CATALOG.freshrss, {
          unread: { max: 0, unreadcounts: [{ id: "user/-/state/com.google/reading-list", count: 0, newestItemTimestampUsec: newest }] },
          feeds: { subscriptions: Array.from({ length: feeds }, (_, i) => ({ id: `feed/${i}` })) },
        }),
        "admin"
      ).lines;
    expect(card(1)).toEqual(["All read", "Feeds 1", "Last article 2m ago"]);
    expect(card(0)).toEqual(["All read", "Feeds 0", "Nothing fetched yet"]);
  });
});

// #1419: what a UPS's card says of a power cut, and of one that's charging, off
// or silent; and of several, whose the figures are.
describe("PeaNUT's card", () => {
  type Ups = { status: string; charge?: number; load?: number; left?: number };
  const card = (all: Record<string, Ups>, audience: "admin" | "member" | "public" = "admin") =>
    liteGlance(
      mapLiteSnapshot(LITE_CATALOG.peanut, {
        devices: Object.entries(all).map(([id, u]) => Object.fromEntries(Object.entries({ "peanut.device_id": id, "ups.status": u.status, "battery.charge": u.charge, "ups.load": u.load, "battery.runtime": u.left }).filter(([, v]) => v !== undefined))),
      }),
      audience
    );
  const full = { status: "OL", charge: 100, load: 12, left: 2_940 };
  const rack = { status: "OL", charge: 82, load: 8, left: 1_620 };

  it("says whose each figure is, of several, to an admin", () => {
    expect(card({ rack, office: full })).toMatchObject({ center: "82%", lines: ["Emptiest: rack", "Load 12% (office)", "Battery time 27m (rack)"] });
    expect(card({ rack, office: full }, "member").lines).toEqual(["Load 12%", "Battery time 27m"]);
    expect(card({ rack, office: full }, "public").lines).toEqual(["Load 12%", "Battery time 27m"]);
    expect(card({ rack }).lines).toEqual(["Load 8%", "Battery time 27m"]);
    // What's wrong comes first, and then the figures, names or not.
    const cut = { ...rack, status: "OB DISCHRG" };
    expect(card({ rack: cut, office: full }).lines).toEqual(["1 UPS is on battery: rack", "Load 8% (rack)", "Battery time 27m (rack)"]);
    // The others' are still theirs while one says nothing.
    expect(card({ rack, cellar: { status: "Device Unreachable" } }).lines).toEqual(["1 UPS doesn't answer: cellar", "Load 8% (rack)", "Battery time 27m (rack)"]);
  });

  // Its second try-out: 46% and 18m of the office's, which was charging, beside
  // "1 UPS is on battery: rack" at 82% with 27.
  it("has the figures of those on battery in a cut, and not the others'", () => {
    const cut = { ...rack, status: "OB DISCHRG" };
    const office = { status: "OL CHRG", charge: 46, load: 30, left: 1_080 };
    const half = card({ rack: cut, office });
    expect(half).toMatchObject({ center: "82%", ring: 0.82, lines: ["1 UPS is on battery: rack", "Load 8% (rack)", "Battery time 27m (rack)"] });
    expect(half).not.toHaveProperty("low");
    for (const who of ["member", "public"] as const) expect(card({ rack: cut, office }, who)).toMatchObject({ center: "82%", lines: ["1 UPS is on battery", "Load 8%", "Battery time 27m"] });
    // Of several of them, the emptiest and the first to run out.
    expect(card({ rack: cut, office, attic: { ...cut, charge: 60, left: 3_000 } }, "public")).toMatchObject({ center: "60%", lines: ["2 UPSes are on battery", "Load 8%", "Battery time 27m"] });
    // One that doesn't say has none, and not another's.
    expect(card({ rack: { status: "OB" }, office })).toMatchObject({ center: "–", lines: ["1 UPS is on battery: rack"] });
    expect(card({ rack, office })).toMatchObject({ center: "46%" });
  });

  // And an admin's lost the time left to the names, and never said which one
  // was nearly empty.
  it("keeps the time left in a cut, whatever it names, and says which is nearly empty", () => {
    const cut = { ...rack, status: "OB DISCHRG" };
    const low = { status: "OB DISCHRG LB", charge: 9, load: 34, left: 200 };
    expect(card({ rack: cut, office: { ...full, status: "OB" } }).lines).toEqual(["On battery: rack, office", "Load 12% (office)", "Battery time 27m (rack)"]);
    expect(card({ rack: cut, office: low, attic: cut }).lines).toEqual(["On battery: rack, office, attic", "Nearly empty: office", "Load 34% · Battery time 3m"]);
    expect(card({ ups: low }).lines).toEqual(["1 UPS is on battery: ups", "1 UPS battery is nearly empty: ups", "Load 34% · Battery time 3m"]);
    expect(card({ "Eaton 5E 850i in the cellar": low }).lines).toEqual(["On battery: Eaton 5E 850i in the…", "Nearly empty: Eaton 5E 850i in th…", "Load 34% · Battery time 3m"]);
    // A third thing to say waits, for whoever it is: the deck has it.
    const gone = { status: "Device Unreachable" };
    expect(card({ rack: cut, office: low, attic: gone }).lines).toEqual(["On battery: rack, office", "Nearly empty: office", "Load 34% · Battery time 3m"]);
    expect(card({ rack: cut, office: low, attic: gone }).trouble).toContain("2 UPSes are on battery: rack, office");
    expect(card({ rack: cut, office: low, attic: gone }, "public").lines).toEqual(["2 UPSes are on battery", "1 UPS battery is nearly empty", "Load 34% · Battery time 3m"]);
  });

  it("says when it's charging, until it's full", () => {
    const back = { status: "OL CHRG", charge: 40, load: 18, left: 840 };
    expect(card({ ups: back }).lines).toEqual(["Charging", "Load 18%", "Battery time 14m"]);
    // Nor is it anyone else's to know, as it wasn't.
    for (const who of ["member", "public"] as const) expect(card({ ups: back }, who).lines).toEqual(["Load 18%", "Battery time 14m"]);
    expect(card({ ups: { ...back, charge: 100 } }).lines).toEqual(["Load 18%", "Battery time 14m"]);
    expect(card({ ups: back, office: full }).lines[0]).toBe("Emptiest: ups, charging");
    expect(card({ ups: { ...back, status: "OB DISCHRG" } }).lines).toEqual(["1 UPS is on battery: ups", "Load 18%", "Battery time 14m"]);
  });

  it("isn't at 0% and well when it's switched off", () => {
    const off = { status: "OFF", charge: 0, load: 0, left: 0 };
    expect(card({ ups: off })).toMatchObject({ center: "–", lines: ["1 UPS is switched off: ups"] });
    expect(card({ ups: off }).ring).toBeUndefined();
    // Nor are its figures said for the one that's on.
    expect(card({ ups: off, rack })).toMatchObject({ center: "82%", lines: ["1 UPS is switched off: ups", "Load 8% (rack)", "Battery time 27m (rack)"] });
    expect(card({ ups: off }, "public").lines).toEqual(["Connected"]);
  });

  it("isn't sure of one that doesn't say how full it is", () => {
    expect(card({ ups: { status: "OL", load: 12 } })).toMatchObject({ center: "–", unsure: true, lines: ["Your UPS doesn't say how full", "Load 12%"] });
    expect(card({ ups: { status: "OL", load: 12 } }, "public")).toMatchObject({ unsure: true, lines: ["Load 12%"] });
    expect(card({ ups: { status: "OL", charge: 90, load: 12 } }).lines).toEqual(["Load 12%", "Your UPS doesn't say how long"]);
    expect(card({ ups: { status: "OB" } })).not.toHaveProperty("unsure");
    expect(card({ ups: rack })).not.toHaveProperty("unsure");
  });

  it("marks a battery that's low", () => {
    expect(card({ ups: { ...rack, charge: 21 } })).not.toHaveProperty("low");
    expect(card({ ups: { ...rack, charge: 20 } })).toMatchObject({ low: true });
    expect(card({ ups: { ...rack, status: "OB LB", charge: 12 } })).toMatchObject({ low: true, alert: true });
  });

  // For the wall screen, which has it under its clock: "1 UPS is on battery"
  // meant nothing to a guest, and of two it never said how long was left.
  it("says a power cut apart, for anyone at the wall, with the card's own figures and no name", () => {
    const cut = { status: "OB DISCHRG", charge: 62, load: 18, left: 870 };
    const low = { status: "OB LB", charge: 8, load: 18, left: 130 };
    const wall = (all: Parameters<typeof card>[0]) => {
      const said = card(all, "public").outages;
      for (const who of ["member", "admin"] as const) expect(card(all, who).outages).toEqual(said);
      return said;
    };
    expect(wall({ ups: cut })).toEqual(["On battery power: 62% full, about 14 minutes left"]);
    expect(wall({ ups: low })).toEqual(["On battery power: nearly empty, 8% full, about 2 minutes left"]);
    // Of several, the emptiest of those on battery, and the first to run out.
    expect(wall({ ups: cut, rack, attic: rack })).toEqual(["1 of 3 UPSes is on battery power: 62% full, about 14 minutes left"]);
    expect(wall({ ups: { ...cut, left: 3_600 }, rack: { ...cut, charge: 90 }, attic: rack })).toEqual(["2 of 3 UPSes are on battery power: 62% full, about 14 minutes left"]);
    expect(wall({ ups: cut, rack: low })).toEqual(["On battery power: nearly empty, 8% full, about 2 minutes left"]);
    // As far as they say.
    expect(wall({ ups: { status: "OB" } })).toEqual(["On battery power"]);
    expect(wall({ ups: { status: "OB LB", left: 130 } })).toEqual(["On battery power: nearly empty, about 2 minutes left"]);
    // Back on, and still nearly empty: nothing is running out.
    expect(wall({ ups: { ...low, status: "OL CHRG LB" } })).toEqual(["UPS battery nearly empty"]);
    expect(wall({ ups: { ...low, status: "OL CHRG LB" }, rack: cut, attic: rack })).toEqual(["1 of 3 UPSes is on battery power: 62% full, about 14 minutes left", "1 of 3 UPS batteries is nearly empty"]);
    expect(card({ ups: rack }, "public")).not.toHaveProperty("outages");
    for (const audience of ["public", "member"] as const) expect(JSON.stringify(card({ attic: cut, cellar: { ...cut, status: "OFF" } }, audience))).not.toMatch(/attic|cellar/);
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
  // #1131's try-out: a pause read "needs fixing" in red.
  it("says an amber rule's trouble without raising it, and a red one's beside it", () => {
    const paused = { rule: 0, text: "Downloads are paused", warn: true as const };
    const amber = liteGlance({ fields, share: null, trouble: [paused] });
    expect(amber.lines).toEqual(["Downloads are paused", "Down 1"]);
    expect(amber.alert).toBeUndefined();
    const g = liteGlance({ fields, share: null, trouble: [paused, { rule: 1, text: "1 monitor is down" }] });
    expect(g).toMatchObject({ alert: true, trouble: "1 monitor is down", lines: ["Downloads are paused", "1 monitor is down"] });
    // The count the trouble says isn't said again; one it doesn't is.
    expect(liteGlance({ fields, share: null, trouble: [{ rule: 1, text: "2 monitors are down" }] }).lines).toEqual(["2 monitors are down", "Down 1"]);
  });
  // #1159: Prometheus's "1 target is down" pushed "Targets 2" off the card.
  it("keeps every figure beside a problem, two to a line where they'd be cut off", () => {
    const four = [
      { label: "Up", value: "1", number: 1 },
      { label: "Targets", value: "2", number: 2 },
      { label: "Series", value: "1.2k", number: 1200 },
      { label: "Memory", value: "84 MB", number: 84 },
    ];
    const down = { rule: 0, text: "1 target is down" };
    const lines = (trouble: { rule: number; text: string }[], fields = four) => liteGlance({ fields, share: null, trouble }).lines;
    expect(lines([])).toEqual(["Targets 2", "Series 1.2k", "Memory 84 MB"]);
    expect(lines([down])).toEqual(["1 target is down", "Targets 2", "Series 1.2k · Memory 84 MB"]);
    expect(lines([down, { rule: 1, text: "1 critical alert is firing" }])).toEqual([
      "1 target is down",
      "1 critical alert is firing",
      // Whole, or not at all: a third would be cut.
      "Targets 2 · Series 1.2k",
    ]);
  });
  // #1159: "1 server is down behind it" over "Servers down 1".
  it("doesn't say a figure its problem has said, in the singular or not", () => {
    const fields = [
      { label: "Requests", value: "8", number: 8 },
      { label: "Servers down", value: "1", number: 1 },
      { label: "Routers", value: "12", number: 12 },
    ];
    const lines = (text: string) => liteGlance({ fields, share: null, trouble: [{ rule: 0, text }] }).lines;
    expect(lines("1 server is down behind it")).toEqual(["1 server is down behind it", "Routers 12"]);
    // Another count of the same words is another figure.
    expect(lines("11 servers are down behind it")).toEqual(["11 servers are down behind it", "Servers down 1", "Routers 12"]);
  });
  // #1355: "1 critical alert" beside Netdata's "1 critical", and Scrutiny's
  // "1 drive is failing SMART checks" beside "1 failing".
  it("doesn't say its headline again when that's the problem, and is red then", () => {
    const netdata = [
      { label: "Critical", value: "1", number: 1 },
      { label: "Warnings", value: "2", number: 2 },
    ];
    const critical = { rule: 0, text: "1 critical alert" };
    const g = liteGlance({ fields: netdata, share: null, trouble: [critical] });
    expect(g).toEqual({ center: "1", caption: "critical", alert: true, trouble: "1 critical alert", lines: ["Warnings 2"] });
    // Another problem is still a line, and what a wall says beside the number.
    const both = liteGlance({ fields: netdata, share: null, trouble: [critical, { rule: 1, text: "Its last config reload failed" }] });
    expect(both).toMatchObject({ lines: ["Its last config reload failed", "Warnings 2"], wrong: "Its last config reload failed" });
    expect(both.calm).toBeUndefined();
    const failing = [{ label: "Failing", value: "2", number: 2 }, { label: "Drives", value: "6", number: 6 }];
    expect(liteGlance({ fields: failing, share: null, trouble: [{ rule: 0, text: "2 drives are failing SMART checks" }] }).lines).toEqual(["Drives 6"]);
  });
  // #1160: "20 servers are down behind it", and nothing said which.
  it("says which ones to an admin, beside the problem or under it, and to nobody else", () => {
    const down = (names: string) => ({ rule: 0, text: "2 servers are down behind it", names });
    const lines = (trouble: LiteSnapshot["trouble"], audience?: "admin" | "member" | "public") => liteGlance({ fields, share: null, trouble }, audience).lines;
    expect(lines([down("api@file, web@docker")], "admin")).toEqual(["2 servers are down behind it", "api@file, web@docker", "Down 1"]);
    expect(lines([{ rule: 0, text: "1 check is down", names: "Backup" }], "admin")).toEqual(["1 check is down: Backup"]);
    // Each problem keeps its own line; the names take what's left.
    const two = [down("api@file, web@docker"), { rule: 1, text: "Its last config reload failed" }];
    expect(lines(two, "admin")).toEqual(["2 servers are down behind it", "api@file, web@docker", "Its last config reload failed"]);
    expect(lines([...two, { rule: 2, text: "Blocking is off" }], "admin")).toEqual(["2 servers are down behind it", "Its last config reload failed", "Blocking is off"]);
    // In full on the deck and the Overview.
    expect(liteGlance({ fields, share: null, trouble: two }, "admin").trouble).toBe("2 servers are down behind it: api@file, web@docker; its last config reload failed");
    // Named under a headline that counts them, what they are is said again:
    // "sdd" alone was all Scrutiny's card had (#1482).
    const failing = [{ label: "Failing", value: "2", number: 2 }, { label: "Drives", value: "6", number: 6 }];
    expect(liteGlance({ fields: failing, share: null, trouble: [{ rule: 0, text: "2 drives are failing SMART checks", names: "sda, sdc" }] }, "admin").lines).toEqual(["2 drives are failing SMART checks", "sda, sdc", "Drives 6"]);
    for (const audience of ["member", "public", undefined] as const) {
      expect(JSON.stringify(liteGlance({ fields, share: null, trouble: two }, audience))).not.toMatch(/api@file|web@docker/);
    }
  });
  it("heads a card with how long since something happened (#1166)", () => {
    const now = Date.UTC(2026, 11, 30, 12);
    const at = (date?: string) => liteGlance(mapLiteSnapshot(LITE_CATALOG.gotify, { newest: { messages: date ? [{ date }] : [] }, applications: [{}], clients: [] }, undefined, now), "public");
    expect(at("2026-12-30T09:00:00Z")).toMatchObject({ center: "3h", caption: "since last message", lines: ["Applications 1", "Clients 0"] });
    expect(at("2026-12-30T12:00:00Z")).toMatchObject({ center: "now", caption: "last message" });
    expect(at()).toMatchObject({ center: "–", caption: "last message", lines: ["No messages yet", "Applications 1", "Clients 0"] });
  });
  // #1482: an empty Mealie was headed "Categories 0", and a node exporter that
  // can't see the host's disk left it out without a word.
  it("says there's none of what it counts, and to an admin what it isn't told", () => {
    const mealie = (n: number) => ({ fields: mapLiteSnapshot(LITE_CATALOG.mealie, { stats: { totalRecipes: n, totalCategories: 0, totalTags: 0, totalUsers: 1 } }).fields, share: null, trouble: [] });
    expect(liteGlance(mealie(0), "public").lines).toEqual(["No recipes yet", "Categories 0", "Tags 0 · Users 1"]);
    expect(liteGlance(mealie(3)).lines).toEqual(["Categories 0", "Tags 0", "Users 1"]);
    const host = {
      fields: [{ label: "CPU", value: "4%", number: 0.04 }, { label: "Memory", value: "41%", number: 0.41 }, { label: "Root disk", value: null, number: null, note: "Can't see the root disk" }],
      share: null,
      trouble: [],
    };
    expect(liteGlance(host, "admin").lines).toEqual(["Memory 41%", "Can't see the root disk"]);
    expect(liteGlance(host, "member").lines).toEqual(["Memory 41%"]);
  });
  // #1482: "Home/Router, Home/NAS web UI, Med…", and no "2 more".
  it("names as many as fit whole, and counts the rest", () => {
    const which = (...found: string[]) =>
      liteGlance({ fields, share: null, trouble: [{ rule: 0, text: `${found.length} endpoints are failing`, names: listNames(found)!, found }] }, "admin").lines[1];
    expect(which("Home/Router", "Home/NAS web UI", "Media/Plex")).toBe("Home/Router and 2 more");
    expect(which("Home/Router", "Media/Plex", "Home/NAS web UI", "Lab/Git")).toBe("Home/Router, Media/Plex and 2 more");
    expect(which("Router", "Plex", "NAS", "Git")).toBe("Router, Plex, NAS and 1 more");
    // Nor when one alone is too long.
    expect(which("Home/The rather long name of a thing", "Home/Router")).toBe("Home/The rather long n… and 1 more");
    expect(which("Home/The rather long name of a thing")).toBe("Home/The rather long name of a th…");
  });
  // #1116's try-out: "1 target is down (and 1 more)" hid a critical alert.
  it("says two red problems in full, and counts the rest", () => {
    const red = (...texts: string[]) => liteGlance({ fields, share: null, trouble: texts.map((text, rule) => ({ rule, text })) }).trouble;
    expect(red("1 target is down", "1 critical alert is firing")).toBe("1 target is down; 1 critical alert is firing");
    expect(red("Its last config reload failed", "1 upstream is down")).toBe("Its last config reload failed; 1 upstream is down");
    expect(red("A", "B", "C")).toBe("A, and 2 more problems");
  });
  it("counts the rest once, after a sentence too", () => {
    expect(withRest("Missing root folder: /tv", 0)).toBe("Missing root folder: /tv");
    expect(withRest(withRest("Missing root folder: /tv", 2), 1)).toBe("Missing root folder: /tv, and 3 more problems");
    expect(withRest("An unrecoverable error.", 1)).toBe("An unrecoverable error, and 1 more problem");
    expect(withRest("An unrecoverable error.", 0)).toBe("An unrecoverable error.");
  });
  // #818's try-out: "8.7k/s" didn't fit its badge ("8.8k…").
  it("puts a rate's a second under its figure", () => {
    const rated = (value: string) => liteGlance({ fields: [{ label: "Requests", value, number: 1 }], share: null, trouble: [] });
    expect(rated("8.7k/s")).toMatchObject({ center: "8.7k", caption: "requests a second" });
    expect(rated("4.2 MB/s")).toMatchObject({ center: "4.2", caption: "MB/s requests" });
  });
  // #1159: "1 STREAMS" on an Emby playing one.
  it("names one of its headline in the singular", () => {
    const streams = (n: number) =>
      liteGlance({ fields: [{ label: "Streams", one: "Stream", value: String(n), number: n }], share: null, trouble: [] });
    expect(streams(1)).toMatchObject({ center: "1", caption: "stream" });
    expect(streams(2)).toMatchObject({ center: "2", caption: "streams" });
    expect(streams(0)).toMatchObject({ center: "0", caption: "streams" });
  });
  // #1159: Emby's "Transcoding 1", where Plex's card says "1 of 3 transcoding".
  it("says a part of another field as a part of it", () => {
    const emby = (streams: number, transcoding: number) =>
      liteGlance({
        fields: [
          { label: "Streams", value: String(streams), number: streams },
          { label: "Transcoding", of: "Streams", value: String(transcoding), number: transcoding },
          { label: "Movies", value: "40", number: 40 },
        ],
        share: null,
        trouble: [],
      }).lines;
    expect(emby(3, 1)).toEqual(["1 of 3 transcoding", "Movies 40"]);
    expect(emby(3, 0)).toEqual(["None transcoding", "Movies 40"]);
    expect(emby(0, 0)).toEqual(["Movies 40"]);
  });
});

// #986: the transcode count was put beside the top stream's viewer, so
// "Alex · 1 transcode" read as Alex's, though Alex was on direct play.
// #1441: a lighter integration's headline over the last day.
describe("a lighter integration's last day", () => {
  const day = { values: [2, 9, 4, 12], hours: 24 };
  const glances: LiteSnapshot = { fields: [{ label: "CPU", value: "12%", number: 12 }], share: 0.12, trouble: [], day };

  it("is a line under its card, for whoever has the headline", () => {
    const line = { kind: "spark", values: day.values, said: "CPU, last 24 hours" };
    for (const of of [GLANCES, PUBLIC_GLANCES]) expect(of.glances(glances, NOW).visual).toEqual(line);
    expect(GLANCES.glances({ ...glances, day: { ...day, hours: 5 } }, NOW).visual).toMatchObject({ said: "CPU, last 5 hours" });
    expect(GLANCES.glances({ ...glances, day: { ...day, hours: 1 } }, NOW).visual).toMatchObject({ said: "CPU, last hour" });
  });

  it("says what it's of once, and never that a download client was down", () => {
    const said = (label: string, value: string) => GLANCES.pihole({ ...glances, share: null, fields: [{ label, value, number: 1 }] }, NOW).visual;
    expect(said("Queries in 24 hours", "44k")).toMatchObject({ said: "Queries, last 24 hours" });
    expect(said("Down", "15 MiB/s")).toMatchObject({ said: "Download speed, last 24 hours" });
  });

  it("isn't drawn for one that stayed where it was", () => {
    const visual = (values: number[]) => GLANCES.uptimekuma({ ...glances, day: { values, hours: 24 } }, NOW).visual;
    expect(visual([7, 7, 7])).toBeUndefined();
    expect(visual([0, 0, 0])).toBeUndefined();
    expect(visual([48_211, 48_230, 48_260])).toBeUndefined();
    expect(visual([7, 6, 7])).toBeDefined();
    expect(visual([0, 1, 0])).toBeDefined();
  });

  // The line and what it's of took the room of the problem over them.
  it("gives way to what's wrong", () => {
    const full = { ...glances, trouble: [{ rule: 0, text: "A disk is nearly full (97%)", names: "/mnt/media", warn: true as const }] };
    expect(GLANCES.glances(full, NOW).visual).toBeUndefined();
    // Amber isn't said to anyone else, and nor is its place.
    expect(PUBLIC_GLANCES.glances(full, NOW).visual).toBeDefined();
  });

  // Its streams over a day say when someone was watching.
  it("is an admin's alone for a media server", () => {
    const emby: LiteSnapshot = { ...glances, fields: [{ label: "Streams", value: "1", number: 1 }], share: null, playing: [{ title: "Dune" }] };
    const entry = { id: "e", type: "emby", label: "Emby", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: emby, error: null, at: NOW } as MonitorEntry;
    expect(tileContent(entry, NOW, "admin").visual).toBeDefined();
    for (const view of ["member", "playing", "health", "public"] as const) {
      expect(tileContent(entry, NOW, view).visual, view).toBeUndefined();
      expect(tileContent({ ...entry, data: { ...emby, playing: undefined } } as MonitorEntry, NOW, view).visual, view).toBeUndefined();
    }
  });
});

describe("a media server's streams", () => {
  const session = (user: string, playback: "direct" | "transcode", method?: "direct-stream") => ({ user, title: "Severance", playback, ...(method ? { method } : {}) });
  const snapshot = (sessions: ReturnType<typeof session>[]) => ({
    version: "",
    server: "",
    streamCount: sessions.length,
    transcodeCount: sessions.filter((s) => s.playback === "transcode").length,
    sessions,
  });
  const streams = [session("Alex", "direct"), session("Priya", "transcode"), session("Sam", "direct")];

  // #1495: one that doesn't say how it plays was "Direct Play".
  it("says only whose a stream is when Jellyfin doesn't say how it plays", () => {
    const { playback: _, ...quiet } = session("Alex", "direct");
    const data = { ...snapshot(streams.slice(0, 1)), sessions: [quiet], unsaid: 1 };
    expect(GLANCES.jellyfin(data as never, NOW)).toMatchObject({ lines: ["Severance", "Alex"] });
    expect(GLANCES.jellyfin({ ...data, streamCount: 2, sessions: [quiet, session("Sam", "direct")] } as never, NOW).lines).toEqual(["Severance", "Alex"]);
  });

  for (const kind of ["plex", "jellyfin"] as const) {
    it(`keeps ${kind}'s top viewer apart from the count`, () => {
      const g = GLANCES[kind](snapshot(streams) as never, NOW);
      expect(g).toMatchObject({ lines: ["Severance", "Alex · Direct Play"], arc: "1 of 3 transcoding" });
    });
  }

  it("says how one stream plays, and nothing more", () => {
    expect(GLANCES.plex(snapshot([session("Priya", "transcode")]) as never, NOW)).toMatchObject({ lines: ["Severance"], arc: "Priya · Transcode" });
  });

  // Its server's working, not broken: it read "Plex: its one stream is
  // transcoding" among what's down.
  it.each(["plex", "jellyfin", "tautulli"] as const)("isn't red for a %s whose every stream transcodes", (kind) => {
    const g = GLANCES[kind]({ ...snapshot([session("Priya", "transcode")]), totalBandwidthKbps: 0 } as never, NOW);
    expect([g.ring, g.alert, g.trouble]).toEqual([1, undefined, undefined]);
  });

  it("says when none transcode", () => {
    expect(GLANCES.jellyfin(snapshot([session("Alex", "direct", "direct-stream"), session("Sam", "direct")]) as never, NOW).lines).toEqual([
      "Severance",
      // As its page says it: remuxed, not direct play.
      "Alex · Direct Stream",
      "None transcoding",
    ]);
  });

  it("cuts a long name, never how it plays", () => {
    const own = GLANCES.plex(snapshot([session("Christopher Montgomery-Smith", "transcode")]) as never, NOW).arc!;
    expect(own).toMatch(/^Christopher Montgo.*… · Transcode$/);
    expect(own.length).toBeLessThanOrEqual(34);
  });

  it("keeps Tautulli to three lines, the bandwidth beside the count", () => {
    const d = { ...snapshot(streams), totalBandwidthKbps: 80_000 };
    const { lines, arc } = GLANCES.tautulli(d as never, NOW);
    expect([...lines, arc]).toEqual(["Severance", "Alex · Direct Play", "1 of 3 transcoding · 80 Mbps"]);
  });
});

// #1398: "today" was said of the last 24 hours, not of the viewer's day.
describe("when something landed", () => {
  it("is by the viewer's days", () => {
    const now = Date.parse("2026-12-28T06:30:00Z"); // 12:30 AM in Chicago
    const d = { upcoming: [], health: [], recent: [{ title: "Andor", subtitle: "S01E01", event: "imported" as const, at: now - 90 * 60_000 }] };
    expect(GLANCES.sonarr(d as never, now, "America/Chicago").lines).toContain("imported · yesterday");
    expect(GLANCES.sonarr(d as never, now, "Europe/London").lines).toContain("imported · today");
  });
});

// #868: the Seerr tile led with "2 processing" while three requests waited
// for approval, the ones to act on.
describe("Seerr's glance", () => {
  const seerr = (pending: number) => ({
    pending,
    processing: 2,
    available: 40,
    declined: 3,
    totalRequests: 52,
    requests: [
      { id: 1, title: "Andor", requester: "Sam", type: "tv" as const, status: "processing" as const, at: null },
      { id: 2, title: "Dune: Part Two", requester: "Alex", type: "movie" as const, status: "pending" as const, at: null },
    ],
  });

  it("leads with what's waiting for approval, and the first of it", () => {
    expect(GLANCES.seerr(seerr(3), NOW)).toMatchObject({ center: "3", caption: "waiting", lines: ["Dune: Part Two", "Alex · pending"] });
    expect(PUBLIC_GLANCES.seerr(seerr(3), NOW)).toMatchObject({ center: "3", caption: "waiting", lines: ["52 requests"], counts: "2 processing" });
  });

  // The review of #868: with none of them among the newest few requests,
  // "3 waiting" sat over another request, "Andor · processing".
  it("says what they wait for when none of the requests waiting is among the newest", () => {
    const d = { ...seerr(3), requests: seerr(3).requests.filter((r) => r.status !== "pending") };
    expect(GLANCES.seerr(d, NOW)).toMatchObject({ center: "3", caption: "waiting", lines: ["For approval in Seerr"] });
  });

  it("leads with what's being handled when nothing waits", () => {
    expect(GLANCES.seerr(seerr(0), NOW)).toMatchObject({ center: "2", caption: "processing", lines: ["Andor", "Sam · processing"] });
    expect(PUBLIC_GLANCES.seerr(seerr(0), NOW)).toMatchObject({ center: "2", caption: "processing", lines: ["None waiting", "52 requests"] });
  });

  // #1355: "52 requests" over parts that came to 45, with nothing of the rest.
  it("has the rest of the requests in its bar, and what became of them for the admin alone", () => {
    const rest = (g: { visual?: unknown }) => (g.visual as { parts: { value: number; tone: string }[] }).parts.slice(3);
    expect(rest(GLANCES.seerr(seerr(3), NOW))).toEqual([{ value: 3, tone: "declined" }, { value: 4, tone: "failed" }]);
    expect(rest(PUBLIC_GLANCES.seerr(seerr(3), NOW))).toEqual([{ value: 7, tone: "closed" }]);
    expect(rest(GLANCES.seerr({ ...seerr(3), totalRequests: 0 }, NOW)).map((p) => p.value)).toEqual([0, 0]);
  });

  // #1355: "3 waiting" was the headline, and in the bar's key.
  it("says which part of its bar the headline has counted", () => {
    for (const g of [GLANCES, PUBLIC_GLANCES]) {
      expect(g.seerr(seerr(3), NOW).visual).toMatchObject({ kind: "segments", said: "pending" });
      expect(g.seerr(seerr(0), NOW).visual).toMatchObject({ kind: "segments", said: "processing" });
    }
  });
});

// #1133: Unraid's card is how full the array is, with what's wrong said.
describe("Unraid's glance", () => {
  const TB = 1024 ** 4;
  const disk = (name: string, label: string, over: Record<string, unknown> = {}) => ({
    id: name,
    name,
    label,
    kind: "data",
    device: "sdb",
    status: "DISK_OK",
    problem: null,
    errors: 0,
    temperature: 35,
    spunDown: false,
    ssd: false,
    size: null,
    fsSize: null,
    fsUsed: null,
    fsFree: null,
    fsType: "",
    ...over,
  });
  const snap = (over: Record<string, unknown> = {}) =>
    ({
      array: { state: "STARTED", started: true, size: 10 * TB, used: 6 * TB, free: 4 * TB, usedRatio: 0.6 },
      disks: [disk("disk1", "Disk 1"), disk("disk2", "Disk 2")],
      parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
      containers: [{ id: "c", name: "web", image: "", state: "running", status: "Up", autoStart: true, updateAvailable: true, health: "ok" }],
      containerTotals: { running: 9, paused: 0, stopped: 1, unhealthy: 0, total: 10 },
      notifications: { unread: { alert: 0, warning: 0, info: 3, total: 3 }, notices: [], complete: true },
      ...over,
    }) as Parameters<typeof GLANCES.unraid>[0];

  it("shows how full the array is, its space, the containers and an update waiting", () => {
    expect(GLANCES.unraid(snap(), NOW)).toEqual({
      center: "60%",
      caption: "capacity",
      ring: 0.6,
      alert: false,
      trouble: undefined,
      lines: ["4.40 TB free · 2 data disks", "9/10 containers up", "1 update ready"],
    });
  });

  it("shows a parity check under way, and leads with the unread alerts that make it red", () => {
    const g = GLANCES.unraid(
      snap({
        parity: { status: "RUNNING", running: true, paused: false, operation: "check", progress: 41, errors: 0, startedAt: null, duration: null, speed: 180 },
        notifications: { unread: { alert: 1, warning: 2, info: 0, total: 3 }, notices: [], complete: true },
      }),
      NOW
    );
    expect(g.lines).toEqual(["1 alert · 2 warnings", "4.40 TB free · 2 data disks", "Parity check 41%"]);
    // The deck lists the alerts, so they aren't the tile's trouble, and the
    // capacity isn't what's wrong: not drawn red.
    expect(g).toMatchObject({ alert: true, calm: true, trouble: undefined });
    // Warnings alone aren't red, and come after the space.
    expect(GLANCES.unraid(snap({ notifications: { unread: { alert: 0, warning: 2, info: 0, total: 2 }, notices: [], complete: true } }), NOW).lines).toEqual([
      "4.40 TB free · 2 data disks",
      "9/10 containers up",
      "2 warnings",
    ]);
    // With nothing unread, the containers the check put off.
    expect(
      GLANCES.unraid(snap({ parity: { status: "PAUSED", running: false, paused: true, operation: "rebuild", progress: 12, errors: null, startedAt: null, duration: null, speed: null } }), NOW).lines
    ).toEqual(["4.40 TB free · 2 data disks", "Disk rebuild 12% · paused", "9/10 containers up"]);
  });

  it("makes a stopped array its headline, and says why in a line that fits", () => {
    const stopped = (state: string) => GLANCES.unraid(snap({ array: { state, started: false, size: null, used: null, free: null, usedRatio: null } }), NOW);
    expect(stopped("STOPPED")).toMatchObject({ center: "!", caption: "array stopped", ring: undefined, alert: true, trouble: "The array is stopped" });
    expect(stopped("STOPPED").calm).toBeUndefined();
    expect(stopped("STOPPED").lines[0]).toBe("The array is stopped");
    expect(stopped("TOO_MANY_MISSING_DISKS").lines[0]).toBe("Too many disks are missing");
  });

  it("leads a red card with what's wrong, not drawing the capacity red for it", () => {
    const g = GLANCES.unraid(snap({ disks: [disk("disk1", "Disk 1", { status: "DISK_DSBL", problem: "disabled" }), disk("disk2", "Disk 2")] }), NOW);
    expect(g).toMatchObject({ center: "60%", alert: true, calm: true, trouble: "Disk 1 is disabled" });
    expect(g.lines).toEqual(["Disk 1 is disabled", "4.40 TB free · 2 data disks", "9/10 containers up"]);
    const parity = GLANCES.unraid(snap({ parity: { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 17, startedAt: null, duration: null, speed: null } }), NOW);
    expect(parity.lines[0]).toBe("Last check or sync: 17 errors");
    const many = GLANCES.unraid(snap({ disks: [disk("disk1", "Disk 1", { errors: 123456 }), disk("disk12", "Disk 12", { status: "DISK_NP_DSBL", problem: "disabled and missing" })] }), NOW);
    expect(many.lines[0]).toBe("2 disks have a problem");
    expect(many.trouble).toBe("Disk 1 has 123,456 errors, and 1 more disk has a problem");
    for (const l of [...g.lines, ...parity.lines, ...many.lines]) expect(l.length).toBeLessThanOrEqual(34);
  });

  it("says what's wrong with a disk, and a nearly full array, the capacity red for it", () => {
    const g = GLANCES.unraid(
      snap({ array: { state: "STARTED", started: true, size: 10 * TB, used: 9.3 * TB, free: 0.7 * TB, usedRatio: 0.93 }, disks: [disk("disk1", "Disk 1", { status: "DISK_DSBL", problem: "disabled" })] }),
      NOW
    );
    expect(g).toMatchObject({ alert: true, trouble: "Disk 1 is disabled, and the array is 93% full" });
    expect(g.calm).toBeUndefined();
  });

  it("isn't red for a server not set up yet", () => {
    const g = GLANCES.unraid(snap({ array: { state: "NO_DATA_DISKS", started: false, size: null, used: null, free: null, usedRatio: null }, disks: [] }), NOW);
    expect(g).toEqual({ center: "–", caption: "no array", lines: ["Not set up yet: no data disks", "Assign disks to it in Unraid"] });
  });

  // #1133's review: the deck counted its unread alert red while its card
  // didn't, and a pools-only server stopped wasn't red at all.
  it("is red for an unread alert on a server not set up yet, and for a pools-only one stopped", () => {
    const unset = { state: "NO_DATA_DISKS", started: false, size: null, used: null, free: null, usedRatio: null };
    const alerted = GLANCES.unraid(snap({ array: unset, disks: [], notifications: { unread: { alert: 1, warning: 0, info: 0, total: 1 }, notices: [], complete: true } }), NOW);
    expect(alerted).toMatchObject({ alert: true, calm: true, trouble: "1 unread alert in Unraid", lines: ["1 alert", "Not set up yet: no data disks", "Assign disks to it in Unraid"] });
    const pools = GLANCES.unraid(snap({ array: unset, disks: [disk("cache", "Cache", { kind: "cache" })] }), NOW);
    expect(pools).toMatchObject({ alert: true, trouble: "The array is stopped" });
  });

  it("tells a visitor counts, and nothing it names", () => {
    expect(PUBLIC_GLANCES.unraid(snap({ notifications: { unread: { alert: 2, warning: 0, info: 0, total: 2 }, notices: [], complete: true } }), NOW)).toEqual({
      center: "60%",
      caption: "capacity",
      ring: 0.6,
      alert: true,
      calm: true,
      // One of its lines again, for the wall (#1138).
      wrong: "2 alerts",
      lines: ["4.40 TB free", "9/10 containers up", "2 alerts"],
    });
  });
});

// #651: a red card says why, its headline (the guests running) isn't drawn
// red for a trouble that isn't it, and a visitor sees no name.
describe("Proxmox VE's glance", () => {
  const node = (name: string, online: boolean | null, cpu = 0.2) => ({ name, online, cpu, cpus: 8, mem: 8, maxmem: 32, uptime: 60 });
  const snap = (over: Record<string, unknown> = {}) =>
    ({
      version: "9.1.4",
      release: "9.1",
      cluster: { name: "homelab", quorate: true, standalone: false, local: "pve1" },
      nodes: [node("pve1", true), node("pve2", true, 0.4)],
      guests: { running: 14, total: 20, vms: 9, vmsRunning: 7, containers: 11, containersRunning: 7, templates: 2 },
      haErrors: [],
      storages: [{ key: "nas", name: "nas", node: null, shared: true, type: "nfs", status: "available", used: 72, size: 100, usedRatio: 0.72 }],
      storageCount: 1,
      backups: [],
      backupsFrom: 0,
      backupCount: 0,
      ...over,
    }) as Parameters<typeof GLANCES.proxmox>[0];

  it("shows the guests running, the nodes and what they're using", () => {
    expect(GLANCES.proxmox(snap(), NOW)).toEqual({
      center: "14",
      caption: "guests running",
      alert: false,
      trouble: undefined,
      lines: ["2 nodes online", "20 guests · Proxmox VE 9.1.4", "CPU 30% · memory 25%"],
    });
  });

  it("leads with what's wrong, without drawing the count red", () => {
    const g = GLANCES.proxmox(
      snap({
        nodes: [node("pve1", true), node("pve2", false)],
        backups: [{ key: "pve1/UPID:a", node: "pve1", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "failed", status: "job errors" }],
      }),
      NOW
    );
    expect(g).toMatchObject({ center: "14", alert: true, calm: true, trouble: "Node pve2 is offline, and a backup on pve1 failed in the last day" });
    expect(g.lines).toEqual(["pve2 is offline", "Backup on pve1 failed", "1 of 2 nodes online"]);
  });

  // #651's review: a node not read whole, none failed of those read, said
  // as that, and amber rather than red.
  it("says when a node's backups weren't all read, without turning red", () => {
    const g = GLANCES.proxmox(snap({ backupsCut: ["pve1"] }), NOW);
    expect(g.alert).toBe(false);
    expect(g.lines[0]).toBe("Not all backups read");
    // So does a node online whose list didn't come back.
    expect(GLANCES.proxmox(snap({ unread: ["backups:pve2"] }), NOW)).toMatchObject({ alert: false, lines: expect.arrayContaining(["Not all backups read"]) });
  });

  // #651's try-out: five problems named three, and nothing of the rest.
  it("counts what's wrong that doesn't fit", () => {
    const failed = (k: string) => ({ key: k, node: "pve1", vmid: null, guest: null, startedAt: 1, at: 1, outcome: "failed", status: "job errors" });
    const g = GLANCES.proxmox(
      snap({
        cluster: { name: "homelab", quorate: false, standalone: false, local: "pve1" },
        nodes: [node("pve1", true), node("pve2", false)],
        haErrors: [{ vmid: 101, kind: "qemu", name: "web", node: "pve1" }],
        storages: [{ key: "nas", name: "nas", node: null, shared: true, type: "nfs", status: "available", used: 96, size: 100, usedRatio: 0.96 }],
        backups: [failed("a"), failed("b")],
      }),
      NOW
    );
    expect(g.lines).toEqual(["The cluster has lost quorum", "pve2 is offline", "and 3 more"]);
    // Three fit.
    expect(GLANCES.proxmox(snap({ cluster: { name: "homelab", quorate: false, standalone: false, local: "pve1" }, nodes: [node("pve1", true), node("pve2", false)], backups: [failed("a")] }), NOW).lines).toEqual([
      "The cluster has lost quorum",
      "pve2 is offline",
      "Backup on pve1 failed",
    ]);
  });

  it("says nothing of the guests while the token can't read them", () => {
    const g = GLANCES.proxmox(snap({ unread: ["guests"], refused: { guests: "x" }, guests: { running: 0, total: 0, vms: 0, vmsRunning: 0, containers: 0, containersRunning: 0, templates: 0 } }), NOW);
    expect(g.center).toBe("–");
    // Worth a look, as they aren't watched; no count of them.
    expect(g.lines[0]).toBe("Token can't read guests");
    expect(g.alert).toBe(false);
  });

  it("gives a visitor counts, and no node's or guest's name", () => {
    const g = PUBLIC_GLANCES.proxmox(snap({ nodes: [node("pve1", true), node("pve2", false)] }), NOW);
    expect(g).toEqual({ center: "14", caption: "guests running", alert: true, calm: true, wrong: "1 problem", lines: ["1 problem", "1 of 2 nodes online", "20 guests in all"] });
  });
});

// #1136: a wall drew "9 proxy hosts" red for a certificate that had expired.
describe("Nginx Proxy Manager's tile", () => {
  const npm = (expired: number, offline: number) => ({ hosts: 9, enabled: 9, offline, certificates: 9, expiring: 0, expired, soonest: null });
  it("keeps its count of hosts calm, and says what's wrong", () => {
    for (const g of [GLANCES.npm(npm(1, 0), NOW), PUBLIC_GLANCES.npm(npm(1, 0), NOW)]) expect(g).toMatchObject({ center: "9", alert: true, calm: true });
    expect(PUBLIC_GLANCES.npm(npm(0, 2), NOW)).toMatchObject({ alert: true, calm: true, wrong: "2 hosts offline" });
    // Docker's said how many had stopped, of its two lines.
    for (const g of [GLANCES, PUBLIC_GLANCES]) expect(g.docker({ totals: { running: 42, stopped: 3, unhealthy: 1, total: 47 } } as Parameters<typeof g.docker>[0], NOW)).toMatchObject({ alert: true, wrong: "1 unhealthy" });
    // The arc is the containers running, so it isn't red either (#1355).
    const totals = { running: 42, stopped: 3, unhealthy: 1, total: 47 };
    for (const g of [GLANCES, PUBLIC_GLANCES]) {
      expect(g.docker({ totals } as Parameters<typeof g.docker>[0], NOW)).toMatchObject({ calm: true });
      expect(g.portainer({ totals, endpoints: [] } as unknown as Parameters<typeof g.portainer>[0], NOW)).toMatchObject({ alert: true, calm: true });
    }
    expect(GLANCES.npm(npm(0, 0), NOW).alert).toBeUndefined();
    expect(PUBLIC_GLANCES.npm(npm(0, 0), NOW).alert).toBeUndefined();
  });
});

// #1484: a visitor's TrueNAS said "3 pools", and an Unraid beside it "25 TB free".
describe("a TrueNAS tile", () => {
  const data = (free: number | null) => ({ pools: [{ name: "tank", usedRatio: 0.5, free }, { name: "backup", usedRatio: 0.2, free }], apps: [], alerts: [] }) as never;

  it("says what's free to whoever sees it, as a number with no pool's name", () => {
    for (const g of [GLANCES, PUBLIC_GLANCES]) {
      expect(g.truenas(data(2 * 1024 ** 4), NOW).lines[0]).toBe("2 pools · 4.0 TiB free");
      expect(g.truenas(data(null), NOW).lines[0]).toBe("2 pools");
      // Full, it's what there is to say.
      expect(g.truenas(data(0), NOW).lines[0]).toBe("2 pools · 0 B free");
    }
    expect(JSON.stringify(PUBLIC_GLANCES.truenas(data(5), NOW))).not.toMatch(/tank|backup/);
  });
});
