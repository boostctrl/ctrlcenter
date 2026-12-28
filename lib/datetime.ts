// Date/time helpers shared by server (initial seed strings) and client
// components. Kept free of "use client" so both can import them.

export function greetingFor(hour: number): string {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

// `Intl.DateTimeFormat` throws `RangeError` on an unknown time zone, and the zone
// reaches us from config (admin can hand-edit / type a free-text value) and from
// per-visitor localStorage — neither is guaranteed valid. Validate once and fall
// back to UTC so a bad value degrades to UTC time instead of crashing SSR (the
// Header is a server component) or the client clock.
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

// A plain calendar date, "YYYY-MM-DD", that exists: the pattern alone lets
// 2026-13-01 or 2026-02-30 through, and formatting one throws RangeError
// (#390). Surrounding spaces are allowed, as a hand-edited config may have them.
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isCalendarDate(date: string): boolean {
  const m = CALENDAR_DATE.exec(date.trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === mo - 1 && at.getUTCDate() === d;
}

function safeZone(timeZone: string): string {
  return isValidTimeZone(timeZone) ? timeZone : "UTC";
}

export function hourIn(date: Date, timeZone: string): number {
  return parseInt(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: safeZone(timeZone),
    }).format(date),
    10
  );
}

export function shortDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: safeZone(timeZone),
  })
    .format(date)
    .toUpperCase();
}

// How a time of day is written (#1225): "9:00 PM" or "21:00". The site's
// (settings.timeFormat), or the one a visitor chose in Preferences.
export const TIME_FORMATS = ["12h", "24h"] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

// What each is called where one is chosen.
export const TIME_FORMAT_NAMES: Record<TimeFormat, string> = { "12h": "12-hour", "24h": "24-hour" };

// The day a week starts on where one is drawn (#1408): the site's
// (settings.weekStart), or the one a visitor chose in Preferences.
export const WEEK_STARTS = ["sunday", "monday"] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];
export const WEEK_START_NAMES: Record<WeekStart, string> = { sunday: "Sunday", monday: "Monday" };

// Intl's options for a time of day, alone or beside a date's.
export function timeOpts(format: TimeFormat = "12h"): Intl.DateTimeFormatOptions {
  return format === "24h" ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { hour: "numeric", minute: "2-digit", hourCycle: "h12" };
}

// A time of day from its hour and minute: "9:05 PM", "21:05".
export function timeOfDay(hour: number, minute: number, format: TimeFormat = "12h"): string {
  const mm = String(minute).padStart(2, "0");
  return format === "24h" ? `${String(hour).padStart(2, "0")}:${mm}` : `${hour % 12 || 12}:${mm} ${hour < 12 ? "AM" : "PM"}`;
}

// A clock's time, with its seconds unless they're left out.
export function timeString(date: Date, timeZone: string, format: TimeFormat = "12h", seconds = true): string {
  return new Intl.DateTimeFormat("en-US", {
    ...timeOpts(format),
    ...(seconds ? { second: "2-digit" } : {}),
    timeZone: safeZone(timeZone),
  }).format(date);
}

// formatRange separates its parts with special spaces — a thin space around
// the en dash, a narrow no-break space before AM/PM — while the app's plain
// .format() labels use ordinary spaces. Normalize so ranges read like every
// other label. Shared by the status timeline tooltips and the announcement
// window labels.
export function normalizeIntlSpaces(s: string): string {
  return s.replace(/[\u2009\u202f\u00a0]/g, " ");
}

// Format one instant with arbitrary options, degrading an invalid zone to UTC
// like the fixed-shape formatters above.
export function formatInZone(
  instant: Date,
  timeZone: string,
  opts: Intl.DateTimeFormatOptions
): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone(timeZone),
    ...opts,
  }).format(instant);
}

// Format a start–end range (spaces normalized), same invalid-zone degrade.
// formatRange collapses the shared parts ("Jul 7, 5:54 – 6:42 PM") and expands
// across a day boundary ("Jul 7, 11:50 PM – Jul 8, 12:20 AM").
export function formatRangeInZone(
  start: Date,
  end: Date,
  timeZone: string,
  opts: Intl.DateTimeFormatOptions
): string {
  return normalizeIntlSpaces(
    new Intl.DateTimeFormat("en-US", {
      timeZone: safeZone(timeZone),
      ...opts,
    }).formatRange(start, end)
  );
}

// Times on an admin's or a visitor's screens are in their own zone: the one
// chosen in Preferences, else the browser's (#747). Where that isn't the
// site's, a short name goes beside each time ("9:00 PM Berlin"), so a time
// read on one page and in an alert or on another account's screen can be
// told apart. Most people, in the site's own zone, never see one.

// Intl's id for a zone, so two spellings of one compare equal ("US/Central"
// is "America/Chicago").
function canonicalZone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return timeZone;
  }
}

// The city in a zone's id ("Europe/Berlin" → "Berlin",
// "America/Argentina/Buenos_Aires" → "Buenos Aires"), or "" for one with
// none ("UTC", "Etc/GMT+5").
function zoneCity(id: string): string {
  const slash = id.lastIndexOf("/");
  return slash < 0 || id.startsWith("Etc/") ? "" : id.slice(slash + 1).replace(/_/g, " ");
}

// A zone's short name: its city, as given or as Intl spells it (some ICU
// versions read "EST5EDT" as New York), else "UTC" or its offset ("GMT-5";
// Etc/GMT+5's sign runs the other way, which the offset reads right).
export function zoneName(timeZone: string): string {
  if (!isValidTimeZone(timeZone)) return "UTC";
  const canonical = canonicalZone(timeZone);
  const city = zoneCity(timeZone) || zoneCity(canonical);
  if (city) return city;
  if (canonical === "UTC") return "UTC";
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;
  return offset ?? canonical;
}

// The name to put beside a time shown in `viewer`'s zone: "" where that's
// the site's own, or can't be read.
export function zoneTag(viewer: string, site: string): string {
  if (!viewer || !isValidTimeZone(viewer)) return "";
  if (!site || !isValidTimeZone(site) || canonicalZone(viewer) === canonicalZone(site)) return "";
  return zoneName(viewer);
}

// A time with its zone's name after it, when it has one.
export function withZone(time: string, tag: string | undefined): string {
  return time && tag ? `${time} ${tag}` : time;
}

// The calendar day an instant falls on in a zone, as that day's UTC
// midnight: two differ by whole days, whatever the zone's daylight saving
// does between them (#752). One formatter per zone, as a week of rows reads
// it dozens of times.
const DAY_MS = 86_400_000;
const dayFormats = new Map<string, Intl.DateTimeFormat>();
function dayIn(ms: number, timeZone: string): number {
  const zone = safeZone(timeZone);
  let f = dayFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" });
    dayFormats.set(zone, f);
  }
  const parts = f.formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

// This runtime's own zone: the browser's, or the server's.
export function localZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

// Whole calendar days from `now` to `at` in a zone: 0 the same day, 1 the
// next, -1 the one before.
export function daysBetween(now: number, at: number, timeZone: string): number {
  return Math.round((dayIn(at, timeZone) - dayIn(now, timeZone)) / DAY_MS);
}

// Whole days from `now`'s day in a zone to a calendar date kept as that
// day's UTC midnight (a film's release, #840): 0 today, 1 tomorrow. The
// date is the same day in every zone, where an instant's isn't.
export function daysToDate(now: number, date: number, timeZone: string): number {
  return Math.round((date - dayIn(now, timeZone)) / DAY_MS);
}

// The weekday `back` days before `now`'s day in a zone: "Mon".
export function weekdayBefore(now: number, back: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(new Date(dayIn(now, timeZone) - back * DAY_MS));
}
