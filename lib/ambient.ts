// A kiosk's ambient view (#649, #847): a board on a wall tablet, read from
// across a room. Built from the board's own parts, each in a form to read
// from there: a large clock with the world clocks and the weather beside it,
// a status ring, the week as seven days, then the rest as panels (the news,
// what's coming up, notes, large numbers) that share the screen and take
// turns when there are more than fit, and its favorites, large. Three rules:
// what the board shows is on the screen, no box is empty, and the screen is
// full. Pure, for the server loader, the client view, the board's settings
// and tests.

import { DAY_MS, dayKeyAt, eventDayKey, eventOverAt, eventWhen, type CalendarEvent } from "./calendar";
import { isCalendarDate, isValidTimeZone } from "./datetime";
import { formatBytes } from "./format";
import type { AppStatus } from "./status";
import type { CurrentWeather } from "./weather";
import type { WidgetType } from "./layout";
import type { WidgetInstance } from "./schema";
import type { ApiResult } from "./api-widget";
import type { SystemStats } from "./system-stats";

// How many days the week covers, today first; how many of a day's events
// the page carries (the view lists those that fit and counts the rest); how
// many things are coming up, world clocks sit beside the clock and favorites
// are shown. A feed brings as many headlines as its card is set to.
export const AMBIENT_DAYS = 7;
export const AMBIENT_DAY_EVENTS = 6;
// Coming up turns its own pages, so it can hold the rest of the year
// (#847: the ninth, a flight, went missing at 8).
export const AMBIENT_COMING_UP = 30;
export const AMBIENT_CLOCKS = 6;
export const AMBIENT_FAVORITES = 10;

// What the view makes of each kind of widget: how it draws one, or why it
// leaves one out. Typed over every kind, so a new one has to say: 3.6.0's
// view drew seven kinds and dropped the rest without a word. The board's
// settings list these (ambientPlan), and ambientParts reads the board by
// them.
export const AMBIENT_FORMS: Record<WidgetType, { draws: string } | { leavesOut: string }> = {
  greeting: { leavesOut: "The clock and the date take its place." },
  headerCard: { draws: "The clock, large, with the weather and status beside it." },
  clock: { draws: "The clock and the date, large." },
  weather: { draws: "The weather beside the clock, and each day's forecast in the week." },
  status: { draws: "Status as a ring beside the clock." },
  calendar: { draws: "Its events on the week's seven days. Later ones are listed under Coming up." },
  notes: { draws: "A card of its own." },
  feed: { draws: "Its headlines, large, a few at a time." },
  countdown: { draws: "Its dates, under Coming up." },
  worldClocks: { draws: "Its first six clocks, beside the large one." },
  systemStats: { draws: "Each figure as a large number." },
  integration: { draws: "Its headline as a large number." },
  api: { draws: "Each value as a large number." },
  favorites: { draws: "The apps pinned on the tablet, large, to open from the wall." },
  apps: { leavesOut: "Apps are for pressing, so the favorites pinned on the tablet stand in for them." },
  bookmarks: { leavesOut: "Bookmarks are for pressing, and this view is for reading." },
};

type Row = { id: string; type: WidgetType; hidden?: boolean };

// The parts of the board the view is built from, each kind's widgets by id
// in the board's order. The weather where it shows a weather card or the
// header card (which has the weather), the status ring where it shows a
// status card or the header card. Favorites where it has the favorites row,
// or apps for them to stand in for. The clock is always there.
export type AmbientParts = {
  weather: boolean;
  status: boolean;
  calendars: string[];
  countdowns: string[];
  feeds: string[];
  notes: string[];
  worldClocks: string[];
  systemStats: string[];
  integrations: string[];
  apis: string[];
  favorites: boolean;
  // The apps cards the favorites stand in for, where the board has no
  // favorites row: only the apps those cards show are offered.
  standIn: string[] | null;
};

export function ambientParts(rows: readonly Row[]): AmbientParts {
  const shown = rows.filter((r) => !r.hidden);
  const has = (...types: WidgetType[]) => shown.some((r) => types.includes(r.type));
  const ids = (type: WidgetType) => shown.filter((r) => r.type === type).map((r) => r.id);
  const row = has("favorites");
  return {
    weather: has("weather", "headerCard"),
    status: has("status", "headerCard"),
    calendars: ids("calendar"),
    countdowns: ids("countdown"),
    feeds: ids("feed"),
    notes: ids("notes"),
    worldClocks: ids("worldClocks"),
    systemStats: ids("systemStats"),
    integrations: ids("integration"),
    apis: ids("api"),
    favorites: row || has("apps"),
    standIn: row ? null : ids("apps"),
  };
}

// What the board's settings say the view shows (#847): each widget on the
// board, with how it's drawn or why it's left out. `rows` are the board's,
// `instances` every widget as stored; a kiosk is signed out, so what only
// the admin sees is left out, and says so.
export type AmbientPlan = {
  shows: { id: string; label: string; how: string }[];
  leavesOut: { id: string; label: string; why: string }[];
};

// Why a widget with nothing in it yet isn't drawn, or null when it has
// something. The board leaves these out too.
function emptyReason(w: WidgetInstance): string | null {
  switch (w.type) {
    case "calendar":
      return w.url.trim() === "" ? "It has no calendar address yet." : null;
    case "feed":
      return w.urls.every((u) => u.trim() === "") ? "It has no feed address yet." : null;
    case "notes":
      return w.content.trim() === "" ? "The note is empty." : null;
    case "countdown":
      return w.items.some((i) => isCalendarDate(i.date)) ? null : "It has no dates yet.";
    case "worldClocks":
      return w.items.some((i) => isValidTimeZone(i.timeZone.trim())) ? null : "It has no time zones yet.";
    case "integration":
      return w.integration === "" ? "No integration is picked for it yet." : null;
    case "api":
      return w.url.trim() === "" ? "It has no address yet." : null;
    default:
      return null;
  }
}

export function ambientPlan(
  rows: readonly Row[],
  instances: readonly WidgetInstance[],
  labels: Readonly<Record<string, string>>,
  site: { weather: boolean; status: boolean }
): AmbientPlan {
  const byId = new Map(instances.map((w) => [w.id, w]));
  const plan: AmbientPlan = { shows: [], leavesOut: [] };
  for (const r of rows.filter((x) => !x.hidden)) {
    const w = byId.get(r.id);
    if (!w) continue;
    const label = labels[r.id] ?? r.type;
    const out = (why: string) => plan.leavesOut.push({ id: r.id, label, why });
    const form = AMBIENT_FORMS[r.type];
    const empty = emptyReason(w);
    if ((w.type === "integration" || w.type === "api") && w.visibility !== "public")
      out("Only you see it, and a kiosk is signed out. Set it to Everyone to show it there.");
    else if (w.type === "apps" && w.filter.private === "only") out("Private apps aren't shown on a kiosk, which is signed out.");
    else if (empty) out(empty);
    else if (w.type === "weather" && !site.weather) out("The weather is off for the site.");
    else if (w.type === "status" && !site.status) out("Status checks are off, or no app is checked.");
    else if ("leavesOut" in form) out(form.leavesOut);
    else if (w.type === "headerCard") {
      // Its clock is always drawn; the rest follows what's on for the site.
      const beside = [site.weather ? "the weather" : null, site.status ? "status as a ring" : null].filter(Boolean).join(" and ");
      plan.shows.push({ id: r.id, label, how: beside ? `The clock, large, with ${beside} beside it.` : "The clock and the date, large." });
    } else plan.shows.push({ id: r.id, label, how: form.draws });
  }
  return plan;
}

// A countdown's date, as the view takes it.
export type AmbientCountdown = { label: string; date: string };

// A day of the forecast, as the week shows it.
export type AmbientForecastDay = { date: string; code: number; max: number; min: number };
export type AmbientForecast = { current: CurrentWeather; daily: AmbientForecastDay[] };

// A headline: where it's from, when a feed card mixes several feeds, and
// when it was published.
export type AmbientHeadline = { title: string; source?: string; at: number | null };

// A large number with its name: an integration's headline, an API card's
// value, a figure from the system stats. `unit` follows the value, small;
// `detail` sits under the name.
export type AmbientNumber = { name: string; value: string; unit?: string; detail?: string; tone?: "warn" | "critical" };

// The ids of the two panels no one widget stands behind: what's coming up,
// and the numbers together. A widget's id has no dot in it, so neither can
// be one's.
export const COMING_UP_ID = "ambient.coming-up";
export const NUMBERS_ID = "ambient.numbers";

// What a screen reader calls the week, and each panel by: its heading, or
// what it is where it has none. Two notes cards with one title, or a note
// called as the week is, are told apart by a number, since each is a
// region of the page and two regions can't go by one name.
export const WEEK_NAME = "The week ahead";
export const panelName = (panel: AmbientPanel): string =>
  panel.kind === "comingUp" ? "Coming up" : panel.kind === "numbers" ? "Numbers" : panel.title.trim() || (panel.kind === "news" ? "News" : "Note");

export function uniqueNames(names: readonly string[], taken: readonly string[] = []): string[] {
  const seen = new Map<string, number>(taken.map((t) => [t.toLowerCase(), 1]));
  return names.map((name) => {
    const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), n);
    return n === 1 ? name : `${name} (${n})`;
  });
}

// A panel under the week, in the board's order. "comingUp" marks where the
// board's first countdown or calendar sits: the view fills it from the
// events and countdowns, and leaves it out when nothing is coming up.
export type AmbientPanel =
  | { kind: "news"; id: string; title: string; items: AmbientHeadline[] }
  | { kind: "comingUp"; id: string }
  | { kind: "note"; id: string; title: string; content: string }
  | { kind: "numbers"; id: string; items: AmbientNumber[] };

// The view's data, drawn by the server and read by components/Ambient.
export type AmbientData = {
  // The server's clock, for the first render; the view keeps its own after
  // that.
  now: number;
  // The weather, where the board shows it and it's on, with the server's
  // reading and forecast to start from.
  weather: boolean;
  initialForecast: AmbientForecast | null;
  // The status ring, where the board shows status and checks are on.
  status: boolean;
  // The board's calendars' events from today on, or null when it has none
  // that can be read. `eventsUnsure` when one of several couldn't be, or
  // hasn't answered yet: the week may hold more than is known, so a quiet
  // one isn't said to be.
  events: CalendarEvent[] | null;
  eventsUnsure?: boolean;
  // What couldn't be read, each in a few words ("Can't read the calendar"),
  // said under the clock in place of an empty box.
  troubles: string[];
  // Something the board shows hadn't answered by its deadline (#883), and
  // the page went without it: the kiosk asks again soon.
  late?: boolean;
  countdowns: AmbientCountdown[];
  clocks: { label: string; timeZone: string }[];
  panels: AmbientPanel[];
  favorites: boolean;
  // Where favorites stand in for the board's apps cards, the apps those
  // cards show: no other is offered. Absent, every app the visitor sees is.
  favoriteIds?: string[];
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
const WEEKDAY_SHORT = dayFormat({ weekday: "short" });
const MONTH_DAY = dayFormat({ month: "short", day: "numeric" });
const SHORT_DAY = dayFormat({ weekday: "short", month: "short", day: "numeric" });
const isoInstant = (iso: string) => new Date(`${iso}T00:00:00Z`);

const endOf = (e: CalendarEvent) => e.end ?? (e.allDay ? e.start + DAY_MS : e.start);
// Over where it's read: an all-day event lasts until its day ends in `tz`
// (#849), not 24 hours from midnight UTC.
const ended = (e: CalendarEvent, now: number, tz: string) => eventOverAt(e, tz) <= now;

// The days an event is on, first and last: all day or a day long and more,
// every day it covers; a shorter one the day it starts, or today when it
// started earlier and is still on (a late film).
function span(e: CalendarEvent, tz: string, today: string): [string, string] {
  const first = eventDayKey(e, tz);
  if (!e.allDay && endOf(e) - e.start < DAY_MS) {
    const day = first < today ? today : first;
    return [day, day];
  }
  const last = dayKeyAt(endOf(e) - 1, e.allDay ? "UTC" : tz);
  return [first, last < first ? first : last];
}

export type AmbientEvent = {
  summary: string;
  // "9 AM", "4:30 PM", "until 11 AM" for a short one that began last night;
  // "" for one that takes the day (all day, or a day long and carried over).
  time: string;
};
export type AmbientDay = {
  iso: string;
  // "Today", "Tomorrow", else the weekday ("Wednesday"), and its short
  // form for a narrow column ("Today", "Tue").
  label: string;
  short: string;
  // "Dec 8", and the day of the month alone.
  date: string;
  dayOfMonth: number;
  events: AmbientEvent[];
  // Its events past the ones carried.
  more: number;
};

// The week: the seven days from today, each with its events in order, the
// ones that take the day first. An event already over is gone. A quiet day
// is still a day: the view shows its forecast.
export function ambientWeek(events: readonly CalendarEvent[], now: number, tz: string): AmbientDay[] {
  const today = dayKeyAt(now, tz);
  const last = addDays(today, AMBIENT_DAYS - 1);
  const byDay = new Map<string, { e: CalendarEvent; carried: boolean }[]>();
  for (const e of events) {
    if (ended(e, now, tz)) continue;
    const [from, to] = span(e, tz, today);
    if (from > last || to < today) continue;
    const start = eventDayKey(e, tz);
    for (let day = from < today ? today : from; day <= to && day <= last; day = addDays(day, 1)) {
      const list = byDay.get(day) ?? [];
      list.push({ e, carried: day !== start });
      byDay.set(day, list);
    }
  }
  return Array.from({ length: AMBIENT_DAYS }, (_, i) => {
    const iso = addDays(today, i);
    // What takes the day: all day, or carried over and a day long or more.
    // A short one carried from last night (a night shift) says when it ends.
    const whole = (x: { e: CalendarEvent; carried: boolean }) => x.e.allDay || (x.carried && endOf(x.e) - x.e.start >= DAY_MS);
    const when = (x: { e: CalendarEvent; carried: boolean }) =>
      whole(x)
        ? ""
        : x.carried
          ? `until ${hourIn(endOf(x.e), tz)}`
          : // On the hour, the hour is enough: "9 AM".
            eventWhen(x.e, tz, now).time.replace(":00", "");
    const list = (byDay.get(iso) ?? []).sort((a, b) => Number(whole(b)) - Number(whole(a)) || a.e.start - b.e.start);
    const at = isoInstant(iso);
    return {
      iso,
      label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : WEEKDAY.format(at),
      short: i === 0 ? "Today" : WEEKDAY_SHORT.format(at),
      date: MONTH_DAY.format(at),
      dayOfMonth: at.getUTCDate(),
      events: list.slice(0, AMBIENT_DAY_EVENTS).map((x) => ({
        summary: x.e.summary.trim() || "(untitled)",
        time: when(x),
      })),
      more: Math.max(0, list.length - AMBIENT_DAY_EVENTS),
    };
  });
}

// "11 AM", "4:30 PM", in `tz`.
function hourIn(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })
    .format(new Date(ms))
    .replace(/\u202f/g, " ")
    .replace(":00", "");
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
    const days = daysBetween(today, c.date.trim());
    if (days >= 0) items.push({ label: c.label.trim(), days, date: SHORT_DAY.format(isoInstant(c.date.trim())) });
  }
  for (const e of events ?? []) {
    if (ended(e, now, tz)) continue;
    const [day] = span(e, tz, today);
    const days = daysBetween(today, day);
    if (days >= AMBIENT_DAYS) items.push({ label: e.summary.trim() || "(untitled)", days, date: SHORT_DAY.format(isoInstant(day)) });
  }
  return items.sort((a, b) => a.days - b.days || a.label.localeCompare(b.label)).slice(0, AMBIENT_COMING_UP);
}

// How long ago a headline was published, in words: "Just now", "20 minutes
// ago", "3 hours ago", "Yesterday", "4 days ago", then its date.
export function ageOf(at: number | null, now: number): string {
  if (at === null) return "";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return MONTH_DAY.format(new Date(at));
}

// The number of an integration's tile: its headline figure, with its
// caption as the unit ("6 upcoming") and a line under the name. A tile that
// can't reach its service says so the same way, in red. The line is the
// tile's first that says something its headline doesn't (#883: "20 this
// week" stood beside "20 grabbed or imported"): what the headline counts
// where the tile says ("Grabbed or imported"), and never a line that opens
// with the headline itself ("Direct play" under "3 streams", not "3 streams
// active").
export function tileNumber(tile: { label: string; center: string; caption: string; alert?: boolean; lines: string[]; counts?: string }): AmbientNumber {
  // The headline in a line, plural or singular ("1 stream active" under
  // "1 streams").
  const heads = [tile.caption, tile.caption.replace(/s$/, "")].map((c) => `${tile.center} ${c}`);
  const opens = (line: string) => heads.some((h) => line === h || line.startsWith(`${h} `));
  const detail = tile.counts ? tile.counts.charAt(0).toUpperCase() + tile.counts.slice(1) : tile.lines.find((line) => !tile.caption || !opens(line));
  return {
    name: tile.label,
    value: tile.center,
    ...(tile.caption ? { unit: tile.caption } : {}),
    ...(detail ? { detail } : {}),
    ...(tile.alert ? { tone: "critical" as const } : {}),
  };
}

// How many rows of an API card become numbers.
const API_ROWS = 4;
const UNREAD = { value: "!", detail: "Can't read it", tone: "warn" } as const;

// An API card's numbers: its stat or gauge; each row of its values; each
// item of a list that has values, or how many items a list of names holds.
export function apiNumbers(title: string, result: ApiResult): AmbientNumber[] {
  const name = title.trim() || "API";
  const { view } = result;
  if (!view) return [{ name, ...UNREAD }];
  if (view.display === "stat" || view.display === "gauge") {
    return [
      {
        name,
        value: view.value,
        ...(view.unit ? { unit: view.unit } : {}),
        ...(view.label ? { detail: view.label } : {}),
        ...(view.tone === "ok" ? {} : { tone: view.tone }),
      },
    ];
  }
  if (view.rows.length === 0) return [{ name, value: "0", detail: "Nothing to list" }];
  if (view.display === "list" && view.rows.every((r) => !r.value)) {
    const names = view.rows.slice(0, 3).map((r) => r.label);
    return [{ name, value: String(view.rows.length), detail: names.join(", ") + (view.rows.length > names.length ? "…" : "") }];
  }
  return view.rows.slice(0, API_ROWS).map((r) => ({ name, value: r.value || "—", detail: r.label }));
}

// The system stats' numbers: the CPU, the memory and each disk as a share
// in use, with how much that is under the name.
export function statNumbers(title: string, stats: SystemStats | null): AmbientNumber[] {
  const card = title.trim() || "System stats";
  if (!stats) return [{ name: card, ...UNREAD }];
  const share = (used: number, total: number) => String(Math.round((used / total) * 100));
  const of = (used: number, total: number) => `${formatBytes(used)} of ${formatBytes(total)}`;
  const out: AmbientNumber[] = [];
  if (stats.cpu) out.push({ name: "CPU", value: stats.cpu.percent.toFixed(0), unit: "%", detail: card });
  if (stats.memory && stats.memory.totalBytes > 0)
    out.push({
      name: "Memory",
      value: share(stats.memory.usedBytes, stats.memory.totalBytes),
      unit: "%",
      detail: of(stats.memory.usedBytes, stats.memory.totalBytes),
    });
  for (const d of stats.disks) {
    if (d.totalBytes > 0) out.push({ name: d.label, value: share(d.usedBytes, d.totalBytes), unit: "%", detail: of(d.usedBytes, d.totalBytes) });
  }
  return out.length > 0 ? out : [{ name: card, ...UNREAD }];
}

// How the panels share the screen: in pages of at most `columns` across and
// `rows` down, each page's panels spread evenly over its rows, and the
// pages as even as they come, so no page is left with one panel in a
// corner. Each page is its rows, each row the number of panels in it.
export function panelPages(count: number, columns: number, rows: number): number[][] {
  const cols = Math.max(1, Math.floor(columns));
  const slots = cols * Math.max(1, Math.floor(rows));
  if (count <= 0) return [];
  const spread = (total: number, over: number) => Array.from({ length: over }, (_, i) => Math.floor(total / over) + (i < total % over ? 1 : 0));
  return spread(count, Math.ceil(count / slots)).map((onPage) => spread(onPage, Math.ceil(onPage / cols)));
}

// The panels themselves in those pages and rows, in order.
export function inPages<T>(panels: readonly T[], columns: number, rows: number): T[][][] {
  let taken = 0;
  return panelPages(panels.length, columns, rows).map((page) => page.map((size) => panels.slice(taken, (taken += size))));
}

// Whose turn it is. The view counts ticks; `page` of the panels is on show
// since tick `since`. A page stays for as many ticks as `stay` asks (as
// many as its longest list has pages of its own, so each is seen through),
// then the next comes on. With one page, only the ticks move, and its
// lists turn over by them.
export type Turn = { tick: number; page: number; since: number };

export function nextTurn(turn: Turn, pages: number, stay: (page: number) => number): Turn {
  const tick = turn.tick + 1;
  const page = pages > 0 ? turn.page % pages : 0;
  if (pages > 1 && tick - turn.since >= stay(page)) return { tick, page: (page + 1) % pages, since: tick };
  return { tick, page, since: turn.since };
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
