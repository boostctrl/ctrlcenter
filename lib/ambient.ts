// A kiosk's ambient view (#649): a board on a wall tablet, read from across
// a room. A fixed arrangement built from the board's own parts: a large clock
// and the weather, a status ring, this week and what's coming up, and its
// favorites, large. Pure, for the server loader, the client view and tests.

import { DAY_MS, dayKeyAt, eventDayKey, eventWhen, type CalendarEvent } from "./calendar";
import { isCalendarDate } from "./datetime";
import type { AppStatus } from "./status";
import type { CurrentWeather } from "./weather";
import type { WidgetType } from "./layout";

// How many days "this week" covers, today first; how many of its events are
// listed (a few a day, and at most as many as any screen holds: the view
// shows those that fit) before the rest are counted; and how many things
// are coming up.
export const AMBIENT_DAYS = 7;
export const AMBIENT_PER_DAY = 3;
export const AMBIENT_WEEK_ROWS = 12;
export const AMBIENT_COMING_UP = 5;
export const AMBIENT_FAVORITES = 10;

// The parts of the board the view is built from: the weather where it shows
// a weather card or the header card (which has the weather), the status ring
// where it shows a status card or the header card, this week from its
// calendars, what's coming up from its countdowns and its calendars past
// this week, and its favorites. The clock is always there.
export type AmbientParts = {
  weather: boolean;
  status: boolean;
  calendars: string[];
  countdowns: string[];
  favorites: boolean;
};

export function ambientParts(rows: readonly { id: string; type: WidgetType; hidden?: boolean }[]): AmbientParts {
  const shown = rows.filter((r) => !r.hidden);
  const has = (...types: WidgetType[]) => shown.some((r) => types.includes(r.type));
  const ids = (type: WidgetType) => shown.filter((r) => r.type === type).map((r) => r.id);
  return {
    weather: has("weather", "headerCard"),
    status: has("status", "headerCard"),
    calendars: ids("calendar"),
    countdowns: ids("countdown"),
    favorites: has("favorites"),
  };
}

// A countdown's date, as the view takes it.
export type AmbientCountdown = { label: string; date: string };

// The view's data, drawn by the server and read by components/Ambient.
export type AmbientData = {
  // The server's clock, for the first render; the view keeps its own after
  // that.
  now: number;
  // The weather, where the board shows it and it's on, with the server's
  // reading to start from.
  weather: boolean;
  initialWeather: CurrentWeather | null;
  // The status ring, where the board shows status and checks are on.
  status: boolean;
  // The board's calendars' events from today on, or null when it has none.
  events: CalendarEvent[] | null;
  countdowns: AmbientCountdown[];
  favorites: boolean;
};

// Days between two ISO dates, by the calendar (no zone, no daylight saving).
function daysBetween(from: string, to: string): number {
  const at = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(to) - at(from)) / DAY_MS);
}

// The ISO date `n` days after one.
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const dayFormat = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts });
const WEEKDAY = dayFormat({ weekday: "long" });
const MONTH_DAY = dayFormat({ month: "short", day: "numeric" });
const SHORT_DAY = dayFormat({ weekday: "short", month: "short", day: "numeric" });
const isoInstant = (iso: string) => new Date(`${iso}T00:00:00Z`);

// The day an event is listed on: the day it starts, or today for one that
// started earlier and is still on (a trip, a holiday).
function listedDay(event: CalendarEvent, tz: string, today: string): string {
  const day = eventDayKey(event, tz);
  return day < today ? today : day;
}

const ended = (e: CalendarEvent, now: number) => (e.end ?? (e.allDay ? e.start + DAY_MS : e.start)) <= now;

export type AmbientEvent = { summary: string; time: string };
export type AmbientDay = {
  iso: string;
  // "Today", "Tomorrow", else the weekday ("Wednesday"): within a week, the
  // weekday is enough; the date beside it says which.
  label: string;
  date: string;
  events: AmbientEvent[];
  // Its events past the ones listed.
  more: number;
};

// This week: the days from today with something on, each with its events
// in order, a few a day and a few in all; what isn't listed is counted. An
// event already over is gone.
export function ambientWeek(
  events: readonly CalendarEvent[],
  now: number,
  tz: string
): { days: AmbientDay[]; later: number } {
  const today = dayKeyAt(now, tz);
  const last = addDays(today, AMBIENT_DAYS - 1);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    if (ended(e, now)) continue;
    const day = listedDay(e, tz, today);
    if (day > last) continue;
    const list = byDay.get(day);
    if (list) list.push(e);
    else byDay.set(day, [e]);
  }
  const days: AmbientDay[] = [];
  let rows = 0;
  let later = 0;
  for (let i = 0; i < AMBIENT_DAYS; i++) {
    const iso = addDays(today, i);
    const list = (byDay.get(iso) ?? []).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
    if (list.length === 0) continue;
    const room = Math.min(AMBIENT_PER_DAY, AMBIENT_WEEK_ROWS - rows);
    if (room <= 0) {
      later += list.length;
      continue;
    }
    const shown = list.slice(0, room);
    rows += shown.length;
    days.push({
      iso,
      label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : WEEKDAY.format(isoInstant(iso)),
      date: MONTH_DAY.format(isoInstant(iso)),
      events: shown.map((e) => ({ summary: e.summary.trim() || "(untitled)", time: eventWhen(e, tz, now).time })),
      more: list.length - shown.length,
    });
  }
  return { days, later };
}

export type ComingUp = {
  label: string;
  // Whole days from today: 0 today.
  days: number;
  // "Thu, Dec 17".
  date: string;
};

// "Today", "Tomorrow", "In 12 days".
export const inDays = (days: number): string => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`);

// What's coming up: the board's countdowns still ahead, and its calendars'
// events past this week, soonest first. A countdown is a date to count down
// to, so it's here even inside the week.
export function ambientComingUp(
  events: readonly CalendarEvent[] | null,
  countdowns: readonly AmbientCountdown[],
  now: number,
  tz: string
): ComingUp[] {
  const today = dayKeyAt(now, tz);
  const items: ComingUp[] = [];
  for (const c of countdowns) {
    if (!isCalendarDate(c.date) || !c.label.trim()) continue;
    const days = daysBetween(today, c.date);
    if (days >= 0) items.push({ label: c.label.trim(), days, date: SHORT_DAY.format(isoInstant(c.date)) });
  }
  for (const e of events ?? []) {
    if (ended(e, now)) continue;
    const day = listedDay(e, tz, today);
    const days = daysBetween(today, day);
    if (days >= AMBIENT_DAYS) items.push({ label: e.summary.trim() || "(untitled)", days, date: SHORT_DAY.format(isoInstant(day)) });
  }
  return items.sort((a, b) => a.days - b.days || a.label.localeCompare(b.label)).slice(0, AMBIENT_COMING_UP);
}

// The status ring's counts, over the apps with a status: up, up with a
// warning (a certificate near expiry), under maintenance, and down.
export type RingCounts = { up: number; warning: number; maintenance: number; down: number; total: number };

export function ringCounts(statuses: readonly AppStatus[]): RingCounts {
  const c = { up: 0, warning: 0, maintenance: 0, down: 0, total: statuses.length };
  for (const s of statuses) {
    if (s.up) c[s.warning ? "warning" : "up"]++;
    else c[s.maintenance ? "maintenance" : "down"]++;
  }
  return c;
}

// The ring's arcs, in order round from the top: down first, so an outage
// is where the eye starts, then maintenance, warnings and up. Each is its
// share of the circumference, less a small gap between arcs.
export type RingArc = { tone: "down" | "maintenance" | "warning" | "up"; length: number; offset: number };

export function ringArcs(c: RingCounts, circumference: number, gap = 0): RingArc[] {
  if (c.total === 0) return [];
  const tones = (["down", "maintenance", "warning", "up"] as const).filter((t) => c[t] > 0);
  const space = tones.length > 1 ? gap : 0;
  let offset = 0;
  return tones.map((tone) => {
    const share = (c[tone] / c.total) * circumference;
    const arc = { tone, length: Math.max(0, share - space), offset };
    offset += share;
    return arc;
  });
}
