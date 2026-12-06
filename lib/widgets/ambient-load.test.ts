import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { useScratchConfig } from "@/lib/testing/routes";
import { newInstance, type Settings } from "@/lib/schema";
import type { LayoutWidget } from "@/lib/layout";

// The server's half of a kiosk's ambient view (#649): only the parts the
// board shows are read.
let loadAmbient: typeof import("./ambient-load").loadAmbient;

const fetchWeather = vi.hoisted(() => vi.fn(async () => ({ temperature: 21, humidity: 40, code: 1, isDay: true })));
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  fetchWeather,
}));

const HOME_URL = "https://cal.example.test/home.ics";
const WORK_URL = "https://cal.example.test/work.ics";
const vevent = (uid: string, summary: string, start: string) =>
  ["BEGIN:VEVENT", `UID:${uid}`, `SUMMARY:${summary}`, `DTSTART:${start}`, "END:VEVENT"];
const ics = (...events: string[][]) => ["BEGIN:VCALENDAR", ...events.flat(), "END:VCALENDAR"].join("\r\n");

const home = { ...newInstance("calendar", "home-cal"), url: HOME_URL };
const work = { ...newInstance("calendar", "work-cal"), url: WORK_URL };
const unset = { ...newInstance("calendar", "unset-cal"), url: "" };
const soon = { ...newInstance("countdown", "soon"), items: [{ label: "Domain renewal", date: "2099-01-01" }] };
const notes = newInstance("notes", "notes");
const instances = [home, work, unset, soon, notes];

const row = (id: string, type: LayoutWidget["type"], hidden = false): LayoutWidget => ({ id, type, span: 8, hidden });
let settings: Settings;

beforeAll(async () => {
  await useScratchConfig();
  const config = await import("@/lib/config");
  await config.replaceWidgets(instances);
  settings = (await config.readConfigInternal()).settings;
  settings = { ...settings, weather: { ...settings.weather, enabled: true } };
  ({ loadAmbient } = await import("./ambient-load"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchWeather.mockClear();
});

function stubCalendars() {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(HOME_URL))
      return new Response(ics(vevent("1", "Dinner", "20990101T180000Z"), vevent("2", "Shared", "20990102T180000Z")));
    if (url.startsWith(WORK_URL))
      return new Response(ics(vevent("3", "Standup", "20990101T150000Z"), vevent("4", "Shared", "20990102T180000Z")));
    return new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const NOW = new Date("2098-12-31T12:00:00Z");

describe("loadAmbient", () => {
  it("reads the board's calendars as one, the weather, its countdowns", async () => {
    stubCalendars();
    const data = await loadAmbient({
      settings,
      widgets: [row("home-cal", "calendar"), row("work-cal", "calendar"), row("soon", "countdown"), row("w", "weather"), row("s", "status"), row("f", "favorites")],
      instances,
      statusEnabled: true,
      now: NOW,
    });
    // In order, an event both calendars carry listed once.
    expect(data.events?.map((e) => e.summary)).toEqual(["Standup", "Dinner", "Shared"]);
    expect(data.countdowns).toEqual([{ label: "Domain renewal", date: "2099-01-01" }]);
    expect(fetchWeather).toHaveBeenCalledOnce();
    expect(data).toMatchObject({ now: NOW.getTime(), weather: true, initialWeather: { temperature: 21 }, status: true, favorites: true });
  });

  it("reads nothing the board doesn't show", async () => {
    const fetchMock = stubCalendars();
    const data = await loadAmbient({
      settings,
      // A hidden calendar, one with no address yet, and a notes card.
      widgets: [row("home-cal", "calendar", true), row("unset-cal", "calendar"), row("notes", "notes")],
      instances,
      statusEnabled: true,
      now: NOW,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchWeather).not.toHaveBeenCalled();
    expect(data).toMatchObject({ weather: false, initialWeather: null, status: false, events: null, countdowns: [], favorites: false });
  });

  it("leaves out the weather and status when they're off for the site", async () => {
    stubCalendars();
    const data = await loadAmbient({
      settings: { ...settings, weather: { ...settings.weather, enabled: false } },
      widgets: [row("h", "headerCard")],
      instances,
      statusEnabled: false,
      now: NOW,
    });
    expect(fetchWeather).not.toHaveBeenCalled();
    expect(data).toMatchObject({ weather: false, status: false });
  });
});
