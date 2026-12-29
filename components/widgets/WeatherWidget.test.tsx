import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { CardForecast } from "@/lib/weather";
import WeatherWidget from "./WeatherWidget";

// A weather card (#1226): the weather now, and the hours or days ahead.
const prefs = vi.hoisted(() => ({ units: "imperial", location: { latitude: 41.88, longitude: -87.63, label: "Chicago, Illinois, US" } as { latitude: number; longitude: number; label?: string; isDefault?: boolean } }));
const poll = vi.hoisted(() => ({ load: null as null | ((signal: AbortSignal) => Promise<void>) }));
vi.mock("../usePolling", () => ({ usePolling: (load: (signal: AbortSignal) => Promise<void>) => void (poll.load = load) }));
vi.mock("../PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "America/Chicago", siteUnits: "imperial", ...prefs }) }));
beforeEach(() => void vi.useFakeTimers({ now: Date.parse(NOW), toFake: ["Date", "setTimeout", "clearTimeout"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  prefs.units = "imperial";
  delete prefs.location.isDefault;
});

// A quarter past nine there, six hours behind UTC.
const NOW = "2026-12-22T15:15:00.000Z";
const forecast: CardForecast = {
  utcOffsetSeconds: -6 * 3600,
  current: { temperature: 50, humidity: 62, code: 3, isDay: true, feelsLike: 41 },
  hourly: Array.from({ length: 24 }, (_, i) => ({ time: new Date(Date.parse("2026-12-22T09:00Z") + i * 3_600_000).toISOString().slice(0, 16), temperature: 49 + i, code: 61, precipProbability: i < 2 ? 0 : i * 5 - 5, isDay: true })),
  // From a Tuesday.
  daily: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${22 + i}`, code: 0, max: 59 + i, min: 32 + i, precipProbabilityMax: i === 2 ? null : i === 1 ? 40 : 0 })),
};
const mount = (p: Partial<Parameters<typeof WeatherWidget>[0]> = {}) => render(<WeatherWidget initial={forecast} initialNow={NOW} show="now" hours={6} days={5} {...p} />);
const rows = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem");

const box = (name: string) => screen.getByRole("list", { name }).parentElement!.className;

describe("WeatherWidget", () => {
  it("has the weather now with today's high and low and its place, all in its link, and nothing ahead", () => {
    mount();
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/weather");
    for (const said of ["Chicago, Illinois, US", "50°F", "Overcast", "High 59° · Low 32°", "Feels like 41°", "62% humidity"]) expect(link.textContent).toContain(said);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("has the next hours, and the days only where it's wide", () => {
    mount({ show: "hours", hours: 12 });
    const hours = rows("Next hours");
    expect(hours).toHaveLength(12);
    expect(hours[0].textContent).toBe("10 AM🌧️Rain50°");
    expect(hours[3].textContent).toBe("1 PM🌧️Rain53°15% chance of rain or snow");
    expect(box("Next hours")).not.toContain("hidden");
    expect(box("Days from today")).toMatch(/(^| )hidden @min-\[42rem\]:block/);
    // What's ahead isn't in the link's name.
    expect(screen.getByRole("link").textContent).not.toContain("10 AM");
  });

  // #1252: "11 PM", "12 AM", "1 AM", with nothing to say they're tomorrow's.
  it("gives midnight the name of the day it starts", () => {
    const at = Date.parse("2026-12-23T03:15:00.000Z");
    vi.setSystemTime(at);
    mount({ show: "hours", hours: 12, initialNow: new Date(at).toISOString() });
    const labels = rows("Next hours").map((h) => h.firstElementChild!);
    expect(labels.slice(0, 4).map((l) => l.querySelector("[aria-hidden]")?.textContent ?? l.textContent)).toEqual(["10 PM", "11 PM", "Wed", "1 AM"]);
    expect(labels[2].querySelector(".sr-only")!.textContent).toBe("12 AM on Wednesday");
  });

  // #1252: "6 PM" as the next hour, beside a clock reading 11:39 AM.
  it("gives the time there where the place's clock isn't the reader's, and there are hours to read by it", () => {
    mount({ show: "hours" });
    expect(screen.getByRole("link").textContent).not.toContain("there");
    cleanup();
    const sydney = { ...forecast, utcOffsetSeconds: 11 * 3600, hourly: forecast.hourly.map((h) => ({ ...h, time: new Date(Date.parse(`${h.time}Z`) + 17 * 3_600_000).toISOString().slice(0, 16) })), daily: forecast.daily.slice(1) };
    mount({ show: "hours", initial: sydney });
    expect(screen.getByRole("link").textContent).toContain("· 2:15 AM there");
    cleanup();
    mount({ initial: sydney });
    expect(screen.getByRole("link").textContent).not.toContain("there");
  });

  it("has as many days as asked, from today, and the hours only where it's wide", () => {
    mount({ show: "days", days: 3 });
    expect(rows("Days from today").map((d) => d.textContent)).toEqual(["Today0% chance of rain or snow☀️ClearHigh 59°Low 32°", "Wed40% chance of rain or snow☀️ClearHigh 60°Low 33°", "Thu☀️ClearHigh 61°Low 34°"]);
    // Today's high and low are said once (#1252), and beside the hours where
    // the days have no room.
    expect(screen.getByRole("link").textContent).not.toContain("High");
    expect(rows("Next hours")).toHaveLength(6);
    expect(box("Next hours")).toMatch(/(^| )hidden @min-\[42rem\]:block/);
  });

  // An older reading, seen after midnight there, called yesterday "Today".
  it("starts from this hour and today by the place's clock, on a board left open too", () => {
    mount({ show: "days", days: 3 });
    const link = () => screen.getByRole("link").textContent;
    expect(link()).toContain("50°F");
    act(() => {
      vi.setSystemTime(Date.parse("2026-12-23T06:05:00Z"));
      vi.runOnlyPendingTimers();
    });
    expect(rows("Days from today").map((d) => d.textContent)).toEqual(["Today40% chance of rain or snow☀️ClearHigh 60°Low 33°", "Thu☀️ClearHigh 61°Low 34°", "Fri0% chance of rain or snow☀️ClearHigh 62°Low 35°"]);
    expect(rows("Next hours")[0].textContent).toMatch(/^1 AM/);
  });

  it("shows nothing of a reading a day old", () => {
    vi.setSystemTime(Date.parse("2026-12-23T15:15:00Z"));
    mount({ show: "days" });
    expect(screen.getByRole("link").textContent).toContain("Couldn't load the weather.");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says nothing of what isn't reported", () => {
    mount({ initial: { ...forecast, current: { ...forecast.current, feelsLike: null }, daily: [] } });
    expect(screen.getByRole("link").textContent).not.toMatch(/Feels like|High/);
  });

  it("is told in the viewer's units before their own reading comes", () => {
    prefs.units = "metric";
    mount({ show: "days", days: 3 });
    expect(screen.getByRole("link").textContent).toContain("10°C");
    expect(rows("Days from today")[0].textContent).toContain("High 15°Low 0°");
  });

  it("asks once for the cards of one place, and again half a minute on", async () => {
    const fetched = vi.fn(async () => new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetched);
    const signal = () => new AbortController().signal;
    mount();
    const load = poll.load!;
    await act(async () => void (await Promise.all([load(signal()), load(signal())])));
    expect(fetched).toHaveBeenCalledTimes(1);
    // A failure isn't kept for the next to ask.
    await act(() => load(signal()));
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("says it's loading, then that it couldn't, and keeps its link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    mount({ initial: null, show: "days" });
    expect(screen.getByRole("link").textContent).toContain("Loading the weather…");
    await act(() => poll.load!(new AbortController().signal));
    expect(screen.getByRole("link").textContent).toContain("Couldn't load the weather.");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("keeps what it had when a later reading fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    mount();
    await act(() => poll.load!(new AbortController().signal));
    expect(screen.getByRole("link").textContent).toContain("50°F");
  });

  // The second try-out: Chicago's figures under Berlin's name, on every load.
  it("keeps the room of someone's own place's weather until it comes, with none of the site's to be read", () => {
    prefs.location.isDefault = false;
    mount({ show: "days" });
    expect(screen.getByRole("link").textContent).toContain("Loading the weather…");
    expect(screen.getByText("Overcast").closest(".invisible")).not.toBeNull();
    expect(document.querySelector("ul")!.closest(".invisible")).not.toBeNull();
  });

  // #1476: it went by a forecast hours old, and said nothing of it.
  it("says when its forecast is from once a newer one can't be had", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    mount({ initial: { ...forecast, current: { ...forecast.current, time: "2026-12-22T09:15" } } });
    const at = async (iso: string) => {
      vi.setSystemTime(Date.parse(iso));
      await act(async () => void vi.runOnlyPendingTimers());
      return screen.getByRole("link").textContent;
    };
    // An old one that's about to be replaced isn't said to be.
    expect(await at("2026-12-22T19:20:00Z")).not.toContain("Forecast from");
    await act(() => poll.load!(new AbortController().signal));
    expect(await at("2026-12-22T19:20:00Z")).toContain("Forecast from 9:15 AM");
    expect(await at("2026-12-23T06:05:00Z")).toContain("Forecast from yesterday, 9:15 AM");
    cleanup();
    vi.setSystemTime(Date.parse(NOW));
    mount({ initial: { ...forecast, current: { ...forecast.current, time: "2026-12-22T09:15" } } });
    await act(() => poll.load!(new AbortController().signal));
    expect(await at(NOW)).not.toContain("Forecast from");
  });

  it("keeps to the hours and days it has while no newer reading comes", () => {
    mount({ show: "days", days: 3 });
    act(() => {
      vi.setSystemTime(Date.parse("2026-12-22T19:20:00Z"));
      vi.runOnlyPendingTimers();
    });
    const link = screen.getByRole("link").textContent;
    // One o'clock's forecast, with no word of what it doesn't say.
    expect(link).toContain("53°F");
    expect(link).toContain("Rain");
    expect(link).not.toMatch(/humidity|Feels like/);
    expect(rows("Days from today")).toHaveLength(3);
  });
});
