import { afterEach, describe, it, expect, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type { Forecast } from "@/lib/weather";
import WeatherDetails, { conditionWash, sunAlong } from "./WeatherDetails";

const poll = vi.hoisted(() => ({ load: null as null | ((signal: AbortSignal) => Promise<void>) }));
vi.mock("./usePolling", () => ({ usePolling: (load: (signal: AbortSignal) => Promise<void>) => void (poll.load = load) }));
vi.mock("./WeatherEffects", async (original) => ({ ...(await original<typeof import("./WeatherEffects")>()), default: () => null }));
vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({ timezone: "UTC", timeFormat: "24h", units: "metric", siteUnits: "metric", location: { latitude: 0, longitude: 0 } }),
  useLookPrefs: () => ({ surfaceIsLight: false, motion: false }),
}));

// #1476: with no newer one to be had, the page showed the morning's as now.
describe("a forecast no newer one can be had for", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const forecast: Forecast = {
    current: { time: "2026-12-22T09:15", temperature: 5, humidity: 62, code: 3, isDay: true, feelsLike: 1, cloudCover: 0, pressure: 1000, windSpeed: 0, windDirection: 0, windGusts: 0, precipitation: 0, precipProbability: 0, uvIndex: 0 },
    hourly: Array.from({ length: 24 }, (_, i) => ({ time: new Date(Date.parse("2026-12-22T09:00Z") + i * 3_600_000).toISOString().slice(0, 16), temperature: 5, code: 3, precipProbability: 0, isDay: true })),
    daily: [22, 23].map((d) => ({ date: `2026-12-${d}`, code: 3, max: 6, min: 1, precipProbabilityMax: 0, uvIndexMax: 0, windMax: 0, sunrise: `2026-12-${d}T08:00`, sunset: `2026-12-${d}T16:00` })),
    utcOffsetSeconds: 0,
  };
  it("says when it's from, once it's over an hour old", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const shown = async (iso: string) => {
      vi.useFakeTimers({ now: Date.parse(iso), toFake: ["Date"] });
      const { container, unmount } = render(<WeatherDetails initial={forecast} />);
      const before = container.textContent;
      await act(() => poll.load!(new AbortController().signal));
      const after = container.textContent;
      unmount();
      return [before, after];
    };
    const [before, after] = await shown("2026-12-22T14:00Z");
    expect(before).not.toContain("From 09:15");
    expect(after).toContain("From 09:15. A newer forecast couldn't be loaded.");
    expect((await shown("2026-12-22T09:50Z"))[1]).not.toContain("From 09:15");
  });
});

describe("conditionWash", () => {
  // #485: the snow test ran first and took in 71–86, so rain showers
  // (80–82) got the brighter snow wash.
  it("gives rain showers the rain wash and snow showers the snow wash", () => {
    const rain = conditionWash(61, true);
    const snow = conditionWash(71, true);
    expect(rain).not.toBe(snow);
    for (const code of [80, 81, 82]) expect(conditionWash(code, true)).toBe(rain);
    for (const code of [85, 86]) expect(conditionWash(code, true)).toBe(snow);
  });
});

// #959: at night the sun sat at sunrise on the arc.
describe("sunAlong", () => {
  const sunrise = 7 * 60 + 12;
  const sunset = 16 * 60 + 48;
  it("puts the sun along the arc by day", () => {
    expect(sunAlong(sunrise, sunset, sunrise)).toBe(0);
    expect(sunAlong(sunrise, sunset, (sunrise + sunset) / 2)).toBe(0.5);
    expect(sunAlong(sunrise, sunset, sunset)).toBe(1);
  });
  it("shows no sun before sunrise or after sunset", () => {
    expect(sunAlong(sunrise, sunset, 50)).toBeNull();
    expect(sunAlong(sunrise, sunset, 21 * 60 + 49)).toBeNull();
  });
});
