import { describe, it, expect, vi, afterEach } from "vitest";
import {
  windDirectionLabel,
  windUnitLabel,
  precipUnitLabel,
  uvLabel,
  formatClock,
  unitSymbol,
  fetchWeather,
  cardForecast,
  cardForecastAt,
  cardForecastIn,
  type CardForecast,
  fetchForecast,
  forecastAt,
  hourLabel,
  locationMinuteOfDay, placeLine, placeName, weatherCodeToIcon } from "./weather";

describe("windDirectionLabel", () => {
  it("maps cardinal degrees to compass points", () => {
    expect(windDirectionLabel(0)).toBe("N");
    expect(windDirectionLabel(90)).toBe("E");
    expect(windDirectionLabel(180)).toBe("S");
    expect(windDirectionLabel(270)).toBe("W");
    expect(windDirectionLabel(45)).toBe("NE");
  });

  it("wraps and handles out-of-range/negative degrees", () => {
    expect(windDirectionLabel(360)).toBe("N");
    expect(windDirectionLabel(720)).toBe("N");
    expect(windDirectionLabel(-90)).toBe("W");
  });
});

describe("uvLabel", () => {
  it("bands the WHO UV scale", () => {
    expect(uvLabel(0)).toBe("Low");
    expect(uvLabel(2.9)).toBe("Low");
    expect(uvLabel(3)).toBe("Moderate");
    expect(uvLabel(6)).toBe("High");
    expect(uvLabel(8)).toBe("Very high");
    expect(uvLabel(11)).toBe("Extreme");
  });
});

describe("formatClock", () => {
  it("formats local time strings as a 12-hour clock", () => {
    expect(formatClock("2026-06-23T06:42")).toBe("6:42 AM");
    expect(formatClock("2026-06-23T00:05")).toBe("12:05 AM");
    expect(formatClock("2026-06-23T12:00")).toBe("12:00 PM");
    expect(formatClock("2026-06-23T20:31")).toBe("8:31 PM");
  });

  it("returns a dash for malformed input", () => {
    expect(formatClock("nope")).toBe("—");
  });
});

describe("unit labels", () => {
  it("returns the right symbols per unit system", () => {
    expect(unitSymbol("imperial")).toBe("°F");
    expect(unitSymbol("metric")).toBe("°C");
    expect(windUnitLabel("imperial")).toBe("mph");
    expect(windUnitLabel("metric")).toBe("km/h");
    expect(precipUnitLabel("imperial")).toBe("in");
    expect(precipUnitLabel("metric")).toBe("mm");
  });
});

describe("fetchWeather", () => {
  afterEach(() => vi.unstubAllGlobals());

  const mockFetch = (body: unknown, ok = true) =>
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok, json: async () => body })
    );

  it("returns the current conditions on a well-formed response", async () => {
    mockFetch({
      current: { temperature_2m: 21, relative_humidity_2m: 60, weather_code: 1 },
    });
    expect(await fetchWeather(0, 0, "metric")).toEqual({
      temperature: 21,
      humidity: 60,
      code: 1,
      isDay: true,
    });
  });

  it("reports night when the API says is_day: 0 (header shows a moon, #270)", async () => {
    mockFetch({
      current: { temperature_2m: 12, relative_humidity_2m: 80, weather_code: 0, is_day: 0 },
    });
    expect((await fetchWeather(0, 0, "metric"))?.isDay).toBe(false);
  });

  it("returns null when a required numeric field is missing (no NaN render)", async () => {
    mockFetch({ current: { relative_humidity_2m: 60, weather_code: 1 } });
    expect(await fetchWeather(0, 0, "metric")).toBeNull();
  });

  it("coerces a missing humidity to 0 rather than failing", async () => {
    mockFetch({ current: { temperature_2m: 21, weather_code: 1 } });
    expect(await fetchWeather(0, 0, "metric")).toEqual({
      temperature: 21,
      humidity: 0,
      code: 1,
      isDay: true,
    });
  });
});

describe("fetchForecast", () => {
  afterEach(() => vi.unstubAllGlobals());

  // #466: Open-Meteo reports current.time on a 15-minute grid, and from :15
  // the hour's own slot compared as already past, so the strip and the
  // current UV and rain chance skipped to the next hour.
  it("starts the hourly strip at the current hour after a quarter past", async () => {
    const hours = ["2026-11-14T09:00", "2026-11-14T10:00", "2026-11-14T11:00"];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          current: { time: "2026-11-14T10:15", temperature_2m: 12, weather_code: 1 },
          hourly: {
            time: hours,
            temperature_2m: [10, 11, 12],
            weather_code: [1, 1, 1],
            precipitation_probability: [10, 20, 30],
            is_day: [1, 1, 1],
            uv_index: [1, 2, 3],
          },
          daily: {
            time: ["2026-11-14"],
            weather_code: [1],
            temperature_2m_max: [14],
            temperature_2m_min: [8],
          },
        }),
      })
    );
    const f = await fetchForecast(0, 0, "metric");
    expect(f?.hourly.map((h) => h.time)).toEqual(hours.slice(1));
    expect(f?.current.uvIndex).toBe(2);
    expect(f?.current.precipProbability).toBe(20);
    // When it's from, which a card has too, to say once it's old (#1476).
    expect(cardForecast(f!).current.time).toBe("2026-11-14T10:15");
  });

  // A server that leaves something out: no reading, or none of that, rather
  // than one of 0° (#1226).
  it("is no reading without a temperature, and leaves out a day or an hour without one", async () => {
    const answer = (current: object) => ({
      current: { time: "2026-11-14T10:15", weather_code: 1, ...current },
      hourly: { time: ["2026-11-14T10:00", "2026-11-14T11:00"], temperature_2m: [10, null], weather_code: [1, 1] },
      daily: { time: ["2026-11-14", "2026-11-15"], weather_code: [1, 1], temperature_2m_max: [14, null], temperature_2m_min: [8, null] },
    });
    const read = async (current: object) => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json(answer(current))));
      return fetchForecast(0, 0, "metric");
    };
    expect(await read({ temperature_2m: null })).toBeNull();
    expect(await read({ temperature_2m: 12, weather_code: null })).toBeNull();
    const f = await read({ temperature_2m: 12 });
    expect(f?.current.feelsLike).toBeNull();
    expect(f?.hourly.map((h) => h.temperature)).toEqual([10]);
    expect(f?.daily.map((d) => d.date)).toEqual(["2026-11-14"]);
    expect((await read({ temperature_2m: 12, apparent_temperature: 9 }))?.current.feelsLike).toBe(9);
  });
});

// What a weather card is sent (#1226).
describe("cardForecast", () => {
  const hour = (h: number) => ({ time: `2026-11-14T${String(h).padStart(2, "0")}:00`, temperature: 50 + h, code: 1, precipProbability: 0, isDay: true });
  const day = (n: number) => ({ date: `2026-11-${n}`, code: 3, max: 59, min: 41, precipProbabilityMax: 10, uvIndexMax: 2, windMax: 9, sunrise: "", sunset: "" });
  const current = { temperature: 50, humidity: 60, code: 3, isDay: true, feelsLike: 41, cloudCover: 1, pressure: 1, windSpeed: 1, windDirection: 1, windGusts: 1, precipitation: 0, precipProbability: 0, uvIndex: 1 };
  const card = cardForecast({ current, hourly: Array.from({ length: 24 }, (_, h) => hour(h)), daily: [14, 15, 16, 17, 18, 19, 20].map(day), utcOffsetSeconds: 0 });

  it("is the weather now, the day's hours and the week, and no more", () => {
    expect(card.current).toEqual({ temperature: 50, humidity: 60, code: 3, isDay: true, feelsLike: 41 });
    expect(card.hourly).toHaveLength(24);
    expect(card.daily).toHaveLength(7);
    expect(card.daily[0]).toEqual({ date: "2026-11-14", code: 3, max: 59, min: 41, precipProbabilityMax: 10 });
  });

  it("is told whole in the other units", () => {
    const c = cardForecastIn(card, "imperial", "metric");
    expect([c.current.temperature, c.current.feelsLike, c.daily[0].max, c.daily[0].min, c.hourly[9].temperature]).toEqual([10, 5, 15, 5, 15]);
    expect(cardForecastIn(card, "metric", "metric")).toBe(card);
  });
});

describe("hourLabel", () => {
  it("reads the hour as written, not in the browser's zone", () => {
    expect(["00", "09", "12", "23"].map((h) => hourLabel(`2026-11-14T${h}:00`))).toEqual(["12 AM", "9 AM", "12 PM", "11 PM"]);
  });
});

// A forecast by the place's clock (#1226).
describe("forecastAt", () => {
  type At = { hourly: { time: string }[]; daily: { date: string }[]; utcOffsetSeconds: number | null };
  const f: At = {
    hourly: ["2026-11-14T22:00", "2026-11-14T23:00", "2026-11-15T00:00", "2026-11-15T01:00"].map((time) => ({ time })),
    daily: ["2026-11-14", "2026-11-15", "2026-11-16"].map((date) => ({ date })),
    // Tokyo.
    utcOffsetSeconds: 9 * 3600,
  };
  const at = (iso: string, from = f) => {
    const g = forecastAt(from, Date.parse(iso));
    return g && [g.hourly[0].time, g.daily[0].date];
  };

  it("starts at this hour and today there", () => {
    expect(at("2026-11-14T13:40Z")).toEqual(["2026-11-14T22:00", "2026-11-14"]);
    expect(at("2026-11-14T14:59Z")).toEqual(["2026-11-14T23:00", "2026-11-14"]);
    expect(at("2026-11-14T15:00Z")).toEqual(["2026-11-15T00:00", "2026-11-15"]);
  });

  it("is nothing once every hour is past, and as it came for a place that doesn't say its time", () => {
    expect(at("2026-11-14T17:00Z")).toBeNull();
    expect(at("2026-11-20T17:00Z", { ...f, utcOffsetSeconds: null })).toEqual(["2026-11-14T22:00", "2026-11-14"]);
  });
});

// #1226's second try-out: an hour into an outage the whole card went, with
// days of forecast still good.
describe("cardForecastAt", () => {
  const f: CardForecast = {
    current: { temperature: 50, humidity: 62, code: 3, isDay: true, feelsLike: 41 },
    hourly: [9, 10, 11, 12].map((h) => ({ time: `2026-12-22T${String(h).padStart(2, "0")}:00`, temperature: 40 + h, code: 61, precipProbability: 5, isDay: false })),
    daily: [{ date: "2026-12-22", code: 0, max: 59, min: 32, precipProbabilityMax: 0 }],
    utcOffsetSeconds: 0,
  };
  const now = (iso: string) => cardForecastAt(f, Date.parse(iso))?.current;
  it("has the reading's own weather now, over the turn of an hour too", () => {
    expect(now("2026-12-22T09:55Z")).toBe(f.current);
    expect(now("2026-12-22T10:05Z")).toBe(f.current);
  });
  it("has this hour's forecast for it once it's old, and nothing once no hour's left", () => {
    expect(now("2026-12-22T11:01Z")).toEqual({ temperature: 51, code: 61, isDay: false, humidity: null, feelsLike: null });
    expect(now("2026-12-22T13:00Z")).toBeUndefined();
  });
});

// #486: the sun arc placed "now" by the browser's clock against sunrise and
// sunset in the location's own time.
describe("locationMinuteOfDay", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the time of day in the location's zone, not the browser's", () => {
    // 14:00 UTC is 10:00 in New York (EDT, -4h) and 23:00 in Tokyo (+9h).
    const at = Date.parse("2026-06-30T14:00:00Z");
    expect(locationMinuteOfDay(at, -4 * 3600)).toBe(10 * 60);
    expect(locationMinuteOfDay(at, 9 * 3600)).toBe(23 * 60);
    // Wraps past midnight: 02:30 UTC is 22:30 the day before in New York.
    expect(locationMinuteOfDay(Date.parse("2026-06-30T02:30:00Z"), -4 * 3600)).toBe(
      22 * 60 + 30
    );
    // A half-hour zone: 14:00 UTC is 19:30 in India (+5:30).
    expect(locationMinuteOfDay(at, 5.5 * 3600)).toBe(19 * 60 + 30);
  });

  it("falls back to the browser's zone without an offset", () => {
    const at = Date.parse("2026-06-30T14:07:00Z");
    const d = new Date(at);
    expect(locationMinuteOfDay(at, null)).toBe(d.getHours() * 60 + d.getMinutes());
  });

  it("keeps the location's offset from the forecast", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          utc_offset_seconds: -14400,
          current: { time: "2026-06-30T10:00", temperature_2m: 20, weather_code: 0 },
          hourly: { time: [], temperature_2m: [], weather_code: [] },
          daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [] },
        }),
      })
    );
    expect((await fetchForecast(0, 0, "metric"))?.utcOffsetSeconds).toBe(-14400);
  });
});

// #741: the weather says where it's for, and when that's a guess.
describe("placeName and placeLine", () => {
  it("name a place as picked, a guess as near, and nothing without a name", () => {
    expect(placeName({ label: "Chicago, Illinois, US" })).toBe("Chicago, Illinois, US");
    expect(placeLine({ label: "Chicago, Illinois, US" })).toBe("Chicago, Illinois, US");
    expect(placeName({ label: "Arlington, US", guessed: true })).toBe("Near Arlington, US");
    expect(placeLine({ label: "Arlington, US", guessed: true })).toBe("Near Arlington, US, from your connection");
    expect(placeName({})).toBe("");
    expect(placeLine({ label: "  ", guessed: true })).toBe("");
  });
});

// #1252: a partly cloudy night had a clear one's bare moon.
describe("weatherCodeToIcon", () => {
  it("tells a partly cloudy night from a clear one", () => {
    expect([0, 1, 2, 3].map((code) => weatherCodeToIcon(code, false))).toEqual(["🌙", "🌙", "☁️", "☁️"]);
    expect([0, 1, 2, 3].map((code) => weatherCodeToIcon(code))).toEqual(["☀️", "🌤️", "🌤️", "☁️"]);
  });
});
