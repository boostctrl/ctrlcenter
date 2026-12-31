import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { History } from "@/lib/monitor-history";
import type { LiteSnapshot } from "@/lib/services/registry";
import { LITE_CATALOG, LITE_IDS, type LiteServiceId } from "@/lib/services/catalog";
import { mapLitePage, mapLiteSnapshot } from "@/lib/services/lite";
import { MonitorIntegrationContext, MonitorLabelContext } from "../actions";
import LiteDetail from "./LiteDetail";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useViewerZone: () => ({ timezone: "UTC", zoneTag: "", timeFormat: "12h" }),
}));

const day = (series: History["series"], range: "hour" | "day" = "day"): History => {
  const count = range === "day" ? 96 : 60;
  const padded = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, [...Array(count - v.length).fill(null), ...v]]));
  return { range, at: Array.from({ length: count }, (_, i) => i * 60_000), series: padded };
};
// What each range answers.
const answers = (histories: Partial<Record<"hour" | "day", History["series"]>> = {}) => {
  const get = vi.fn(async (input: RequestInfo | URL) => {
    const range = String(input).endsWith("day") ? "day" : "hour";
    return new Response(JSON.stringify(day(histories[range] ?? {}, range)));
  });
  vi.stubGlobal("fetch", get);
  return get;
};
const show = (service: LiteServiceId, data: LiteSnapshot, alerts = false, overTime = true) =>
  render(
    <MonitorIntegrationContext.Provider value="it">
      <MonitorLabelContext.Provider value={LITE_CATALOG[service].label}>
        <LiteDetail service={service} data={data} alerts={alerts} overTime={overTime} />
      </MonitorLabelContext.Provider>
    </MonitorIntegrationContext.Provider>
  );
// A reading as its page gets it (lib/monitor-detail.ts).
const reading = (service: LiteServiceId, answers: Record<string, unknown>, now?: number): LiteSnapshot => ({
  ...mapLiteSnapshot(LITE_CATALOG[service], answers, undefined, now),
  page: mapLitePage(LITE_CATALOG[service], answers),
});
const section = (name: string) => screen.getByRole("region", { name });
const rows = (name: string) => within(section(name)).getAllByRole("listitem").map((li) => li.textContent);

afterEach(() => vi.unstubAllGlobals());

// A lighter integration's page (#1442), made from its definition.
describe("LiteDetail", () => {
  it("shows every figure, with what a card has no room for", async () => {
    answers();
    const emby = reading("emby", {
      sessions: [{ NowPlayingItem: { Name: "Dune", Type: "Movie" }, PlayState: { PlayMethod: "Transcode", IsPaused: true } }],
      counts: { MovieCount: 48_302, SeriesCount: 143 },
    });
    show("emby", emby);
    expect(screen.getByText("Transcoding").parentElement!.textContent).toBe("Transcoding1of 1 stream");
    // A card says 48k.
    expect(screen.getByText("Movies").parentElement!.textContent).toBe("Movies48k48,302");
    expect(rows("Playing now")).toEqual(["DunePausedTranscode"]);
    cleanup();
    // What Emby says of one (#802).
    const converting = { VideoCodec: "h264", IsVideoDirect: false, Bitrate: 1_500_000, Width: 1280, Height: 720, VideoDecoderIsHardware: false, VideoEncoderIsHardware: false };
    show("emby", reading("emby", { sessions: [{ NowPlayingItem: { Name: "Dune", MediaStreams: [{ Type: "Video", Codec: "hevc", Width: 3840, Height: 1608 }] }, PlayState: { PlayMethod: "Transcode" }, TranscodingInfo: converting }] }));
    expect(rows("Playing now")).toEqual(["DunePlayingTranscode4K HEVC →to 720p H.264 · in software, may stutter · 1.5\u00a0Mbps"]);
    // One it plays as it is says so, and that it doesn't say what it takes.
    cleanup();
    const direct = (Name: string) => ({ NowPlayingItem: { Name }, PlayState: { PlayMethod: "DirectPlay" } });
    show("emby", reading("emby", { sessions: [{ NowPlayingItem: { Name: "Dune" }, PlayState: { PlayMethod: "Transcode" }, TranscodingInfo: converting }, direct("Heat")] }));
    expect(rows("Playing now")).toEqual(["DunePlayingTranscodeTo 720p H.264 · in software, may stutter · 1.5\u00a0Mbps", "HeatPlayingDirect PlayBandwidth unknown"]);
    expect(within(section("Playing now")).getByText(/^In software, the server’s processor/)).toBeDefined();
    // Every one of many, on asking.
    cleanup();
    show("emby", reading("emby", { sessions: Array.from({ length: 12 }, (_, i) => direct(`Film ${i + 1}`)) }));
    expect(rows("Playing now")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show all 12" }));
    expect(rows("Playing now")).toHaveLength(12);
    await screen.findByText(/Collecting readings/);
  });

  it("says how long ago a moment was, and charts only the figures beside it (#1166)", async () => {
    answers({ day: { applications: [100, 101, 101], clients: [3, 3, 3] } });
    show("gotify", reading("gotify", { newest: { messages: [{ date: "2026-12-30T09:00:00Z" }] }, applications: [{}, {}], clients: [{}] }, Date.UTC(2026, 11, 30, 12)));
    expect(screen.getByText("Last message").parentElement!.textContent).toBe("Last message3hago");
    await screen.findByText(/Nothing moved much/);
    expect(within(section("Over time")).queryByText("Last message")).toBeNull();
  });

  it("says why a figure is missing, and marks the one that's the trouble", async () => {
    answers();
    const { unmount } = show("glances", {
      fields: [
        { label: "CPU", value: "12%", number: 12 },
        { label: "Memory", value: null, number: null },
        { label: "Load", value: "0.71", number: 0.71 },
        { label: "Fullest disk", value: "97%", number: 97 },
      ],
      share: 0.12,
      trouble: [{ rule: 0, text: "A disk is nearly full (97%)" }],
    });
    expect(screen.getByText("Memory").parentElement!.textContent).toBe("Memory—Not reported this time");
    const figure = (label: string) => screen.getByText(label).nextElementSibling!;
    expect(figure("Fullest disk").textContent).toBe("97%");
    expect(figure("Fullest disk").className).toContain("text-status-down");
    expect(figure("CPU").className).not.toContain("text-status-down");
    unmount();
    show("nodeexporter", { fields: [{ label: "Root disk", value: null, number: null, note: "Can't see the root disk" }], share: null, trouble: [], unread: [0] });
    expect(screen.getByText("Can't see the root disk")).toBeDefined();
    await screen.findByText(/Collecting readings/);
  });

  // The card names three and counts the rest.
  // #1419: of two UPSes, the figures were nobody's in particular.
  it("says whose a UPS's figures are, and how it is", () => {
    answers();
    const ups = (id: string, status: string, charge?: number, load?: number, left?: number) => ({ "peanut.device_id": id, "ups.status": status, ...(charge === undefined ? {} : { "battery.charge": charge }), ...(load === undefined ? {} : { "ups.load": load }), ...(left === undefined ? {} : { "battery.runtime": left }) });
    const said = (...devices: object[]) => {
      const { unmount } = show("peanut", reading("peanut", { devices }));
      const all = ["Battery", "Load", "Battery time"].map((label) => screen.getAllByText(label)[0].parentElement!.textContent);
      const health = rows("Health");
      unmount();
      return { all, health };
    };
    expect(said(ups("rack", "OL CHRG", 40, 8, 840), ups("office", "OL", 100, 12, 2_940)).all).toEqual(["Battery40%Emptiest: rack, charging", "Load12%Most loaded: office", "Battery time14mShortest: rack"]);
    expect(said(ups("rack", "OL CHRG", 40, 8, 840)).all).toEqual(["Battery40%Charging", "Load8%", "Battery time14m"]);
    // In a cut, of those on battery.
    expect(said(ups("rack", "OB DISCHRG", 82, 8, 1_620), ups("office", "OL CHRG", 46, 30, 1_080)).all).toEqual(["Battery82%On battery: rack", "Load8%On battery: rack", "Battery time27mOn battery: rack"]);
    expect(said(ups("rack", "OB", 82, 8, 1_620), ups("office", "OL", 46, 30, 1_080), ups("attic", "OB", 60, 5, 3_000)).all).toEqual(["Battery60%Emptiest on battery: attic", "Load8%Most loaded on battery: rack", "Battery time27mShortest on battery: rack"]);
    expect(said(ups("rack", "OB", 82, 8, 1_620), ups("attic", "OB", 60, 5, 3_000)).all[0]).toBe("Battery60%Emptiest: attic");
    const off = said(ups("rack", "OFF", 0, 0, 0));
    expect(off.all).toEqual(["Battery—Switched off", "Load—Switched off", "Battery time—Switched off"]);
    expect(off.health).toEqual(expect.arrayContaining(["1 UPS is switched offWorth a lookrack"]));
    expect(said(ups("rack", "OL")).all).toEqual(["Battery—Your UPS doesn't say how full", "Load—Your UPS doesn't say its load", "Battery time—Your UPS doesn't say how long"]);
  });

  it("says that Navidrome is scanning, beside when it last had", () => {
    answers();
    const last = (scan: object) => {
      const { unmount } = show("navidrome", reading("navidrome", { scan: { "subsonic-response": { scanStatus: { count: 312, ...scan } } } }));
      const said = screen.getAllByText("Last scan")[0].parentElement!.textContent;
      unmount();
      return said;
    };
    expect(last({ scanning: false })).toBe("Last scan—Not scanned yet");
    expect(last({ scanning: true })).toBe("Last scan—Scanning now");
    expect(last({ scanning: true, lastScan: new Date(Date.now() - 3 * 86_400_000).toISOString() })).toMatch(/^Last scan3d\s?ago ?Scanning now$/);
  });

  it("draws a low battery's bar in amber, or in red where something's wrong", () => {
    answers();
    const bar = (charge: number, status: string) => {
      const { container, unmount } = show("peanut", reading("peanut", { devices: [{ "peanut.device_id": "ups", "ups.status": status, "battery.charge": charge }] }));
      const cls = container.innerHTML.match(/bg-status-(?:warning|down)[\w-]*/g) ?? [];
      unmount();
      return cls;
    };
    expect(bar(90, "OL")).toEqual([]);
    expect(bar(12, "OL CHRG").some((c) => c.startsWith("bg-status-warning"))).toBe(true);
    expect(bar(12, "OB LB")).toContain("bg-status-down");
  });

  it("says each thing it checks in words, what's wrong first and all of it named", async () => {
    answers();
    const targets = [
      { health: "up", labels: { instance: "nas:9100" } },
      ...["a", "b", "c", "d", "e"].map((n) => ({ health: "down", labels: { instance: `${n}:9100` } })),
    ];
    const data = reading("prometheus", {
      targets: { data: { activeTargets: targets } },
      tsdb: { data: { headStats: { numSeries: 10 } } },
      alerts: { data: { alerts: [{ state: "firing", labels: { severity: "warning", alertname: "HighLoad" } }] } },
    });
    show("prometheus", data, true);
    expect(rows("Health")).toEqual([
      "5 targets are downNeeds fixinga:9100b:9100c:9100d:9100e:9100",
      "1 warning is firingWorth a lookHighLoad",
      "No critical alerts are firingOK",
    ]);
    const change = screen.getByRole("link", { name: "Change its alerts" });
    expect(change.getAttribute("href")).toBe("/admin/integrations?edit=it&section=alerts");
    await screen.findByText(/Collecting readings/);
  });

  // Its try-out: 27 targets down, and no way to see past the twelfth.
  it("names a dozen of what it found, whole, and the rest at a press", async () => {
    answers();
    const long = `https://nas.example/${"a-long-path/".repeat(12)}metrics`;
    const down = (names: string[]) => reading("prometheus", { targets: { data: { activeTargets: names.map((n) => ({ health: "down", labels: { instance: n } })) } }, tsdb: {}, alerts: { data: { alerts: [] } } });
    const { unmount } = show("prometheus", down([long, ...Array.from({ length: 26 }, (_, i) => `n${i}`)]));
    const named = () => rows("Health")[0]!;
    expect(named()).toContain(long);
    expect(named()).toMatch(/n10Show all 27$/);
    const press = async (name: string) => userEvent.setup().click(screen.getByRole("button", { name }));
    await press("Show all 27");
    expect(named()).toContain("n25Show fewer");
    await press("Show fewer");
    expect(named()).not.toContain("n11");
    unmount();
    show("prometheus", down(Array.from({ length: 260 }, (_, i) => `n${i}`)));
    await press("Show 200 of 260");
    expect(named()).toMatch(/n199and 60 moreShow fewer/);
  });

  // #1442: Deluge's errored torrents take a request of their own, and
  // Lidarr's figure counts its routine warnings with those that matter.
  it("says so where the service didn't say which, and what a figure counts that's routine", () => {
    answers();
    const errored = { result: { connected: true, stats: { download_rate: 0, upload_rate: 0 }, torrents: { a: { state: "Error" } } } };
    const deluge = reading("deluge", { ui: errored });
    const { unmount } = show("deluge", deluge);
    expect(rows("Health")[0]).toBe("1 torrent has erroredWorth a lookDeluge didn’t say which this time.");
    unmount();
    const which = show("deluge", { ...deluge, page: { ...deluge.page!, found: { 1: { names: ["Metropolis: No space left"], more: 0 } } } });
    expect(rows("Health")[0]).toBe("1 torrent has erroredWorth a lookMetropolis: No space left");
    which.unmount();
    const says = (source: string, message: string) => ({ source, type: "warning", message });
    show("lidarr", reading("lidarr", { queue: { totalRecords: 1 }, missing: { totalRecords: 1 }, health: [says("IndexerRssCheck", "No indexers"), says("UpdateCheck", "New update is available")] }));
    expect(rows("Health")).toEqual(["Downloads may be held upWorth a lookNo indexers", "1 routine warningGood to knowNew update is available", "No health check reports an errorOK"]);
  });

  it("puts what's wrong before the figures where there's one column, and only then", () => {
    answers();
    const uptime = (status: number) => reading("uptimekuma", { beats: { heartbeatList: { 1: [{ status }] } }, page: { publicGroupList: [{ monitorList: [{ id: 1, name: "NAS" }] }] } });
    const netdata = (critical: number) => reading("netdata", { info: { alarms: { normal: 1, warning: 0, critical }, "hosts-available": 1 } });
    for (const [service, data, wrong] of [["uptimekuma", uptime(0), true], ["uptimekuma", uptime(1), false], ["netdata", netdata(1), true], ["netdata", netdata(0), false]] as const) {
      const { unmount } = show(service, data);
      expect(section("Health").closest(".max-lg\\:order-first") !== null, service).toBe(wrong);
      unmount();
    }
    // One of one or two figures, beside them on a wide page.
    const data = reading("prowlarr", { status: { version: "1" }, indexers: [{ id: 1, name: "A", enable: true }], failing: [{ indexerId: 1 }], health: [] });
    show("prowlarr", { ...data, fields: data.fields.slice(0, 2) });
    expect(section("Health").parentElement!.className).toContain("max-lg:order-first");
  });

  it("says once what two rules tell of one thing, and what couldn't be read", () => {
    answers();
    const fields: LiteSnapshot["fields"] = [{ label: "Blocked", value: "15%", number: 15 }];
    const { unmount } = show("pihole", { fields, share: 0.15, trouble: [] });
    expect(rows("Health")).toEqual(["Blocking is onOK"]);
    expect(screen.getByRole("link", { name: "Turn its alerts on" })).toBeDefined();
    unmount();
    const off = show("pihole", { fields, share: 0.15, trouble: [{ rule: 0, text: "Blocking is off" }] });
    expect(rows("Health")).toEqual(["Blocking is offNeeds fixing"]);
    off.unmount();
    show("pihole", { fields, share: 0.15, trouble: [], unread: [0, 1] });
    expect(rows("Health")).toEqual(["Couldn’t check that blocking is onNot readPi-hole didn’t answer that part this time, so a problem there goes unseen until it does."]);
  });

  // Its try-out: "OK" and "You're sent an alert" of a service that didn't answer.
  it("says what was fine as of the last reading, while it doesn't answer", () => {
    answers();
    const data = reading("healthchecks", { checks: { checks: [{ name: "Backup", status: "grace" }] } });
    render(
      <MonitorLabelContext.Provider value="Jobs">
        <LiteDetail service="healthchecks" data={data} alerts stale />
      </MonitorLabelContext.Provider>
    );
    expect(rows("Health")).toEqual(["1 check is lateWorth a lookBackup", "No checks are downWas OK"]);
    expect(within(section("Health")).getByText(/^You’re sent an alert about a problem here once Jobs answers again\./)).toBeDefined();
  });

  // #1415
  it("says what's news beside what's wrong, as no problem", () => {
    answers();
    const at = (name: string, more: object) => ({ name, displayName: name, updateAvailable: false, ...more });
    const waiting = at("jellyfin", { updateAvailable: true, result: { tag: "10.11.2" }, updateKind: { remoteValue: "10.11.2" } });
    const { unmount } = show("wud", reading("wud", { app: {}, containers: [waiting, at("mealie", {}), at("immich", { error: { message: "HTTP 429" } })] }));
    expect(rows("Health")).toEqual(["1 container couldn't be checkedWorth a lookimmich", "1 container has an updateGood to knowjellyfin 10.11.2"]);
    unmount();
    show("wud", reading("wud", { app: {}, containers: [at("mealie", {})] }));
    expect(rows("Health")).toEqual(["Every container is up to dateOK", "Every container could be checkedOK"]);
  });

  it("charts what moved, and says in a line what hardly did", async () => {
    answers({ day: { down: [0, 4_000_000, 2_000_000], up: [0, 100, 50], downloading: [2, 2, 2], torrents: [100, 100, 102] } });
    show("deluge", {
      fields: [
        { label: "Down", value: "2 MiB/s", number: 2_000_000 },
        { label: "Up", value: "50 B/s", number: 50 },
        { label: "Downloading", value: "2", number: 2 },
        { label: "Torrents", value: "102", number: 102 },
      ],
      share: null,
      trouble: [],
    });
    // The two speeds on one chart.
    const chart = await screen.findByRole("img");
    expect(chart.getAttribute("aria-label")).toMatch(/^Speed, in 15-minute averages: Down now .*; Up now /);
    expect(screen.getByRole("heading", { name: "Hardly moved in the last 24 hours" })).toBeDefined();
    const still = section("Over time").querySelector("dl")!;
    // One that didn't move at all is above as it is (#1442's try-out: the
    // figures were on the page twice).
    expect([...still.children].map((el) => el.textContent)).toEqual(["Torrents102, up 2"]);
  });

  it("says so in a line where nothing moved, and has no charts where the server found none to draw", async () => {
    answers({ day: { up: [7, 7, 7], monitors: [8, 8, 8], down: [1, 1, 1] } });
    const data: LiteSnapshot = { fields: ["Up", "Monitors", "Down"].map((label) => ({ label, value: "1", number: 1 })), share: null, trouble: [] };
    const { unmount } = show("uptimekuma", data);
    await screen.findByText("Nothing moved in the last 24 hours.");
    expect(section("Over time").querySelector("dl")).toBeNull();
    unmount();
    for (const service of ["uptimekuma", "pihole"] as const) {
      const without = show(service, service === "pihole" ? { ...data, fields: data.fields.slice(0, 2) } : data, false, false);
      expect(screen.queryByRole("region", { name: "Over time" }), service).toBeNull();
      expect(section("Health")).toBeDefined();
      without.unmount();
    }
  });

  // Opened to see which there are: a count was all it said of those that were up.
  it("lists each thing one watches and how it is, a dozen until asked", async () => {
    answers();
    const checks = (statuses: string[]) => reading("healthchecks", { checks: { checks: statuses.map((status, i) => ({ name: i === 1 ? "" : `job-${i}`, status })) } });
    const { unmount } = show("healthchecks", checks(["up", "new", "paused", "grace", "down"]));
    expect(rows("Checks")).toEqual(["job-4Down", "job-3Late", "job-0Up", "Without a nameNew", "job-2Paused"]);
    unmount();
    const many = show("healthchecks", checks(Array(30).fill("up")));
    expect(rows("Checks")).toHaveLength(12);
    await userEvent.setup().click(screen.getByRole("button", { name: "Show all 30" }));
    expect(rows("Checks")).toHaveLength(30);
    many.unmount();
    const beats = { heartbeatList: Object.fromEntries([1, 0, 2, 3].map((status, id) => [id, [{ status: 1 }, { status }]])) };
    const page = { publicGroupList: [{ monitorList: ["NAS", "Router", "Printer", "Backup"].map((name, id) => ({ id, name })) }] };
    const uptime = show("uptimekuma", reading("uptimekuma", { beats, page }));
    expect(rows("Monitors")).toEqual(["RouterDown", "PrinterPending", "NASUp", "BackupIn maintenance"]);
    uptime.unmount();
    // Its page, which has their names, wasn't read.
    const nameless = show("uptimekuma", reading("uptimekuma", { beats }));
    expect(screen.queryByRole("region", { name: "Monitors" })).toBeNull();
    nameless.unmount();
    const at = (name: string, group: string, results: object[]) => ({ key: name, name, group, results });
    show("gatus", reading("gatus", { statuses: [at("Site", "", [{ success: true }]), at("Router", "Home", [{ success: false }]), at("New", "", [])] }));
    expect(rows("Endpoints")).toEqual(["Home/RouterFailing", "SiteUp", "NewNot checked yet"]);
  });

  // Added a moment ago, its day is empty for the first half hour.
  it("opens on the day, or on the hour until there's a day to draw", async () => {
    const get = answers({ hour: { up: [7, 6, 7], monitors: [8, 8, 8], down: [1, 2, 1] }, day: { up: [7] } });
    const data: LiteSnapshot = { fields: ["Up", "Monitors", "Down"].map((label) => ({ label, value: "1", number: 1 })), share: null, trouble: [] };
    show("uptimekuma", data);
    await screen.findAllByRole("img");
    expect(screen.getByRole("button", { name: "Hour" }).getAttribute("aria-pressed")).toBe("true");
    // Asked for, the day is shown as it is.
    await userEvent.setup().click(screen.getByRole("button", { name: "24 hours" }));
    await screen.findByText(/Collecting readings/);
    expect(screen.getByRole("button", { name: "24 hours" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(get.mock.calls.map(([url]) => String(url).split("=")[1])).toEqual(["day", "hour", "day"]));
  });

  it("has a page for every one of them, read or not", async () => {
    answers();
    for (const id of LITE_IDS) {
      const def = LITE_CATALOG[id];
      const { unmount } = show(id, { fields: def.fields.map((f) => ({ label: f.label, value: null, number: null })), share: null, trouble: [], unread: def.health.map((_, i) => i) });
      for (const f of def.fields) expect(screen.getAllByText(f.label).length, `${id}: ${f.label}`).toBeGreaterThan(0);
      expect(screen.queryByRole("region", { name: "Health" }) !== null, id).toBe(def.health.length > 0);
      unmount();
    }
  });
});
