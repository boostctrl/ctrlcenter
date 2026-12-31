import { describe, expect, it } from "vitest";
import type { MonitorEntry } from "@/lib/monitor";
import { LISTING_IDS, PLAYING_IDS, SERVICE_IDS, type ServiceId } from "@/lib/services/ids";
import { L, NOW, SNAPSHOTS } from "@/lib/testing/leak-snapshots";
import { tileContent, type TileView } from "./glances";
import { listOf, seesList, type ListContent, type ListedContainer } from "./lists";

const entry = (type: ServiceId, data: unknown = SNAPSHOTS[type], over: Partial<MonitorEntry> = {}) =>
  ({ id: type, type, label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data, error: null, at: NOW, ...over }) as MonitorEntry;
const admin = (type: ServiceId, data?: unknown, extra?: Parameters<typeof listOf>[3]): ListContent => listOf(entry(type, data), NOW, "admin", extra)!;
const titles = (l: ListContent) => l.rows.map((r) => r.title);
// A fact's own words are kept on one line.
const facts = (l: ListContent, i = 0) => l.rows[i].facts.map((f) => f.replace(/\u00a0/g, " "));

const VIEWS: TileView[] = ["admin", "member", "playing", "health", "public"];

// #1232: a list has names in it, so nobody gets one with more in it than
// their tile and the page say to them.
describe("who gets a list", () => {
  it("is an admin, of every kind that has one", () => {
    expect(SERVICE_IDS.filter((t) => seesList(t, "admin"))).toEqual(SERVICE_IDS.filter((t) => LISTING_IDS.includes(t)));
  });
  it("is whoever sees what's playing, of a media server, and nobody else of the rest", () => {
    for (const type of LISTING_IDS)
      expect([type, VIEWS.filter((v) => seesList(type, v))]).toEqual([type, PLAYING_IDS.includes(type) ? ["admin", "member", "playing"] : ["admin"]]);
    for (const type of SERVICE_IDS) for (const view of VIEWS) if (!seesList(type, view)) expect(listOf(entry(type), NOW, view)).toBeNull();
  });
  // #1487: a member who may see them on the calendar gets what it has there.
  it("is whoever may see the releases, of Sonarr and Radarr alone", () => {
    for (const type of LISTING_IDS) for (const view of VIEWS) expect([type, view, seesList(type, view, true)]).toEqual([type, view, seesList(type, view) || type === "sonarr" || type === "radarr"]);
    const item = { title: L("series"), subtitle: "S01E02", name: "Its name", at: NOW + 3600_000, poster: L("poster"), href: L("href") };
    const data = { upcoming: [item], recent: [{ title: L("recent"), subtitle: "", event: "grabbed", at: NOW }], health: [{ type: "error", message: L("health") }] };
    expect(listOf(entry("sonarr", data), NOW, "member", { releases: true })).toEqual({
      of: "Coming up",
      notice: { tone: "down", text: "1 error" },
      rows: [{ key: `0-${L("series")}-S01E02`, title: L("series"), lead: "day", facts: ["S01E02", "Its name"], at: NOW + 3600_000 }],
    });
  });
  // #1487: the same card as figures said "1 warning · 1 download stuck".
  it("says what's wrong as their tile does, how many and never what", () => {
    const data = (over: object) => ({ upcoming: [], recent: [], health: [], ...over });
    const amber = data({ health: [{ type: "warning", message: L("No indexers available") }], downloads: { total: 1, stuck: [{ name: L("stuck"), failed: false }] } });
    const notice = (d: unknown, view: TileView, type: ServiceId = "sonarr") => listOf(entry(type, d), NOW, view, { releases: true })!.notice;
    expect(notice(amber, "member")).toEqual({ tone: "warn", text: "1 warning · 1 download stuck" });
    expect(tileContent(entry("sonarr", amber), NOW, "member").lines).toContain("1 warning · 1 download stuck");
    // Not to those without Health, whose tile's dot is green.
    for (const view of ["playing", "public"] as const) expect(notice(amber, view)).toBeUndefined();
    const red = data({ health: [{ type: "error", message: L("Missing root folder") }] });
    expect(notice(red, "member")).toEqual({ tone: "down", text: "1 error" });
    expect(notice(red, "public")).toEqual({ tone: "down", text: "Something needs fixing" });
    // Nor what an admin's says nothing of either: an update to install.
    expect(notice(data({ health: [{ type: "warning", message: "A new update is available" }] }), "member")).toBeUndefined();
    for (const view of VIEWS) if (view !== "admin") for (const d of [amber, red]) expect(JSON.stringify(notice(d, view)) ?? "").not.toContain("LEAK");
  });
  it.each(PLAYING_IDS)("tells anyone but an admin %s's titles alone", (type) => {
    for (const view of ["member", "playing"] as const) {
      const said = JSON.stringify(listOf(entry(type), NOW, view));
      const named = [...said.matchAll(/LEAK-[a-z0-9-]+/g)].map((m) => m[0]);
      expect(new Set(named)).toEqual(new Set(named.length > 0 ? [L("title")] : []));
      // Nor how far they've come, on what, or how it plays, but for the count
      // their tile has.
      for (const r of listOf(entry(type), NOW, view)!.rows) expect(Object.keys(r).sort()).toEqual(["facts", "key", "lead", "title"]);
    }
  });
  it("names no error to them", () => {
    const down = entry("plex", null, { error: L("http://10.0.0.5 refused") });
    expect(JSON.stringify(listOf(down, NOW, "member"))).not.toContain("LEAK");
    expect(JSON.stringify(listOf(down, NOW, "admin"))).toContain("LEAK");
    const stale = entry("plex", SNAPSHOTS.plex, { error: L("http://10.0.0.5 refused") });
    expect(JSON.stringify(listOf(stale, NOW, "member"))).not.toContain("10.0.0.5");
    expect(listOf(stale, NOW, "member")!.notice).toEqual({ tone: "warn", text: "Its last reading, not up to date" });
  });
});

describe("a service that can't be read", () => {
  it.each(LISTING_IDS)("%s: says so with why to an admin, and as its tile does to anyone else", (type) => {
    const down = entry(type, null, { error: "Connection refused" });
    expect(listOf(down, NOW, "admin")).toEqual({ rows: [], notice: { tone: "down", text: "Can't reach it: Connection refused" } });
    if (seesList(type, "member")) expect(listOf(down, NOW, "member")).toEqual({ rows: [], notice: { tone: "down", text: `${tileContent(down, NOW, "member").lines[0]}. An admin can see why.` } });
  });
  it("keeps its last rows, saying how old they are", () => {
    const l = listOf(entry("docker", undefined, { error: "Couldn't connect", readAt: NOW - 5 * 60_000 } as Partial<MonitorEntry>), NOW, "admin")!;
    expect(l.notice).toEqual({ tone: "warn", text: "Can’t reach · last reading 5m ago" });
    expect(l.rows).toHaveLength(1);
  });
  it("says one that's off is off", () => {
    expect(listOf(entry("docker", null, { configured: false, enabled: false }), NOW, "admin")).toEqual({ rows: [], empty: "Turned off" });
  });
});

describe("what's playing", () => {
  const stream = (title: string, over: object = {}) => ({ title, user: "sam", playback: "direct", paused: false, progress: 40, player: "TV", remote: false, ...over });
  const plex = (sessions: object[], over: object = {}) => ({ version: "1", server: "den", streamCount: sessions.length, transcodeCount: 0, sessions, ...over });

  it("is five at most, those playing before the paused, with who, on what and how far to an admin", () => {
    const l = admin("plex", plex([stream("Paused one", { paused: true }), stream("A", { playback: "transcode", progress: 45.4 }), stream("B"), stream("C"), stream("D"), stream("E"), stream("F")], { transcodeCount: 1 }));
    expect(titles(l)).toEqual(["A", "B", "C", "D", "E"]);
    expect(l.rows[0]).toMatchObject({ facts: ["sam", "Playing", "TV"], pill: { tone: "info", label: "Transcode" }, end: "45%", lead: { glyph: "play", tone: "up" } });
    expect(l.foot).toBe("and 2 more · 1 of 7 transcoding");
  });
  it("says which are paused", () => {
    const l = listOf(entry("plex", plex([stream("Paused one", { paused: true })])), NOW, "member")!;
    expect(l.rows[0]).toMatchObject({ title: "Paused one", facts: ["Paused"], lead: { glyph: "pause", tone: "muted" } });
  });
  // A long show's name, cut short, took its episode with it.
  it("has an episode under its show, for whoever gets the titles", () => {
    const data = plex([stream("A Series With A Rather Long Name · S01E04 · Its episode's name")]);
    expect(admin("plex", data).rows[0]).toMatchObject({ title: "A Series With A Rather Long Name", facts: ["S01E04 · Its episode's name", "sam", "Playing", "TV"] });
    expect(facts(listOf(entry("plex", data), NOW, "member")!)).toEqual(["S01E04 · Its episode's name", "Playing"]);
  });
  it("is a line when nothing is, and when a server counts streams it doesn't name", () => {
    expect(admin("plex", plex([]))).toEqual({ of: "What’s playing", rows: [], empty: "Nothing playing" });
    expect(admin("tautulli", { streamCount: 2, transcodeCount: 0, totalBandwidthKbps: 0, sessions: [] })).toEqual({ of: "What’s playing", rows: [], empty: "2 streams playing" });
  });
  it("has Tautulli's bandwidth for an admin alone, and its Buffering", () => {
    const data = { streamCount: 1, transcodeCount: 0, totalBandwidthKbps: 8200, sessions: [stream("A", { state: "buffering" })] };
    expect(admin("tautulli", data).foot).toBe("8.2\u00a0Mbps");
    expect(facts(admin("tautulli", data))).toEqual(["sam", "Buffering", "TV"]);
    const theirs = listOf(entry("tautulli", data), NOW, "member")!;
    expect(theirs.foot).toBeUndefined();
    expect(facts(theirs)).toEqual(["Playing"]);
  });
});

describe("what's coming up", () => {
  const item = (n: number) => ({ title: `Title ${n}`, subtitle: `S01E0${n}`, at: NOW + n * 3600_000, href: `http://s/${n}` });
  it("is the next five, each with its day and its page in the service", () => {
    const l = admin("sonarr", { upcoming: [1, 2, 3, 4, 5, 6].map(item), recent: [], health: [] });
    expect(titles(l)).toEqual(["Title 1", "Title 2", "Title 3", "Title 4", "Title 5"]);
    expect(l.rows[0]).toEqual({ key: "0-Title 1-S01E01", title: "Title 1", lead: "day", facts: ["S01E01"], at: NOW + 3600_000, href: "http://s/1" });
    const named = admin("sonarr", { upcoming: [{ ...item(1), name: "The first one" }], recent: [], health: [] });
    expect(named.rows[0].facts).toEqual(["S01E01", "The first one"]);
  });
  it("has a film's day whole, and a line when there's nothing", () => {
    expect(admin("radarr", { upcoming: [item(1)], recent: [], health: [] }).rows[0].whole).toBe(true);
    expect(admin("radarr", { upcoming: [], recent: [], health: [] })).toEqual({ of: "Coming up", rows: [], empty: "Nothing scheduled in the next two weeks" });
  });
  it("has a show's episodes out together as one row", () => {
    const at = NOW + 3600_000;
    const out = (subtitle: string, title = "Shōgun", when = at) => ({ title, subtitle, ...(when === at && title === "Shōgun" ? { name: `Part ${subtitle}` } : {}), at: when });
    const l = admin("sonarr", { upcoming: [out("S01E08"), out("S01E01", "Silo"), out("S01E09"), out("S01E10"), out("S01E11", "Shōgun", at + 7 * 86_400_000)], coming: 9, recent: [], health: [] });
    expect(l.rows.map((r) => [r.title, ...r.facts])).toEqual([["Shōgun", "S01E08 to S01E10"], ["Silo", "S01E01"], ["Shōgun", "S01E11"]]);
    // Episodes are what's counted, not rows.
    expect(l.foot).toBe("and 4 more in the next two weeks");
  });
  it("says how many more there are, and when it couldn't be read", () => {
    const upcoming = [1, 2, 3, 4, 5, 6].map(item);
    expect(admin("sonarr", { upcoming, coming: 20, recent: [], health: [] }).foot).toBe("and 15 more in the next two weeks");
    expect(admin("sonarr", { upcoming, recent: [], health: [] }).foot).toBe("and 1 more in the next two weeks");
    expect(admin("sonarr", { upcoming: upcoming.slice(0, 5), recent: [], health: [] }).foot).toBeUndefined();
    expect(admin("sonarr", { upcoming: [], recent: [], health: [], unread: ["calendar"] })).toEqual({ of: "Coming up", rows: [], empty: "Couldn't read its calendar" });
  });
  it("says first what stops its downloads", () => {
    const l = admin("sonarr", { upcoming: [], recent: [], health: [{ type: "warning", message: "No indexers available" }] });
    expect(l.notice).toEqual({ tone: "warn", text: "No indexers available" });
  });
});

describe("Proxmox VE's nodes and guests", () => {
  const node = (name: string, over: object = {}) => ({ name, online: true, cpu: 0.12, cpus: 8, mem: 8 * 1024 ** 3, maxmem: 32 * 1024 ** 3, uptime: 3 * 86_400 + 7200, ...over });
  const guest = (vmid: number, over: object = {}) => ({ id: `lxc/${vmid}`, vmid, kind: "lxc", name: `guest ${vmid}`, node: "pve1", status: "running", running: true, ha: null, cpu: 0.3, cpus: 2, mem: 1e9, maxmem: 4e9, uptime: 60, ...over });
  const pve = (nodes: object[], busiest: object[], guests: object) => ({
    ...(SNAPSHOTS.proxmox as object),
    cluster: { name: "den", quorate: true, standalone: false, local: "pve1" },
    nodes,
    busiest,
    guests: { running: 0, total: 0, vms: 0, vmsRunning: 0, containers: 0, containersRunning: 0, templates: 0, ...guests },
    haErrors: [],
    storages: [],
    storageCount: 0,
    backups: [],
    backupsCut: [],
  });
  it("are each node, then its busiest guests, eight in all", () => {
    const l = admin("proxmox", pve([node("pve1"), node("pve2")], [1, 2, 3, 4, 5, 6, 7, 8].map((n) => guest(100 + n)), { running: 12, total: 15 }));
    expect(titles(l)).toEqual(["pve1", "pve2", "guest 101", "guest 102", "guest 103", "guest 104", "guest 105", "guest 106"]);
    expect(facts(l)).toEqual(["up 3d 2h", "8.0 GiB of 32 GiB memory"]);
    expect(l.rows[0].bars?.map((b) => b.label)).toEqual(["CPU 12%", "Memory 25%"]);
    expect(l.rows[0].pill).toBeUndefined();
    expect(facts(l, 2)).toEqual(["CT 101", "pve1", "CPU 30%", "memory 25%"]);
    expect(l.foot).toBe("6 more running · 3 stopped");
    expect(l.notice).toBeUndefined();
  });
  it("put an offline node first, and leave room for guests under many nodes", () => {
    const l = admin("proxmox", pve([...Array(9).keys()].map((n) => node(`pve${n}`, n === 7 ? { online: false, cpu: null, mem: null, maxmem: null, uptime: null } : {})), [1, 2, 3, 4].map((n) => guest(100 + n)), { running: 4, total: 4 }));
    expect(titles(l)).toEqual(["pve7", "pve0", "pve1", "pve2", "pve3", "guest 101", "guest 102", "guest 103"]);
    expect(l.rows[0]).toMatchObject({ pill: { tone: "down", label: "Offline" }, lead: { tone: "down" } });
    expect(l.rows[0].bars).toBeUndefined();
    expect(l.foot).toBe("4 more nodes · 1 more running");
  });
  it("mark a guest in HA's error state, and say when there are none", () => {
    const l = admin("proxmox", pve([node("pve1")], [guest(101, { ha: "error", running: false, status: "stopped" })], { running: 0, total: 1 }));
    expect(l.rows[1]).toMatchObject({ pill: { tone: "down", label: "HA error" } });
    // It's the one stopped, on the list already.
    expect(l.foot).toBeUndefined();
    expect(admin("proxmox", pve([node("pve1")], [], {})).foot).toBe("No guests");
  });
  it("say what else is wrong, and that the guests weren't read", () => {
    const l = admin("proxmox", { ...pve([node("pve1")], [], {}), unread: ["guests"] });
    expect(l.notice?.tone).toBe("warn");
    expect(l.foot).not.toBe("No guests");
  });
});

describe("Unraid's array, parity and disks", () => {
  const disk = (n: number, over: object = {}) => ({ id: `d${n}`, name: `disk${n}`, label: `Disk ${n}`, kind: "data", device: `sd${n}`, status: "DISK_OK", problem: null, errors: 0, temperature: 33, spunDown: false, ssd: false, size: 1e13, fsSize: 1e13, fsUsed: 6e12, fsFree: 4e12, fsType: "xfs", ...over });
  const parity = disk(0, { id: "p", name: "parity", label: "Parity", kind: "parity", fsSize: null, fsUsed: null, fsFree: null });
  const done = { status: "COMPLETED", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: NOW - 3 * 86_400_000, duration: 50_700, speed: null };
  const unraid = (over: object = {}) => ({
    ...(SNAPSHOTS.unraid as object),
    crashed: undefined,
    disks: [parity, disk(1), disk(2)],
    parity: done,
    notifications: { unread: { alert: 0, warning: 0, info: 0, total: 0 }, notices: [], complete: true },
    ...over,
  });
  it("are a row each, the parity disk under the parity's", () => {
    const l = admin("unraid", unraid());
    expect(titles(l)).toEqual(["Array", "Parity", "Disk 1", "Disk 2"]);
    expect(facts(l)).toEqual(["6 TB of 10 TB", "4 TB free"]);
    expect(l.rows[1]).toMatchObject({ pill: { tone: "up", label: "No errors" } });
    expect(facts(l, 1)).toEqual(["Checked 3d ago, took 14h 5m"]);
    expect(facts(l, 2)).toEqual(["60% used, 4 TB free", "33°C"]);
    expect(l.notice).toBeUndefined();
  });
  it("say how far a check has come", () => {
    const l = admin("unraid", unraid({ parity: { ...done, status: "RUNNING", running: true, progress: 40, speed: 150 } }));
    expect(l.rows[1]).toMatchObject({ title: "Parity check", pill: { label: "Running" }, bars: [{ ratio: 0.4, tone: "info" }] });
  });
  it("put a disk in trouble first, a parity disk too, and count what's left out", () => {
    const l = admin("unraid", unraid({ disks: [{ ...parity, status: "DISK_DSBL" }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => disk(n, n === 9 ? { errors: 3 } : {}))] }));
    expect(titles(l).slice(2, 5)).toEqual(["Parity", "Disk 9", "Disk 1"]);
    expect(l.rows[2].pill).toEqual({ tone: "down", label: "Disabled" });
    expect(l.rows[3].pill).toEqual({ tone: "down", label: "3 errors" });
    expect(l.rows).toHaveLength(10);
    expect(l.foot).toBe("and 2 more disks");
    // Then a hot or a nearly full one, and the parity disks by their count.
    const warm = admin("unraid", unraid({ disks: [parity, disk(1, { fsUsed: 8.2e12 }), disk(2, { temperature: 51, fsUsed: 9.1e12 }), disk(3), disk(4, { errors: 12 })] }));
    expect(titles(warm).slice(2)).toEqual(["Disk 4", "Disk 2", "Disk 1", "Disk 3"]);
    // In the word for the worse of the two: 91% full, and warm (#1487).
    expect(warm.rows[3].pill).toEqual({ tone: "down", label: "Nearly full" });
    expect(warm.foot).toBe("1 parity disk with nothing wrong");
    // Its rows say it, so there's no line over them saying it again.
    expect(l.notice).toBeUndefined();
  });
  it("say it when it's stopped, has no parity, or raised an alert", () => {
    const l = admin("unraid", unraid({ array: { state: "STOPPED", started: false, size: null, used: null, free: null, usedRatio: null }, disks: [disk(1)] }));
    expect(l.rows[0]).toMatchObject({ title: "Array", pill: { tone: "down", label: "Stopped" } });
    expect(facts(l, 1)).toEqual(["No parity disk protects the array"]);
    const noticed = admin("unraid", unraid({ notifications: { unread: { alert: 1, warning: 0, info: 0, total: 1 }, notices: [{ id: "n", level: "alert", title: "t", message: "Disk 1 is failing", description: "", at: NOW }], complete: true } }));
    expect(noticed.notice).toEqual({ tone: "down", text: "Disk 1 is failing" });
    // With those past the latest read, and in the words its card's foot has (#1487).
    const several = admin("unraid", unraid({ notifications: { unread: { alert: 1, warning: 2, info: 0, total: 3 }, notices: [{ id: "n", level: "alert", title: "t", message: "Disk 1 is failing", description: "", at: NOW }], complete: false } }));
    expect(several.notice).toEqual({ tone: "down", text: "Disk 1 is failing, and 2 more problems" });
    // No row says a VM crashed (#1482).
    expect(admin("unraid", unraid({ crashed: ["Ubuntu"] })).notice).toEqual({ tone: "down", text: "The VM Ubuntu crashed" });
  });
});

describe("the containers that aren't running well", () => {
  const box = (name: string, state = "running", status = "Up 2 hours", health: ListedContainer["health"] = "ok"): ListedContainer => ({ name, state, status, health });
  const docker = (containers: ListedContainer[]) => ({ containers, totals: { running: containers.filter((c) => c.state === "running").length, stopped: 0, unhealthy: 0, total: containers.length } });
  it("are the unhealthy first, then those that failed, paused and stopped", () => {
    const l = admin("docker", docker([box("a"), box("done", "exited", "Exited (0) 1 day ago", "other"), box("held", "paused", "Up 2 hours (Paused)", "other"), box("crashed", "exited", "Exited (1) 4 minutes ago", "stopped"), box("ill", "running", "Up 1 hour (unhealthy)", "unhealthy")]));
    expect(l.rows.map((r) => [r.title, r.pill?.label, r.pill?.tone])).toEqual([
      ["ill", "Unhealthy", "down"],
      ["crashed", "Stopped", "warn"],
      ["held", "Paused", "warn"],
      ["done", "Stopped", "muted"],
    ]);
    // What the pill says isn't said twice (#1487).
    expect(l.rows.map((r) => r.facts)).toEqual([["Up 1 hour"], ["Exited (1) 4 minutes ago"], ["Up 2 hours"], ["Exited (0) 1 day ago"]]);
    expect(l.foot).toBe("2 running");
    expect(l.notice).toBeUndefined();
  });
  // #1528: one that runs for a while before each restart is up at most looks.
  it("have those that keep restarting among the first, running just then or not", () => {
    const l = admin("docker", docker([box("crashed", "exited", "Exited (1) 4 minutes ago", "stopped"), box("db", "restarting", "Restarting (1) 12 seconds ago", "restarting"), box("api", "running", "Up 14 seconds", "restarting")]));
    expect(l.rows.map((r) => [r.title, r.pill?.label, r.pill?.tone, r.facts[0]])).toEqual([
      ["api", "Keeps restarting", "down", "Up 14 seconds"],
      ["db", "Keeps restarting", "down", "Exit code 1, 12 seconds ago"],
      ["crashed", "Stopped", "warn", "Exited (1) 4 minutes ago"],
    ]);
  });
  it("are a line when all are running, and eight at most", () => {
    expect(admin("docker", docker([box("a"), box("b")]))).toEqual({ of: "Containers", rows: [], empty: "All 2 containers are running" });
    expect(admin("docker", docker([box("a")])).empty).toBe("Its one container is running");
    expect(admin("docker", docker([])).empty).toBe("No containers");
    const l = admin("docker", docker([...Array(11).keys()].map((n) => box(`c${n}`, "exited", "Exited (1)", "stopped"))));
    expect(l.rows).toHaveLength(8);
    expect(l.foot).toBe("and 3 more · 0 running");
  });
  const env = (id: number, name: string, running: number, total: number, over: object = {}) => ({ id, name, running, stopped: total - running, unhealthy: 0, total, hasSnapshot: true, ...over });
  const portainer = (...endpoints: ReturnType<typeof env>[]) => ({
    endpoints,
    totals: endpoints.reduce((t, e) => ({ running: t.running + e.running, stopped: t.stopped + e.stopped, unhealthy: 0, total: t.total + e.total }), { running: 0, stopped: 0, unhealthy: 0, total: 0 }),
  });
  it("say which of Portainer's environments they're on, and which couldn't be listed", () => {
    const l = admin("portainer", portainer(env(1, "den", 1, 2), env(2, "attic", 4, 5), env(3, "shed", 3, 3)), { containers: { 1: [box("a"), box("b", "exited", "Exited (1) 4 minutes ago", "stopped")], 2: null } });
    expect(l.rows.map((r) => [r.title, r.facts[0]])).toEqual([
      ["b", "den"],
      ["attic", "1 stopped"],
    ]);
    expect(l.foot).toBe("8 running");
  });
  it("go by the list, not by Portainer's older counts", () => {
    expect(admin("portainer", portainer(env(1, "den", 1, 2)), { containers: { 1: [box("a"), box("b")] } })).toEqual({ of: "Containers", rows: [], empty: "All 2 containers are running" });
  });
  it("say an environment isn't reporting", () => {
    const l = admin("portainer", portainer(env(1, "den", 2, 2), env(2, "attic", 0, 0, { hasSnapshot: false })));
    expect(l).toEqual({ of: "Containers", notice: { tone: "warn", text: "attic isn’t reporting" }, rows: [], empty: "All 2 containers are running" });
  });
});
