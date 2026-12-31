// A channel's quiet hours (#541): whether an event of a kind has to wait
// right now, and until when. The window is daily and told by the site's
// wall clock, so "23:00 to 07:00" means that every night whatever the
// server's own zone, and through a clock change. Pure and client-safe: the
// delivery (lib/alerts.ts) asks it per channel and event, and the admin's
// editor words the window with it.

import { formatInZone, timeOfDay, type TimeFormat } from "./datetime";
import type { AlertChannel, QuietHours, QuietKind } from "./schema";

const DAY = 24 * 60;
const MINUTE_MS = 60_000;

// "HH:MM" as minutes past midnight; null for anything else.
function minutes(clock: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!m) return null;
  const at = Number(m[1]) * 60 + Number(m[2]);
  return at < DAY && Number(m[2]) < 60 ? at : null;
}

// The site's wall clock at an instant, as minutes past midnight. An unknown
// zone reads as UTC (lib/datetime.ts).
function wallClock(at: number, timeZone: string): number {
  const [h, m] = formatInZone(new Date(at), timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .split(":")
    .map(Number);
  return h * 60 + m;
}

// When the window `at` falls inside ends, or null outside it — and for a
// window switched off, malformed, or with no length. The start is inside and
// the end is not, and a window that ends before it starts runs past midnight.
export function quietEnd(q: QuietHours, at: number, timeZone: string): number | null {
  if (!q.enabled) return null;
  const start = minutes(q.start);
  const end = minutes(q.end);
  if (start === null || end === null || start === end) return null;
  const now = wallClock(at, timeZone);
  const inside = start < end ? now >= start && now < end : now >= start || now < end;
  if (!inside) return null;
  // The minutes left by the wall clock, from the top of this minute...
  const due = Math.floor(at / MINUTE_MS) * MINUTE_MS + ((end - now + DAY) % DAY) * MINUTE_MS;
  // ...which is off by the hour a clock change inside the window moves it:
  // step to where the wall clock reads the end.
  const drift = ((wallClock(due, timeZone) - end + DAY + DAY / 2) % DAY) - DAY / 2;
  return due - drift * MINUTE_MS;
}

// Until when a channel holds an event of this kind arriving at `at`, or null
// when it goes out now: outside the window, or a kind the window lets by.
export function quietUntil(ch: Pick<AlertChannel, "quiet">, kind: QuietKind, at: number, timeZone: string): number | null {
  return ch.quiet.hold.includes(kind) ? quietEnd(ch.quiet, at, timeZone) : null;
}

// The kind an alert's event is, for the window: an outage with its recovery,
// a warning with its clearing — a pair is held or let by together. One that
// says what it is (`quiet`, a power cut's) is that.
export function quietKindOf({ type, quiet }: { type: "down" | "up" | "warning" | "cleared"; quiet?: QuietKind }): QuietKind {
  if (quiet) return quiet;
  return type === "down" || type === "up" ? "outages" : "warnings";
}

// "HH:MM" as the app tells a time of day elsewhere: "11:00 PM".
export function clockLabel(clock: string, format: TimeFormat = "12h"): string {
  const at = minutes(clock);
  if (at === null) return clock;
  return timeOfDay(Math.floor(at / 60), at % 60, format);
}

// "11:00 PM–7:00 AM", for a row and a summary.
export function quietWindowLabel(q: Pick<QuietHours, "start" | "end">, format: TimeFormat = "12h"): string {
  return `${clockLabel(q.start, format)}–${clockLabel(q.end, format)}`;
}
