// Shared Open-Meteo weather fetch + presentation helpers. Used both server-side
// (to render the admin-default location into the initial HTML) and client-side
// (to re-fetch when a visitor's detected/overridden location differs).
import { log, hostOf, errorReason } from "./log";
import { timeOfDay, timeString, type TimeFormat } from "./datetime";
import { fetchWithTimeout } from "./fetch-body";

export type Units = "imperial" | "metric";

// Where the server sends its weather requests. Open-Meteo is self-hostable, so
// CTRLCENTER_WEATHER_API lets an instance point at its own deployment (it must
// speak the same /v1/forecast API). Server-side only: in the browser bundle
// the env access compiles to undefined, so a visitor's client-side re-fetch
// (for their own location) still goes to the public API.
const WEATHER_API_BASE =
  process.env.CTRLCENTER_WEATHER_API || "https://api.open-meteo.com";

// Cap every weather request so an unresponsive Open-Meteo can't hang the
// server-rendered home page (or the /weather page) — without this the fetch has
// no timeout and blocks the render until the socket eventually gives up. Kept
// short: weather is a nice-to-have that the widget also re-fetches client-side,
// so on a timeout the fetch aborts, we return null, and the page renders now
// with the widget filling in (or hiding) rather than waiting on a slow upstream.
const WEATHER_TIMEOUT_MS = 3000;
// In the browser nothing waits on it, so a slow answer is still an answer: at
// three seconds a slow line never got one (#1226).
const timeoutMs = () => (typeof window === "undefined" ? WEATHER_TIMEOUT_MS : 15_000);

export type CurrentWeather = {
  temperature: number;
  humidity: number;
  code: number;
  // Night swaps the clear-sky sun for a moon (weatherCodeToIcon). Defaults to
  // day when the API omits it.
  isDay: boolean;
};

export async function fetchWeather(
  latitude: number,
  longitude: number,
  units: Units,
  // The client poll's signal (components/usePolling.ts): an aborted request
  // resolves to null without logging.
  signal?: AbortSignal
): Promise<CurrentWeather | null> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,relative_humidity_2m,weather_code,is_day",
    temperature_unit: units === "metric" ? "celsius" : "fahrenheit",
    timezone: "auto",
  });

  const url = `${WEATHER_API_BASE}/v1/forecast?${params}`;
  try {
    const res = await fetchWithTimeout(
      url,
      // Server-side, cache for 30 min; the option is ignored in the browser.
      { next: { revalidate: 1800 }, signal },
      timeoutMs()
    );
    if (!res.ok) {
      log.warn("weather fetch failed", { host: hostOf(url), status: res.status });
      return null;
    }
    const data = await res.json();
    const current = data.current;
    if (!current) return null;
    // Guard the fields like fetchForecast does: bail if the API omits a required
    // numeric (so the widget hides rather than rendering NaN°), and coerce the
    // rest.
    if (
      typeof current.temperature_2m !== "number" ||
      typeof current.weather_code !== "number"
    ) {
      return null;
    }
    return {
      temperature: current.temperature_2m,
      humidity:
        typeof current.relative_humidity_2m === "number"
          ? current.relative_humidity_2m
          : 0,
      code: current.weather_code,
      isDay: current.is_day !== 0,
    };
  } catch (e) {
    if (signal?.aborted) return null;
    log.warn("weather fetch error", { host: hostOf(url), reason: errorReason(e) });
    return null;
  }
}

// The fuller current conditions shown on the /weather page (the header widget
// uses the lean CurrentWeather above). uvIndex / precipProbability come from the
// current hour of the hourly series (Open-Meteo has no "current" field for them).
export type CurrentDetail = CurrentWeather & {
  // When it was read, by the place's own clock ("2026-12-29T10:15").
  time?: string;
  // Null when it's not reported.
  feelsLike: number | null;
  isDay: boolean;
  cloudCover: number;
  pressure: number;
  windSpeed: number;
  windDirection: number;
  windGusts: number;
  precipitation: number;
  precipProbability: number;
  uvIndex: number;
};

// A single hour / day in the forecast. Times are ISO strings in the location's
// own timezone (Open-Meteo timezone=auto), without an offset suffix.
export type HourPoint = {
  time: string;
  temperature: number;
  code: number;
  precipProbability: number;
  isDay: boolean;
};
export type DayPoint = {
  date: string;
  code: number;
  max: number;
  min: number;
  // Null where the forecast has none, which isn't a dry day.
  precipProbabilityMax: number | null;
  uvIndexMax: number;
  windMax: number;
  sunrise: string;
  sunset: string;
};
export type Forecast = {
  current: CurrentDetail;
  hourly: HourPoint[];
  daily: DayPoint[];
  // The location's offset from UTC, in seconds, so "now" can be read in the
  // location's own time like the times above (#486). Null if not reported.
  utcOffsetSeconds: number | null;
  // The location's time zone by name ("America/Chicago"), where reported:
  // what a time there on another date is told in (#839), as its offset
  // moves with the seasons.
  timeZone?: string;
};

// What a weather card is sent of the forecast (#1226), and no more, since
// it's all in the page. The whole day of hours, not only the twelve a card
// can show: the first are past by the time an older reading is read.
export type CardDay = Pick<DayPoint, "date" | "code" | "max" | "min" | "precipProbabilityMax">;
export type CardForecast = Pick<Forecast, "hourly" | "utcOffsetSeconds"> & {
  // No humidity or feels-like once it's an hour's forecast (cardForecastAt).
  current: Omit<CurrentWeather, "humidity"> & Pick<CurrentDetail, "feelsLike" | "time"> & { humidity: number | null };
  daily: CardDay[];
};

export function cardForecast({ current, hourly, daily, utcOffsetSeconds }: Forecast): CardForecast {
  const { time, temperature, humidity, code, isDay, feelsLike } = current;
  return {
    current: { ...(time ? { time } : {}), temperature, humidity, code, isDay, feelsLike },
    hourly,
    daily: daily.map(({ date, code, max, min, precipProbabilityMax }) => ({ date, code, max, min, precipProbabilityMax })),
    utcOffsetSeconds,
  };
}

// A forecast as of `now`, by the place's own clock: its first hour this
// one, its first day today. A reading can be from before midnight, or hours
// old where a new one can't be had, and its first day isn't "Today" then.
// Null once it's a day old, with no hour left: its weather now isn't.
export function forecastAt<F extends { hourly: { time: string }[]; daily: { date: string }[]; utcOffsetSeconds: number | null }>(f: F, now: number): F | null {
  if (f.utcOffsetSeconds === null) return f;
  const there = new Date(now + f.utcOffsetSeconds * 1000).toISOString();
  const hourly = f.hourly.filter((h) => h.time.slice(0, 13) >= there.slice(0, 13));
  if (hourly.length === 0 && f.hourly.length > 0) return null;
  return { ...f, hourly, daily: f.daily.filter((d) => d.date >= there.slice(0, 10)) };
}

// A card's, whose weather now is this hour's forecast once the reading is
// over an hour old: nearer than what it was then, and there to show for as
// long as the hours last while no new reading can be had.
export function cardForecastAt(f: CardForecast, now: number): CardForecast | null {
  const at = forecastAt(f, now);
  const hour = at?.hourly[0];
  if (!at || !hour || hour.time <= (f.hourly[1] ?? hour).time) return at;
  const { temperature, code, isDay } = hour;
  return { ...at, current: { temperature, code, isDay, humidity: null, feelsLike: null } };
}

// When a reading was made, by the place's clock ("10:15 AM", "yesterday,
// 10:15 PM"), once it's over an hour old, as above: what to say where a newer
// one can't be had (#1476). Null before that, or where it isn't known.
export function readingFrom(f: Pick<CardForecast, "hourly" | "utcOffsetSeconds"> & { current: { time?: string } }, now: number, format: TimeFormat = "12h"): string | null {
  const { time } = f.current;
  if (!time || f.utcOffsetSeconds === null || f.hourly.length < 2) return null;
  const there = new Date(now + f.utcOffsetSeconds * 1000).toISOString();
  if (there.slice(0, 13) <= f.hourly[1].time.slice(0, 13)) return null;
  return `${time.slice(0, 10) === there.slice(0, 10) ? "" : "yesterday, "}${formatClock(time, format)}`;
}

// The location's minute of the day at `now`, given its UTC offset. Sunrise
// and sunset come in the location's own time, so the sun arc can't use the
// browser's clock when the two zones differ (#486). Without an offset it
// falls back to the browser's zone.
export function locationMinuteOfDay(now: number, utcOffsetSeconds: number | null): number {
  const offset = utcOffsetSeconds ?? -new Date(now).getTimezoneOffset() * 60;
  const local = new Date(now + offset * 1000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

// The time there at `now` ("4:12 AM"), where the place's clock isn't
// `timeZone`'s: the hours of its forecast are by it (#1252). Null where the
// two agree, or the place's isn't known.
export function clockThere(now: number, utcOffsetSeconds: number | null, timeZone: string, format: TimeFormat = "12h"): string | null {
  if (utcOffsetSeconds === null) return null;
  const minute = locationMinuteOfDay(now, utcOffsetSeconds);
  const there = timeOfDay(Math.floor(minute / 60), minute % 60, format);
  return there === timeString(new Date(now), timeZone, format, false) ? null : there;
}

// Fuller forecast for the /weather page: current conditions, the next 24 hours,
// and a 7-day outlook.
export async function fetchForecast(
  latitude: number,
  longitude: number,
  units: Units,
  // The client poll's signal (components/usePolling.ts): an aborted request
  // resolves to null without logging.
  signal?: AbortSignal
): Promise<Forecast | null> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current:
      "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,is_day,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation",
    hourly:
      "temperature_2m,weather_code,precipitation_probability,is_day,uv_index",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,uv_index_max,wind_speed_10m_max",
    temperature_unit: units === "metric" ? "celsius" : "fahrenheit",
    wind_speed_unit: units === "metric" ? "kmh" : "mph",
    precipitation_unit: units === "metric" ? "mm" : "inch",
    timezone: "auto",
    forecast_days: "7",
  });

  const url = `${WEATHER_API_BASE}/v1/forecast?${params}`;
  try {
    const res = await fetchWithTimeout(
      url,
      { next: { revalidate: 1800 }, signal },
      timeoutMs()
    );
    if (!res.ok) {
      log.warn("forecast fetch failed", { host: hostOf(url), status: res.status });
      return null;
    }
    const data = await res.json();
    const current = data.current;
    const h = data.hourly;
    const d = data.daily;
    if (!current || !h || !d) return null;

    // As fetchWeather does: no reading rather than one of NaN° or 0°.
    if (typeof current.temperature_2m !== "number" || typeof current.weather_code !== "number") return null;

    const num = (v: unknown): number => (typeof v === "number" ? v : 0);

    // Trim the hourly series to the next 24 hours from "now". Compared at the
    // hour: current.time is on a 15-minute grid ("…T10:15"), and the 10:00
    // slot is still this hour's (#466).
    const thisHour = String(current.time).slice(0, 13);
    const startRaw = h.time.findIndex((t: string) => t >= thisHour);
    const start = startRaw === -1 ? 0 : startRaw;
    const hourly: HourPoint[] = h.time
      .slice(start, start + 24)
      .map((time: string, i: number) => ({
        time,
        temperature: h.temperature_2m[start + i],
        code: h.weather_code[start + i],
        precipProbability: num(h.precipitation_probability?.[start + i]),
        isDay: num(h.is_day?.[start + i]) === 1,
      }))
      .filter((p: HourPoint) => typeof p.temperature === "number");

    const daily: DayPoint[] = d.time
      .map((date: string, i: number) => ({
        date,
        code: d.weather_code[i],
        max: d.temperature_2m_max[i],
        min: d.temperature_2m_min[i],
        precipProbabilityMax: d.precipitation_probability_max?.[i] ?? null,
        uvIndexMax: num(d.uv_index_max?.[i]),
        windMax: num(d.wind_speed_10m_max?.[i]),
        sunrise: d.sunrise?.[i] ?? "",
        sunset: d.sunset?.[i] ?? "",
      }))
      .filter((p: DayPoint) => typeof p.max === "number" && typeof p.min === "number");

    return {
      current: {
        ...(typeof current.time === "string" ? { time: current.time } : {}),
        temperature: current.temperature_2m,
        humidity: num(current.relative_humidity_2m),
        code: current.weather_code,
        feelsLike: typeof current.apparent_temperature === "number" ? current.apparent_temperature : null,
        isDay: num(current.is_day) === 1,
        cloudCover: num(current.cloud_cover),
        pressure: num(current.pressure_msl),
        windSpeed: num(current.wind_speed_10m),
        windDirection: num(current.wind_direction_10m),
        windGusts: num(current.wind_gusts_10m),
        precipitation: num(current.precipitation),
        precipProbability: num(h.precipitation_probability?.[start]),
        uvIndex: num(h.uv_index?.[start]),
      },
      hourly,
      daily,
      utcOffsetSeconds:
        typeof data.utc_offset_seconds === "number" ? data.utc_offset_seconds : null,
      ...(typeof data.timezone === "string" && data.timezone.length <= 64 ? { timeZone: data.timezone } : {}),
    };
  } catch (e) {
    if (signal?.aborted) return null;
    log.warn("forecast fetch error", { host: hostOf(url), reason: errorReason(e) });
    return null;
  }
}

// A temperature read in one system of units, in another (#1030): the
// server reads the weather in the site's units, and a viewer with their own
// sees it in theirs until a reading of their own comes.
export function temperatureIn(t: number, from: Units, to: Units): number {
  if (from === to) return t;
  return to === "metric" ? ((t - 32) * 5) / 9 : (t * 9) / 5 + 32;
}

// The same for a card's whole forecast.
export function cardForecastIn(f: CardForecast, from: Units, to: Units): CardForecast {
  if (from === to) return f;
  const t = (n: number) => temperatureIn(n, from, to);
  const { feelsLike } = f.current;
  return {
    ...f,
    current: { ...f.current, temperature: t(f.current.temperature), feelsLike: feelsLike === null ? null : t(feelsLike) },
    hourly: f.hourly.map((h) => ({ ...h, temperature: t(h.temperature) })),
    daily: f.daily.map((d) => ({ ...d, max: t(d.max), min: t(d.min) })),
  };
}

export function unitSymbol(units: Units): string {
  return units === "metric" ? "°C" : "°F";
}

export function windUnitLabel(units: Units): string {
  return units === "metric" ? "km/h" : "mph";
}

export function precipUnitLabel(units: Units): string {
  return units === "metric" ? "mm" : "in";
}

const COMPASS_16 = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

// Meteorological wind direction (degrees the wind blows *from*) → 16-point
// compass abbreviation.
export function windDirectionLabel(deg: number): string {
  const i = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return COMPASS_16[i];
}

// UV index severity band (WHO scale).
export function uvLabel(uv: number): string {
  if (uv < 3) return "Low";
  if (uv < 6) return "Moderate";
  if (uv < 8) return "High";
  if (uv < 11) return "Very high";
  return "Extreme";
}

// Format an Open-Meteo local time string ("YYYY-MM-DDTHH:MM") as a time of day
// ("6:42 AM", "06:42"), reading the digits directly so the location's own timezone is
// preserved rather than reinterpreted in the browser's zone.
export function formatClock(iso: string, format: TimeFormat = "12h"): string {
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return "—";
  return timeOfDay(Number(m[1]), Number(m[2]), format);
}

// An hour of the forecast as a short label ("6 AM", "06:00"), read from its string
// for the same reason.
export function hourLabel(iso: string, format: TimeFormat = "12h"): string {
  const hh = Number(iso.slice(11, 13));
  return format === "24h" ? timeOfDay(hh, 0, format) : `${hh % 12 || 12} ${hh < 12 ? "AM" : "PM"}`;
}

// Short text label for a weather code (for the forecast page and the card).
export function weatherCodeLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if ([51, 53, 55].includes(code)) return "Drizzle";
  if ([56, 57].includes(code)) return "Freezing drizzle";
  if ([61, 63, 65].includes(code)) return "Rain";
  if ([66, 67].includes(code)) return "Freezing rain";
  if ([80, 81, 82].includes(code)) return "Rain showers";
  if ([71, 73, 75, 77].includes(code)) return "Snow";
  if ([85, 86].includes(code)) return "Snow showers";
  if (code === 95) return "Thunderstorm";
  if ([96, 99].includes(code)) return "Thunderstorm with hail";
  return "—";
}

// `isDay` swaps the clear-sky sun for a moon at night, so the hero icon and
// the moonlight glowing behind it (#160) tell the same story. Callers without
// a day flag (the lean header widget) default to the day icon, as before.
export function weatherCodeToIcon(code: number, isDay = true): string {
  if (code === 0) return isDay ? "☀️" : "🌙";
  if (code === 1) return isDay ? "🌤️" : "🌙";
  // No icon has the moon with a cloud, and a bare moon is a clear night.
  if (code === 2) return isDay ? "🌤️" : "☁️";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if ([51, 53, 55, 56, 57].includes(code)) return isDay ? "🌦️" : "🌧️";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "🌧️";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "❄️";
  if ([95, 96, 99].includes(code)) return "⛈️";
  return "🌡️";
}

// A place's name is kept to so many characters, a longer one's cut shown
// (#1252: it stopped mid-word, where there was room to spare).
export const PLACE_MAX = 80;
export const keptPlace = (name: string): string => (name.length <= PLACE_MAX ? name : `${name.slice(0, PLACE_MAX - 1).trimEnd()}…`);

// Where the weather is for, in a few words (#741): the place's name, "Near
// Arlington, US" when it's a guess from the visitor's IP address, or ""
// for a place with no name (one set by coordinates).
export function placeName(location: { label?: string; guessed?: boolean }): string {
  const label = location.label?.trim() ?? "";
  return label && location.guessed ? `Near ${label}` : label;
}

// The same, said in full where there's room: a guess says where it came
// from, "Near Arlington, US, from your connection".
export function placeLine(location: { label?: string; guessed?: boolean }): string {
  const name = placeName(location);
  return name && location.guessed ? `${name}, from your connection` : name;
}
