// How an API card's values read (#302, #1416): as they come, or in the format
// a field names. Apart from what fetches them (./api-widget.ts, the server's),
// as the card's editor says its thresholds the same way in the browser.
import { formatInZone, timeOpts, type TimeFormat } from "./datetime";
import { formatBytes, formatDuration, formatSince, formatSpeed, momentOf } from "./format";
import type { ApiFormat, InstanceOf } from "./schema";

// The board's clock, for a date and for how long ago it was.
export type ApiClock = { now: number; timeZone: string; timeFormat?: TimeFormat };

export const asNumber = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

// A text is whole on its card up to this many letters: a job's last message, a
// path. What isn't a text to read, a whole object as compact JSON, stays
// short, and so does everything on a wall screen (./ambient.ts), which nobody
// can scroll.
const TEXT_LETTERS = 300;
export const SHORT_LETTERS = 80;

export const clipText = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

// A value as it comes: numbers trimmed to two decimals, text clipped, anything
// structured as compact JSON, missing as an em dash.
export function formatApiValue(v: unknown): string {
  if (v === undefined || v === null) return "—";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (typeof v === "boolean") return v ? "yes" : "no";
  return typeof v === "string" ? clipText(v, TEXT_LETTERS) : clipText(JSON.stringify(v), SHORT_LETTERS);
}

// A few seconds to the tenth, and less than one to the hundredth: an answer
// that took half a second read as 0s.
function sayDuration(seconds: number): string {
  if (seconds >= 10) return formatDuration(seconds);
  const step = seconds < 1 ? 100 : 10;
  return `${Math.round(seconds * step) / step}s`;
}

// A number in a field's format, a threshold's too.
export function formatApiNumber(n: number, format?: ApiFormat): string {
  const signed = (say: (n: number) => string) => (n < 0 ? `-${say(-n)}` : say(n));
  switch (format) {
    case "bytes":
      return signed(formatBytes);
    case "rate":
      return signed(formatSpeed);
    case "duration":
      return signed(sayDuration);
    case "percent":
      return `${Math.round(n * 10) / 10}%`;
    default:
      return formatApiValue(n);
  }
}

// "Dec 30, 8:00 AM", with the year when it isn't this one. A day with no time
// is the same day in every zone.
function dateOf(v: unknown, at: number, { now, timeZone, timeFormat }: ApiClock): string {
  const dayOnly = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
  const zone = dayOnly ? "UTC" : timeZone;
  const year = (t: number, z: string) => formatInZone(new Date(t), z, { year: "numeric" });
  return formatInZone(new Date(at), zone, {
    month: "short",
    day: "numeric",
    ...(year(at, zone) === year(now, timeZone) ? {} : { year: "numeric" }),
    ...(dayOnly ? {} : timeOpts(timeFormat)),
  });
}

// What services write for a moment that never came.
const never = (v: unknown): boolean => v === 0 || v === "0" || (typeof v === "string" && /^0001-01-01/.test(v.trim()));

// A value in its field's format. One that isn't of that kind (a size that says
// "unknown") reads as it comes.
export function sayApiValue(v: unknown, format: ApiFormat | undefined, clock: ApiClock): string {
  if (format === "date" || format === "since") {
    const at = momentOf(v);
    if (at === null) return never(v) ? "Never" : formatApiValue(v);
    return format === "since" ? formatSince(at, clock.now) : dateOf(v, at, clock);
  }
  const n = format === undefined ? null : asNumber(v);
  return n === null ? formatApiValue(v) : formatApiNumber(n, format);
}

// Whether a card's number is held against its thresholds: a moment isn't.
export function apiIsMeasured(w: Pick<InstanceOf<"api">, "fields">): boolean {
  const format = w.fields[0]?.format;
  return format !== "date" && format !== "since";
}
