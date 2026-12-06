import { wallFields, zonedToUtc } from "@/lib/calendar";
import { isValidTimeZone } from "@/lib/datetime";

// <input type="datetime-local"> shows and edits a wall-clock time with no
// zone, but a window is stored as a UTC instant. Both directions go through
// the zone the form's times are in (#747): the admin's own, from
// Preferences, which needn't be this browser's, so the conversion can't be
// left to the browser's Date. A value round-trips to the same wall-clock
// time; one in a spring-forward gap reads as the hour after, as a calendar's
// does.
const zoneOr = (tz: string) => (isValidTimeZone(tz) ? tz : "UTC");
const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export function isoToZoneInput(iso: string, timeZone: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const o = wallFields(ms, zoneOr(timeZone));
  // An engine that writes midnight as 24 means the start of that day.
  return `${pad(o.year, 4)}-${pad(o.month)}-${pad(o.day)}T${pad(o.hour % 24)}:${pad(o.minute)}`;
}

export function zoneInputToIso(value: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return "";
  const ms = zonedToUtc(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, zoneOr(timeZone));
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
}
