import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { History } from "@/lib/monitor-history";
import type { LiteSnapshot } from "@/lib/services/registry";
import { LITE_CATALOG, LITE_IDS, type LiteServiceId } from "@/lib/services/catalog";
import { mapLiteSnapshot } from "@/lib/services/lite";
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
const show = (service: LiteServiceId, data: LiteSnapshot, alerts = false) =>
  render(
    <MonitorIntegrationContext.Provider value="it">
      <MonitorLabelContext.Provider value={LITE_CATALOG[service].label}>
        <LiteDetail service={service} data={data} alerts={alerts} />
      </MonitorLabelContext.Provider>
    </MonitorIntegrationContext.Provider>
  );
const section = (name: string) => screen.getByRole("region", { name });
const rows = (name: string) => within(section(name)).getAllByRole("listitem").map((li) => li.textContent);

afterEach(() => vi.unstubAllGlobals());

// A lighter integration's page (#1442), made from its definition.
describe("LiteDetail", () => {
  it("shows every figure, with what a card has no room for", async () => {
    answers();
    const emby = mapLiteSnapshot(LITE_CATALOG.emby, {
      sessions: [{ NowPlayingItem: { Name: "Dune", Type: "Movie" }, PlayState: { PlayMethod: "Transcode", IsPaused: true } }],
      counts: { MovieCount: 48_302, SeriesCount: 143 },
    });
    show("emby", emby);
    expect(screen.getByText("Transcoding").parentElement!.textContent).toBe("Transcoding1of 1 stream");
    // A card says 48k.
    expect(screen.getByText("Movies").parentElement!.textContent).toBe("Movies48k48,302");
    expect(rows("Playing now")).toEqual(["DunePaused"]);
    await screen.findByText(/Collecting readings/);
  });

  it("says how long ago a moment was, and charts only the figures beside it (#1166)", async () => {
    answers({ day: { applications: [4, 4, 4], clients: [3, 3, 3] } });
    show("gotify", mapLiteSnapshot(LITE_CATALOG.gotify, { newest: { messages: [{ date: "2026-12-30T09:00:00Z" }] }, applications: [{}, {}], clients: [{}] }, undefined, Date.UTC(2026, 11, 30, 12)));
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
  it("says each thing it checks in words, what's wrong first and all of it named", async () => {
    answers();
    const targets = [
      { health: "up", labels: { instance: "nas:9100" } },
      ...["a", "b", "c", "d", "e"].map((n) => ({ health: "down", labels: { instance: `${n}:9100` } })),
    ];
    const data = mapLiteSnapshot(LITE_CATALOG.prometheus, {
      targets: { data: { activeTargets: targets } },
      tsdb: { data: { headStats: { numSeries: 10 } } },
      alerts: { data: { alerts: [{ state: "firing", labels: { severity: "warning", alertname: "HighLoad" } }] } },
    });
    show("prometheus", data, true);
    expect(rows("Health")).toEqual([
      "5 targets are downa:9100b:9100c:9100d:9100e:9100Needs fixing",
      "1 warning is firingHighLoadWorth a look",
      "No critical alerts are firingOK",
    ]);
    const change = screen.getByRole("link", { name: "Change its alerts" });
    expect(change.getAttribute("href")).toBe("/admin/integrations?edit=it&section=alerts");
    await screen.findByText(/Collecting readings/);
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
    expect(rows("Health")).toEqual(["Couldn’t check that blocking is onPi-hole didn’t answer that part this time, so a problem there goes unseen until it does.Not read"]);
  });

  // #1415
  it("says what's news beside what's wrong, as no problem", () => {
    answers();
    const at = (name: string, more: object) => ({ name, displayName: name, updateAvailable: false, ...more });
    const waiting = at("jellyfin", { updateAvailable: true, result: { tag: "10.11.2" }, updateKind: { remoteValue: "10.11.2" } });
    const { unmount } = show("wud", mapLiteSnapshot(LITE_CATALOG.wud, { app: {}, containers: [waiting, at("mealie", {}), at("immich", { error: { message: "HTTP 429" } })] }));
    expect(rows("Health")).toEqual(["1 container couldn't be checkedimmichWorth a look", "1 container has an updatejellyfin 10.11.2Good to know"]);
    unmount();
    show("wud", mapLiteSnapshot(LITE_CATALOG.wud, { app: {}, containers: [at("mealie", {})] }));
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
    expect(chart.getAttribute("aria-label")).toMatch(/^Speed: Down now .*; Up now /);
    expect(screen.getByRole("heading", { name: "Hardly moved in the last 24 hours" })).toBeDefined();
    const still = section("Over time").querySelector("dl")!;
    expect([...still.children].map((el) => el.textContent)).toEqual(["Downloading2", "Torrents102, up 2"]);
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
