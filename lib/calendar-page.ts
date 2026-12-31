// The calendar page (#839): what it's sent, and how its views read it. The
// page is worth opening with no feed at all, so beside the boards' calendars
// it carries what CtrlCenter already knows on its dates: announcements and
// maintenance, countdowns, public holidays, what Sonarr and Radarr have
// coming, and each day's sun, moon and weather.
//
// Pure, for the server loader (lib/calendar-page-load.ts), the client views
// and the tests. Nothing here fetches.
import { DAY_MS, dayKeyAt, zonedToUtc, type CalendarEvent } from "./calendar";
import { formatInZone, formatRangeInZone, isValidTimeZone, normalizeIntlSpaces, timeOpts, zoneName, zoneTag, type TimeFormat, type WeekStart } from "./datetime";
import { episodeGroupDetail } from "./episode-group";
import type { Units } from "./weather";
import type { Openers } from "./visibility";

// Where an entry comes from. Each source has a colour, and a chip to show or
// hide it.
// What the page can't show just now, in words: the calendars, and Sonarr's
// or Radarr's, that couldn't be read or hadn't answered when it was drawn.
// Null when every one answered. Said in "On today", not only on a chip, so an empty day isn't taken at its word (#839's try-out).
export function missingWords(sources: readonly Pick<CalendarSource, "label" | "unread" | "late">[]): string | null {
  const names = (list: string[]) => (list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
  const unread = sources.filter((s) => s.unread).map((s) => s.label);
  const late = sources.filter((s) => s.late && !s.unread).map((s) => s.label);
  const said = [
    unread.length > 0 && `Couldn't read ${names(unread)} just now, so what's on ${unread.length === 1 ? "it" : "them"} isn't here.`,
    late.length > 0 && `Still waiting for ${names(late)}.`,
  ].filter((w): w is string => Boolean(w));
  return said.length > 0 ? said.join(" ") : null;
}

export type CalendarSourceKind = "feed" | "holidays" | "notices" | "countdowns" | "episodes" | "movies";

export type CalendarSource = {
  // "feed:<widget id>" for a calendar, else the kind.
  id: string;
  kind: CalendarSourceKind;
  // What its chip and an event's details call it: "Family", "Holidays".
  label: string;
  // Which of the page's colours it wears, 1 to CALENDAR_COLORS
  // (--cal-1 … in app/globals.css).
  color: number;
  // A calendar, or a Sonarr or Radarr, that couldn't be read just now: its
  // chip says so.
  unread?: boolean;
  // One that hadn't answered when the page was drawn: its chip says it's
  // still loading, and the page is drawn again once it has.
  late?: boolean;
};

export const CALENDAR_COLORS = 13;

// The colour each built-in source keeps on every install, and the ones the
// calendars have between them (lib/calendar-page-load.ts), none of them a
// built-in kind's: no calendar looks like the holidays or the episodes. Past
// eight calendars they repeat, among the calendars only.
export const SOURCE_COLORS: Record<Exclude<CalendarSourceKind, "feed">, number> = {
  holidays: 4,
  notices: 3,
  countdowns: 5,
  episodes: 7,
  movies: 8,
};
export const FEED_COLORS = [1, 2, 6, 9, 10, 11, 12, 13];

export type CalendarEntry = {
  id: string;
  source: string;
  title: string;
  // Epoch ms. An all-day entry is kept as its date's UTC midnight, as a
  // feed's all-day events are (lib/calendar.ts), so its day never slips in a
  // zone behind UTC; its `end`, when it has one, is the midnight after its
  // last day.
  start: number;
  end?: number;
  allDay: boolean;
  // A few words after the title: an episode's number, "Maintenance".
  detail?: string;
  // Episodes carry a page-local show number and the numbers in their label.
  show?: number;
  season?: number;
  episode?: number;
  // A day's episodes as one: when the last of them airs.
  lastStart?: number;
  where?: string;
  notes?: string;
  // The notes are an announcement's, in its inline markdown.
  markdown?: boolean;
  // An announcement with a start and no end: on until it's taken down, as
  // the status page has it, so never over.
  untilRemoved?: boolean;
};

// A calendar's own events as entries of its source.
export function eventEntries(events: readonly CalendarEvent[], source: string): CalendarEntry[] {
  return events.map((e, i) => ({
    id: `${source}-${i}`,
    source,
    title: e.summary,
    start: e.start,
    ...(e.end === undefined ? {} : { end: e.end }),
    allDay: e.allDay,
    ...(e.location ? { where: e.location } : {}),
  }));
}

// A day of the forecast, on its date at the site's place.
export type DayWeather = { code: number; max: number; min: number; precip: number | null };

// The sun on a date at the site's place: when it rises and sets (epoch ms),
// or that it doesn't that day.
export type DaySun = [rise: number, set: number] | "up" | "down";

// The moon on a date: an index into MOON_PHASES, and its lit share, 0–100.
export type DayMoon = [phase: number, lit: number];

export type CalendarPageData = {
  // When the page was made.
  now: number;
  // The dates it covers, both included: what the views can page through.
  from: string;
  to: string;
  // The zone the sun's times are told in, and the moon's quarters fall on
  // their dates in: the place's own, as the forecast names it, else the
  // site's. And the place's name ("" when it has none).
  placeZone: string;
  // That it's the site's zone, which can't be the place's own (#1261).
  otherClock?: boolean;
  place: string;
  // South of the equator the moon is lit from the other side.
  southern: boolean;
  sources: CalendarSource[];
  entries: CalendarEntry[];
  // By date, `YYYY-MM-DD`. The sun and the moon for every date covered;
  // the weather for the days the forecast reaches.
  sun: Record<string, DaySun>;
  moon: Record<string, DayMoon>;
  // When the next full and new moons come (epoch ms).
  nextMoons: { full: number; new: number };
  weather: null | {
    units: Units;
    now: { temperature: number; code: number; isDay: boolean } | null;
    days: Record<string, DayWeather>;
  };
  // The country the holidays are for, by name; "" when none is set.
  holidaysFor: string;
  // Whether any calendar feeds the page: without one an admin is offered to
  // add one there.
  hasFeed: boolean;
  // For that admin alone: the boards a calendar can go on, with who can
  // open each, and the one offered first (lib/config/widgets.ts,
  // calendarSpot).
  addTo?: { boards: CalendarBoard[]; chosen: string };
};

export type CalendarBoard = { id: string; name: string; who: Openers };

// ---- Dates, as `YYYY-MM-DD` -------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");
export const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utcOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

// A date some days on, or back.
export function addDays(iso: string, days: number): string {
  return isoOf(utcOf(iso) + days * DAY_MS);
}

// Whole days from one date to another.
export function daysApart(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / DAY_MS);
}

// The weekday of a date, 0 for Sunday.
export const weekdayOf = (iso: string) => new Date(utcOf(iso)).getUTCDay();

// How far into its week a weekday is (#1408).
export const daysIn = (weekday: number, starts: WeekStart = "sunday") => (starts === "monday" ? (weekday + 6) % 7 : weekday);

// The seven weekdays in the order a week has them, "Sunday" first or last.
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayNames = (starts: WeekStart = "sunday") => (starts === "monday" ? [...WEEKDAYS.slice(1), WEEKDAYS[0]] : WEEKDAYS);

// The week a date is in, as its seven dates.
export function weekOf(iso: string, starts: WeekStart = "sunday"): string[] {
  const start = addDays(iso, -daysIn(weekdayOf(iso), starts));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

// The first day of a date's month, moved by whole months.
export function monthStart(iso: string, months = 0): string {
  const [y, m] = iso.split("-").map(Number);
  const at = y * 12 + (m - 1) + months;
  return `${Math.floor(at / 12)}-${pad((((at % 12) + 12) % 12) + 1)}-01`;
}

// The weeks a month's grid shows: the month `day` is in, with the days of
// the months either side that fill its first and last weeks.
export function monthWeeks(day: string, starts: WeekStart = "sunday"): string[][] {
  const first = monthStart(day);
  const last = addDays(monthStart(day, 1), -1);
  const weeks: string[][] = [];
  for (let start = weekOf(first, starts)[0]; start <= last; start = addDays(start, 7)) weeks.push(weekOf(start, starts));
  return weeks;
}

// Whether text from outside (the page's address) is a real date.
export function isDay(text: string): boolean {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === text;
}

// A day on the calendar page, which opens on it.
export const dayHref = (iso: string): string => `/calendar?day=${iso}`;

// A date held inside a range.
export function clampDay(iso: string, from: string, to: string): string {
  return iso < from ? from : iso > to ? to : iso;
}

// A date written out: "Thursday, December 17", or with what's asked for.
// The date is the calendar's own, so it's formatted as UTC, never shifted.
export function formatDay(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(new Date(utcOf(iso)));
}

// When a day begins and ends in a zone (epoch ms): 23 to 25 hours apart.
export function dayBounds(iso: string, timeZone: string): [number, number] {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const [y, m, d] = iso.split("-").map(Number);
  const next = addDays(iso, 1).split("-").map(Number);
  return [zonedToUtc(y, m - 1, d, 0, 0, 0, zone), zonedToUtc(next[0], next[1] - 1, next[2], 0, 0, 0, zone)];
}

// ---- Entries on their days --------------------------------------------------

// An entry's first and last dates, for a reader in `timeZone`, however far
// apart. An all-day entry keeps its own dates wherever it's read; a timed
// one is on each day it touches there, so one that runs past midnight is on
// both. An announcement on until it's taken down lasts, as far as anyone
// knows, to the reader's today at `now`, when that's given; one with no
// start either (all day) is on that day alone, whatever the site's was.
export function entrySpan(
  e: Pick<CalendarEntry, "start" | "end" | "allDay" | "untilRemoved">,
  timeZone: string,
  now?: number
): [first: string, last: string] {
  if (e.allDay && e.untilRemoved && now !== undefined) {
    const today = dayKeyAt(now, timeZone);
    return [today, today];
  }
  const first = e.allDay ? isoOf(e.start) : dayKeyAt(e.start, timeZone);
  let last = first;
  if (e.end !== undefined && e.end > e.start) {
    // An all-day entry's end is the midnight after its last day; a timed one
    // that ends on the stroke of midnight doesn't reach the day it ends on.
    last = e.allDay ? isoOf(e.end - DAY_MS) : dayKeyAt(e.end - 1, timeZone);
    if (last < first) last = first;
  } else if (e.untilRemoved && now !== undefined) {
    const today = dayKeyAt(now, timeZone);
    if (today > last) last = today;
  }
  return [first, last];
}

// The dates an entry is on that the page covers, `from` to `to`: a term
// that began before them, or runs on past them, is on each of their days.
export function entryDays(
  e: Pick<CalendarEntry, "start" | "end" | "allDay" | "untilRemoved">,
  timeZone: string,
  from: string,
  to: string,
  now?: number
): string[] {
  const [first, last] = entrySpan(e, timeZone, now);
  const a = first < from ? from : first;
  const b = last > to ? to : last;
  if (a > b) return [];
  return Array.from({ length: daysApart(a, b) + 1 }, (_, i) => addDays(a, i));
}

// Every entry by the dates it's on, of those the page covers. A day's
// entries are in the order they're read in, whatever their source: what
// lasts all day first, then by the reader's clock, and among equals by
// their source's place in `sources` (holidays before a feed's, say).
export function entriesByDay(
  entries: readonly CalendarEntry[],
  sources: readonly CalendarSource[],
  timeZone: string,
  from: string,
  to: string,
  now?: number
): Map<string, CalendarEntry[]> {
  const rank = new Map(sources.map((s, i) => [s.id, i]));
  const days = new Map<string, CalendarEntry[]>();
  for (const e of entries) {
    for (const day of entryDays(e, timeZone, from, to, now)) {
      const list = days.get(day);
      if (list) list.push(e);
      else days.set(day, [e]);
    }
  }
  for (const [day, list] of days) {
    const [start] = dayBounds(day, timeZone);
    // One that began on an earlier day reads as lasting all of this one.
    const whole = (e: CalendarEntry) => e.allDay || e.start < start;
    list.sort(
      (a, b) =>
        Number(whole(b)) - Number(whole(a)) ||
        (whole(a) ? 0 : a.start - b.start) ||
        (rank.get(a.source) ?? 99) - (rank.get(b.source) ?? 99) ||
        a.title.localeCompare(b.title)
    );

    // Group after sorting in the reader's zone.
    days.set(day, joinEpisodes(list));
  }
  return days;
}

// A day's entries with each show's episodes as one, in the first's place. A
// single episode keeps its own title and time. Never mutates entries shared
// with another view.
function joinEpisodes(list: CalendarEntry[]): CalendarEntry[] {
  const shows = new Map<number, CalendarEntry[]>();
  for (const e of list) {
    if (e.show === undefined) continue;
    const group = shows.get(e.show);
    if (group) group.push(e);
    else shows.set(e.show, [e]);
  }
  if (shows.size === 0) return list;
  return list.flatMap((e) => {
    const group = e.show === undefined ? undefined : shows.get(e.show);
    if (!group || group.length === 1) return [e];
    return e === group[0] ? [{ ...e, detail: episodeGroupDetail(group), lastStart: group[group.length - 1].start }] : [];
  });
}

// Whether an entry is over at `now`, for a reader in `timeZone`: a timed one
// at its end (or its start), an all-day one when its last day ends there,
// and an announcement that's on until it's taken down never.
export function entryOver(e: Pick<CalendarEntry, "start" | "end" | "lastStart" | "allDay" | "untilRemoved">, now: number, timeZone: string): boolean {
  if (e.untilRemoved) return false;
  if (!e.allDay) return (e.lastStart ?? e.end ?? e.start) <= now;
  return dayBounds(entrySpan(e, timeZone)[1], timeZone)[1] <= now;
}

// The entries not over yet, soonest first, each with the day it's next on:
// one under way since an earlier day is on today's, what lasts all day
// leading. Without their words (rowWords), which a card needs for only the
// few it lists.
export type AheadRow = { entry: CalendarEntry; iso: string };
export function aheadRows(entries: readonly CalendarEntry[], now: number, timeZone: string): AheadRow[] {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const today = dayKeyAt(now, zone);
  const rows = entries
    .filter((e) => !entryOver(e, now, zone))
    .map((entry) => {
      const [first] = entrySpan(entry, zone, now);
      const iso = first < today ? today : first;
      return { entry, iso, whole: entry.allDay || first < iso };
    })
    .sort((a, b) => a.iso.localeCompare(b.iso) || Number(b.whole) - Number(a.whole) || (a.whole ? 0 : a.entry.start - b.entry.start));
  // A season out in a day is one of the few a card lists, not all of them.
  const days = new Map<string, CalendarEntry[]>();
  for (const { entry, iso } of rows) days.set(iso, [...(days.get(iso) ?? []), entry]);
  return [...days].flatMap(([iso, list]) => joinEpisodes(list).map((entry) => ({ entry, iso })));
}

// A row's day as a list says it ("Today", "Tomorrow", "Wed, Jul 1"), and its
// time there.
export function rowWords({ entry, iso }: AheadRow, now: number, timeZone: string, format: TimeFormat = "12h"): { day: string; time: string } {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const apart = daysApart(dayKeyAt(now, zone), iso);
  const day = apart === 0 ? "Today" : apart === 1 ? "Tomorrow" : formatDay(iso, { weekday: "short", month: "short", day: "numeric" });
  return { day, time: cardTime(entry, iso, zone, now, format) };
}

// ---- A calendar's card on a board (#1224) -----------------------------------

// The calendar's own source on its card, beside the page's kinds.
export const CARD_CALENDAR = "calendar";

// What it calls Sonarr's and Radarr's when it can't read them.
export const RELEASE_WORDS: Record<string, string> = { episodes: "the episodes coming", movies: "the films coming" };

// How many things past its week a wide card lists.
export const LATER_LISTED = 3;

// Sonarr's and Radarr's: any number of them, so they give way to the
// calendar's own events, and to holidays and announcements.
export const isRelease = (e: Pick<CalendarEntry, "source">): boolean => e.source === "episodes" || e.source === "movies";

// An entry's time on a card: "Now" for an announcement that's on until it's
// taken down, and nothing for a film's date or a countdown's, which aren't
// something that's on all day.
export function cardTime(e: CalendarEntry, day: string, timeZone: string, now: number, format: TimeFormat = "12h"): string {
  if (e.untilRemoved && (e.allDay || e.start <= now)) return "Now";
  if (e.allDay && (e.source === "movies" || e.source === "countdowns")) return "";
  return entryTimeOn(e, day, timeZone, format);
}

// What it is, in a few words: "S02E03" for an episode, whose name is the
// calendar page's to say, "Digital release", "Maintenance".
export const cardDetail = (e: Pick<CalendarEntry, "source" | "detail">): string | undefined =>
  e.source === "episodes" ? e.detail?.split(" · ")[0] : e.detail;

// The `count` a day lists, in the day's order, episodes and films left out
// before anything else.
export function dayPicks(entries: readonly CalendarEntry[], count: number): CalendarEntry[] {
  if (entries.length <= count) return [...entries];
  const kept = new Set([...entries.filter((e) => !isRelease(e)), ...entries.filter(isRelease)].slice(0, count));
  return entries.filter((e) => kept.has(e));
}

// The `count` a list shows of what's ahead, soonest first: the next ones,
// with episodes and films at most half while there's enough else, and an
// announcement in the seven days from `today` in place of the last, where the
// list ends before it (#1535). `more` is how many it passed over before the
// last it lists, to be said, with what they are where they're all episodes or
// films, and `moreFrom` the first one's day, where the page has them.
export function listPicks(rows: readonly AheadRow[], count: number, today: string): { rows: AheadRow[]; more: number; moreOf: string; moreFrom?: string } {
  const releases = rows.filter((r) => isRelease(r.entry));
  const others = rows.length - releases.length;
  let room = Math.max(Math.floor(count / 2), count - others);
  const picked: number[] = [];
  rows.forEach((r, i) => {
    if (picked.length < count && !(isRelease(r.entry) && room-- <= 0)) picked.push(i);
  });
  const isNotice = (i: number) => rows[i].entry.source === "notices";
  const until = addDays(today, 6);
  const notice = rows.findIndex((r, i) => isNotice(i) && r.iso <= until && !picked.includes(i));
  if (notice >= 0 && count > 2 && !isNotice(picked[count - 1])) picked[count - 1] = notice;
  const between = rows.map((_, i) => i).filter((i) => i < (picked.at(-1) ?? 0) && !picked.includes(i));
  const kinds = new Set(between.map((i) => rows[i].entry.source));
  const s = between.length === 1 ? "" : "s";
  const moreOf = between.some((i) => !isRelease(rows[i].entry)) ? "" : kinds.size > 1 ? "episodes and films" : kinds.has("movies") ? `film${s}` : `episode${s}`;
  return { rows: picked.map((i) => rows[i]), more: between.length, moreOf, moreFrom: rows[between[0]]?.iso };
}

// The seven days a wide card shows, from the reader's today: what each lists
// and how many it leaves out: `listed` to a day at most. Then what's next
// after them, episodes aside, which are the week's alone: a busy Sonarr's
// would be all of it.
export const WEEK_LISTED = 4;
export function weekPicks(
  entries: readonly CalendarEntry[],
  sources: readonly CalendarSource[],
  now: number,
  timeZone: string,
  listed = WEEK_LISTED
): { days: { day: string; picks: CalendarEntry[]; more: number }[]; later: AheadRow[] } {
  const today = dayKeyAt(now, timeZone);
  const last = addDays(today, 6);
  const ahead = aheadRows(entries, now, timeZone);
  const byDay = entriesByDay(ahead.map((r) => r.entry), sources, timeZone, today, last, now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i);
    const list = byDay.get(day) ?? [];
    const picks = dayPicks(list, listed);
    return { day, picks, more: list.length - picks.length };
  });
  return { days, later: ahead.filter((r) => r.iso > last && r.entry.source !== "episodes").slice(0, LATER_LISTED) };
}

// Which of today's entries the page's header lists, `count` at most and in
// the day's order: those not over yet before any that are, so a busy day's
// evening isn't left behind "And 3 more today" by its morning (#1150).
export function headerEntries(entries: readonly CalendarEntry[], count: number, now: number, timeZone: string): CalendarEntry[] {
  if (entries.length <= count) return [...entries];
  const over = entries.filter((e) => entryOver(e, now, timeZone));
  const ahead = entries.filter((e) => !over.includes(e)).slice(0, count);
  const past = over.slice(ahead.length - count || over.length);
  return entries.filter((e) => ahead.includes(e) || past.includes(e));
}

// The day the month's keyboard moves to (#1150): with Page Up and Page Down
// the same date a month either way, or that month's last. Null for any other
// key.
export function monthKeyDay(key: string, day: string): string | null {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[key];
  if (by) return addDays(day, by);
  if (key !== "PageUp" && key !== "PageDown") return null;
  const step = key === "PageUp" ? -1 : 1;
  const same = addDays(monthStart(day, step), Number(day.slice(8)) - 1);
  const last = addDays(monthStart(day, step + 1), -1);
  return same < last ? same : last;
}

// The day Home or End goes to from `day` in a month's grid: its week's first
// or last, as far as the month goes (#1244).
export function weekKeyDay(key: string, day: string, starts: WeekStart = "sunday"): string | null {
  if (key !== "Home" && key !== "End") return null;
  const within = weekOf(day, starts).filter((d) => d.slice(0, 7) === day.slice(0, 7));
  return key === "Home" ? within[0] : within[within.length - 1];
}

// A time of day in a zone: "3:00 PM".
export const clock = (ms: number, timeZone: string, format: TimeFormat = "12h") => normalizeIntlSpaces(formatInZone(new Date(ms), timeZone, timeOpts(format)));

// The name of the clock the sun's times go by, where it isn't the reader's
// own, or is but can't be the place's (#1261).
export const sunClock = (of: Pick<CalendarPageData, "placeZone" | "otherClock">, timezone: string): string =>
  of.otherClock ? zoneName(of.placeZone) : zoneTag(of.placeZone, timezone);

// An entry's time on one of its days, as a row shows it: "All day",
// "3:00 PM", or, on a later day of one that runs on, "Until 1:30 AM".
export function entryTimeOn(e: Pick<CalendarEntry, "start" | "end" | "allDay">, day: string, timeZone: string, format: TimeFormat = "12h"): string {
  if (e.allDay) return "All day";
  const [start, end] = dayBounds(day, timeZone);
  if (e.start >= start) return clock(e.start, timeZone, format);
  return e.end !== undefined && e.end <= end ? `Until ${clock(e.end, timeZone, format)}` : "All day";
}

// An entry's time in full, for its details: "Thursday, December 17, 3:00 –
// 3:45 PM", "Friday, December 18", "December 21 – January 4", or, for an
// announcement on until it's taken down, "From Thursday, December 17,
// 3:00 PM".
export function entryWhen(e: Pick<CalendarEntry, "start" | "end" | "allDay" | "untilRemoved">, timeZone: string, format: TimeFormat = "12h"): string {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const [first, last] = entrySpan(e, zone);
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  if (e.allDay) {
    if (first === last) return formatDay(first, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    return `${formatDay(first, { month: "long", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${formatDay(last, { month: "long", day: "numeric", year: "numeric" })}`;
  }
  const date = { weekday: "long", month: "long", day: "numeric" } as const;
  if (e.end === undefined || e.end <= e.start) return `${e.untilRemoved ? "From " : ""}${formatDay(first, date)}, ${clock(e.start, zone, format)}`;
  if (first === last) {
    // Until midnight is still this one day, where a range's words name both.
    if (e.end === dayBounds(first, zone)[1]) return `${formatDay(first, date)}, ${clock(e.start, zone, format)} – ${clock(e.end, zone, format)}`;
    return `${formatDay(first, date)}, ${formatRangeInZone(new Date(e.start), new Date(e.end), zone, timeOpts(format))}`;
  }
  const short = { weekday: "short", month: "short", day: "numeric" } as const;
  return `${formatDay(first, short)}, ${clock(e.start, zone, format)} – ${formatDay(last, short)}, ${clock(e.end, zone, format)}`;
}

// A day's name beside today: "Today", "Tomorrow", "Yesterday", else its
// weekday.
export function relativeDay(iso: string, today: string): string {
  const d = daysApart(today, iso);
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  return formatDay(iso, { weekday: "long" });
}

// How long the sun is up, in words: "9 h 25 min".
export function dayLength(sun: DaySun): string {
  if (sun === "up") return "The sun doesn't set";
  if (sun === "down") return "The sun doesn't rise";
  // Between the two times as they're read, to the minute (#1229).
  const minutes = Math.max(0, Math.floor(sun[1] / 60_000) - Math.floor(sun[0] / 60_000));
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// ---- The views' ranges ------------------------------------------------------

export type CalendarViewId = "month" | "week" | "agenda";
export const CALENDAR_VIEWS: readonly CalendarViewId[] = ["month", "week", "agenda"];

// The first and last months the page covers whole, by their first days, and
// the first and last weeks, by the day each starts on. The month and the week page
// no further, so neither shows a day that wasn't read as one with nothing
// on it.
function wholeMonths(from: string, to: string): [first: string, last: string] {
  return [from.endsWith("-01") ? from : monthStart(from, 1), addDays(to, 1).endsWith("-01") ? monthStart(to) : monthStart(to, -1)];
}
function wholeWeeks(from: string, to: string, starts: WeekStart): [first: string, last: string] {
  const [a, b] = [weekOf(from, starts), weekOf(to, starts)];
  return [a[0] === from ? from : addDays(a[0], 7), b[6] === to ? b[0] : addDays(b[0], -7)];
}

// Whether a view can be paged that way from `day`: the month and the week
// to one the page covers whole, the agenda while there's a day further on.
export function canPage(view: CalendarViewId, day: string, step: -1 | 1, from: string, to: string, starts: WeekStart = "sunday"): boolean {
  if (view === "agenda") return step < 0 ? day > from : day < to;
  const [first, last] = view === "month" ? wholeMonths(from, to) : wholeWeeks(from, to, starts);
  const next = view === "month" ? monthStart(day, step) : addDays(weekOf(day, starts)[0], 7 * step);
  return next >= first && next <= last;
}

// The day a view shows when the page is turned to `day`: the same, held to
// the months or the weeks the page covers whole, as paging is. A day the
// agenda was paged to can be in neither, and the month or the week picked
// next would show days that weren't read.
export function viewDay(view: CalendarViewId, day: string, from: string, to: string, starts: WeekStart = "sunday"): string {
  if (view === "agenda") return clampDay(day, from, to);
  const [first, last] = view === "month" ? wholeMonths(from, to) : wholeWeeks(from, to, starts);
  const at = view === "month" ? monthStart(day) : weekOf(day, starts)[0];
  return at < first ? first : at > last ? last : day;
}

// Where a view lands when it's paged from `day`: a month, a week, or a week
// of the agenda on. Held inside what the page was sent: where it can't go
// that way, it stays.
export function pageDay(view: CalendarViewId, day: string, step: -1 | 1, from: string, to: string, starts: WeekStart = "sunday"): string {
  if (view === "agenda") return clampDay(addDays(day, 7 * step), from, to);
  if (!canPage(view, day, step, from, to, starts)) return day;
  return view === "month" ? monthStart(day, step) : addDays(day, 7 * step);
}

// The words of a date kept on one line: a phone's heading broke "Jan 3, 2027"
// after "Jan" (#1244).
const together = (s: string) => s.replace(/ /g, "\u00a0");

// What a view is showing, as its heading says it: "December 2026",
// "Dec 13 – 19, 2026", "From Thursday, December 17".
export function viewLabel(view: CalendarViewId, day: string, starts: WeekStart = "sunday"): string {
  if (view === "month") return formatDay(day, { month: "long", year: "numeric" });
  if (view === "agenda") return `From ${formatDay(day)}`;
  const week = weekOf(day, starts);
  const [a, b] = [week[0], week[6]];
  const year = a.slice(0, 4) === b.slice(0, 4) ? {} : ({ year: "numeric" } as const);
  const to = a.slice(0, 7) === b.slice(0, 7) ? formatDay(b, { day: "numeric" }) : formatDay(b, { month: "short", day: "numeric" });
  return `${together(formatDay(a, { month: "short", day: "numeric", ...year }))} – ${together(`${to}, ${b.slice(0, 4)}`)}`;
}

// ---- What the device remembers ----------------------------------------------

// The view last picked and the sources hidden, kept in the browser
// (localStorage) so the page opens as it was left on that device.
export const CALENDAR_MEMORY_KEY = "ctrlcenter:calendar";
export type CalendarMemory = { view?: CalendarViewId; hidden: string[] };

export function readCalendarMemory(raw: string | null): CalendarMemory {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== "object") return { hidden: [] };
    const o = v as { view?: unknown; hidden?: unknown };
    const view = CALENDAR_VIEWS.find((id) => id === o.view);
    const hidden = Array.isArray(o.hidden) ? o.hidden.filter((s): s is string => typeof s === "string" && s.length <= 80).slice(0, 100) : [];
    return { ...(view ? { view } : {}), hidden };
  } catch {
    return { hidden: [] };
  }
}
