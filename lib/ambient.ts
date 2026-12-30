// A kiosk's ambient view (#649, #847): a board on a wall tablet, read from
// across a room. Built from the board's own parts, each in a form to read
// from there: a large clock with the world clocks and the weather beside it,
// a status ring, the week as seven days, then the rest as panels (the news,
// what's coming up, notes, large numbers) that share the screen and take
// turns when there are more than fit, and its favorites, large. Three rules:
// what the board shows is on the screen, no box is empty, and the screen is
// full. Pure, for the server loader, the client view, the board's settings
// and tests.

import { SHORT_LETTERS, clipText } from "./api-format";
import { DAY_MS, dayKeyAt, eventDayKey, eventOverAt, type CalendarEvent } from "./calendar";
import { formatInZone, isCalendarDate, normalizeIntlSpaces, timeOpts, type TimeFormat } from "./datetime";
import { formatBytes, formatSpeed } from "./format";
import type { AppStatus } from "./status";
import { temperatureIn, type CurrentWeather, type Units } from "./weather";
import type { WidgetType } from "./layout";
import type { AppItem, CalendarExtra, SkyPart, WidgetInstance } from "./schema";
import { whyBlank } from "./blank-cards";
import { statusMatches } from "./groups";
import { cardShownTo, isTile } from "./visibility";
import { saidWords, type Clock } from "./services/homeassistant-words";
import type { SensorsView } from "./widgets/sensors";
import type { AttentionIntegrations } from "./widgets/attention-shape";
import type { ApiResult, ApiRow, ApiView } from "./api-widget";
import type { SkyData } from "./sky";
import type { SystemStats } from "./system-stats";
import { NO_MEDIA_CARDS, isMediaCard, type MediaCardAudience, type MediaCardAudiences, type MediaCardType } from "./media-access";
import type { MediaCard } from "./media";

// How many days the week covers, today first; how many of a day's events
// the page carries, and how many of them a day lists at a time (it turns
// pages through the rest, #892); how many things are coming up and how many
// world clocks sit beside the clock. A feed brings as many headlines as its
// card is set to, and every favorite pinned on the tablet is shown, a row
// at a time.
export const AMBIENT_DAYS = 7;
export const AMBIENT_DAY_EVENTS = 20;
export const AMBIENT_DAY_LISTED = 6;
// Coming up turns its own pages, so it can hold the rest of the year
// (#847: the ninth, a flight, went missing at 8).
export const AMBIENT_COMING_UP = 30;
export const AMBIENT_CLOCKS = 6;

const MEDIA_FORM = "Its titles, large, each with when, a page at a time.";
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
  sky: { draws: "Sunrise and sunset, the moon and the next holidays, large, in a panel of their own." },
  status: { draws: "Status as a ring beside the clock." },
  attention: { draws: "How many integrations need a look, as a large number. The apps that are down are a Status card's ring." },
  calendar: { draws: "Its events, and what it's set to show beside them, on the week's seven days. Later ones are listed under Coming up." },
  notes: { draws: "Its words, large, in a panel of their own." },
  todo: { draws: "What's still to do, large, in a panel of its own, and how many are left. With nothing left, it isn't there." },
  feed: { draws: "Its headlines, large, a page at a time." },
  countdown: { draws: "Its dates, under Coming up." },
  worldClocks: { draws: "Its first six clocks, beside the large one." },
  systemStats: { draws: "Each figure as a large number." },
  integration: { draws: "Its headline as a large number." },
  sensors: { draws: "Each state as a large number or word." },
  api: { draws: "Each value as a large number, and a text in a panel of its own." },
  embed: { leavesOut: "Another page is its own size, and this view's words are made large. It's there on a board shown as laid out." },
  mediaAdded: { draws: MEDIA_FORM },
  mediaEpisodes: { draws: MEDIA_FORM },
  mediaFilms: { draws: MEDIA_FORM },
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
  // The status cards the ring stands for, which can each be about some of
  // the apps (#1227), or null where the header card has every app's.
  statusCards: string[] | null;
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
  // The cards for pressing the view leaves out, for it to say so on a
  // tablet with nothing pinned yet (#892).
  leftOut: ("apps" | "bookmarks")[];
};

export function ambientParts(rows: readonly Row[]): AmbientParts {
  const shown = rows.filter((r) => !r.hidden);
  const has = (...types: WidgetType[]) => shown.some((r) => types.includes(r.type));
  const ids = (type: WidgetType) => shown.filter((r) => r.type === type).map((r) => r.id);
  const row = has("favorites");
  return {
    weather: has("weather", "headerCard"),
    status: has("status", "headerCard"),
    statusCards: has("headerCard") ? null : ids("status"),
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
    leftOut: (["apps", "bookmarks"] as const).filter((type) => has(type)),
  };
}

// What the board's settings say the view shows (#847): each widget on the
// board, with how it's drawn or why it's left out. `rows` are the board's,
// `instances` every widget as stored; a kiosk is signed out, so what only
// the admin sees is left out, and says so.
export type AmbientPlan = {
  shows: { id: string; label: string; how: string }[];
  leavesOut: { id: string; label: string; why: string }[];
  // The clock is drawn whatever the board shows. Where no card on it says
  // so (a clock, or the header card), the settings do (#905: a board with
  // only a calendar listed the calendar, and nothing of the clock that
  // takes the top of its screen).
  clockUnsaid: boolean;
};

// What a calendar's card shows beside its events, in the words of its plan.
const EXTRA_WORDS: Record<CalendarExtra, string> = { holidays: "public holidays", notices: "announcements", countdowns: "countdowns", episodes: "episodes", movies: "films" };

// Why a kiosk, which is signed out, doesn't get a card of the Media page's,
// or null when it does.
const mediaWhyNot = (audience: MediaCardAudience): string | null =>
  audience === "off"
    ? "The Media page is off, on General."
    : audience === "unfed"
      ? "None of the integrations chosen for the Media page, on General, feeds it."
      : audience === "members"
        ? "Only those signed in see the Media page, and a kiosk is signed out. Set its Who sees it to Everyone, on General, to show this there."
        : null;

export function ambientPlan(
  rows: readonly Row[],
  instances: readonly WidgetInstance[],
  labels: Readonly<Record<string, string>>,
  // `status`: the checked apps a visitor sees, none with checks off.
  // `media`: who the Media page's cards are for (#1202). `holidays`: whether
  // a country is chosen for them (#1229). `counts`: whether a visitor has
  // what a service's tile takes to see (#1183). `cuts`: the integrations whose
  // tile has a power cut said under the clock (#1419).
  site: { weather: boolean; status: readonly Pick<AppItem, "id" | "group" | "tags">[]; media?: MediaCardAudiences; holidays?: boolean; counts?: boolean; cuts?: readonly string[] },
  // Each integration's name by its id: a tile goes by its service's
  // ("Sonarr 4K"), as it does on the view, not by "Integration" (#892).
  integrations: Readonly<Record<string, string>> = {}
): AmbientPlan {
  const byId = new Map(instances.map((w) => [w.id, w]));
  const plan: AmbientPlan = { shows: [], leavesOut: [], clockUnsaid: true };
  const listed = rows.filter((x) => !x.hidden && byId.has(x.id));
  // Two tiles of one integration, or a tile and a card titled as its
  // service is, are told apart by a number: "Sonarr 4K", "Sonarr 4K (2)".
  const names = uniqueNames(
    listed.map((r) => {
      const w = byId.get(r.id)!;
      return (w.type === "integration" ? integrations[w.integration] : undefined) ?? labels[r.id] ?? r.type;
    })
  );
  // A calendar that shows the holidays has them on the week and in Coming up.
  const holidaysSaid =
    site.holidays !== false &&
    listed.some((r) => {
      const w = byId.get(r.id)!;
      return w.type === "calendar" && w.sources.includes("holidays");
    });
  // One with no address yet shows them all the same (#1294), and the rest it's
  // set to, but for what a calendar with one shows on the board.
  const theirs = new Set(
    listed.flatMap((r) => {
      const w = byId.get(r.id)!;
      return w.type === "calendar" && w.url.trim() !== "" ? w.sources : [];
    })
  );
  const unaddressedShows = (w: WidgetInstance) =>
    w.type === "calendar" && w.url.trim() === "" ? w.sources.filter((s) => !theirs.has(s) && (s !== "holidays" || site.holidays === true)).map((s) => EXTRA_WORDS[s]) : [];
  for (const [i, r] of listed.entries()) {
    const w = byId.get(r.id)!;
    const label = names[i];
    const out = (why: string) => plan.leavesOut.push({ id: r.id, label, why });
    const form = AMBIENT_FORMS[r.type];
    const empty = whyBlank(w);
    const beside = unaddressedShows(w);
    if (!cardShownTo(w, "visitor"))
      out(`Only ${w.visibility === "members" ? "those signed in" : "admins"} see it, and a kiosk is signed out. Set it to Everyone to show ${w.type === "integration" ? "its counts" : "it"} there.`);
    else if (isTile(w) && site.counts === false) out("Visitors don't have Counts and states, under Permissions, and a kiosk is signed out.");
    else if (w.type === "apps" && w.filter.private === "only") out("Private apps aren't shown on a kiosk, which is signed out.");
    else if (beside.length > 0) {
      const all = beside.length === 1 ? beside[0] : `${beside.slice(0, -1).join(", ")} and ${beside.at(-1)}`;
      plan.shows.push({ id: r.id, label, how: `While there are any, ${all} on the week's seven days. Later ones are listed under Coming up. It has no calendar address yet.` });
    }
    else if (empty) out(empty);
    else if (isMediaCard(w.type) && mediaWhyNot((site.media ?? NO_MEDIA_CARDS)[w.type])) out(mediaWhyNot((site.media ?? NO_MEDIA_CARDS)[w.type])!);
    else if (w.type === "weather" && !site.weather) out("The weather is off for the site.");
    else if (w.type === "sky" && site.holidays === false && w.parts.every((p) => p === "holidays")) out("No country is chosen for its holidays, on General.");
    else if (w.type === "status" && site.status.length === 0) out("Status checks are off, or no app is checked.");
    else if (w.type === "status" && !site.status.some((a) => statusMatches(a, w.filter))) out("Visitors don't see any of the apps it's about.");
    else if ("leavesOut" in form) out(form.leavesOut);
    else if (w.type === "headerCard") {
      // Its clock is always drawn; the rest follows what's on for the site.
      const beside = [site.weather ? "the weather" : null, site.status.length > 0 ? "status as a ring" : null].filter(Boolean).join(" and ");
      plan.shows.push({ id: r.id, label, how: beside ? `The clock, large, with ${beside} beside it.` : "The clock and the date, large." });
    } else if (w.type === "sky" && w.parts.includes("holidays") && w.parts.length > 1 && holidaysSaid) {
      plan.shows.push({ id: r.id, label, how: "Sunrise and sunset and the moon, large, in a panel of their own, with the holidays while the board's calendar has none coming up." });
    } else if (w.type === "integration" && site.cuts?.includes(w.integration)) {
      plan.shows.push({ id: r.id, label, how: "Its headline as a large number, and a power cut in red under the clock." });
    } else plan.shows.push({ id: r.id, label, how: form.draws });
  }
  plan.clockUnsaid = !plan.shows.some((s) => ["clock", "headerCard"].includes(byId.get(s.id)!.type));
  return plan;
}

// A countdown's date, as the view takes it.
export type AmbientCountdown = { label: string; date: string };

// A day of the forecast, as the week shows it.
// `precipProbabilityMax`: the chance of rain or snow, where the forecast has it.
export type AmbientForecastDay = { date: string; code: number; max: number; min: number; precipProbabilityMax?: number | null };
export type AmbientForecast = { current: CurrentWeather; daily: AmbientForecastDay[] };

// A headline: where it's from, when a feed card mixes several feeds, and
// when it was published.
export type AmbientHeadline = { title: string; source?: string; at: number | null };

// A title on a card of the Media page's (#1202): its words, for reading from
// across the room, without its poster.
export type AmbientTitle = Pick<MediaCard, "key" | "name" | "year" | "detail" | "at" | "allDay" | "release" | "on">;

// A large number with its name: an integration's headline, an API card's
// value, a figure from the system stats. `unit` follows the value, small;
// `detail` sits under the name. `missing`: a word that there's none, not as
// bold as a figure. `outages`: what of it can't keep until its panel's turn
// comes, which the view says under the clock (AmbientData's).
export type AmbientNumber = { name: string; value: string; unit?: string; detail?: string; tone?: "warn" | "critical"; detailTone?: "critical"; missing?: true; outages?: string[] };

// A text of an API card's (#1416), with what the card calls it.
export type AmbientText = { text: string; label?: string };

// A panel read from a source that may not have answered yet: a feed's, or a
// card of the Media page's.
export const isRead = (p: AmbientPanel): p is Extract<AmbientPanel, { pending?: boolean }> => p.kind === "news" || p.kind === "media";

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
// The numbers' panel goes by NUMBERS_NAME, which is its heading too (#905:
// it had none, and was the one card that didn't say what it was).
export const NUMBERS_NAME = "At a glance";
export const panelName = (panel: AmbientPanel): string =>
  panel.kind === "comingUp" ? "Coming up" : panel.kind === "numbers" ? (panel.title ?? NUMBERS_NAME) : panel.title.trim() || (panel.kind === "news" ? "News" : "Note");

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
// A feed that hasn't answered yet is `pending`: its panel keeps its place
// and says it's being read, so nothing moves when it answers (#892). One
// that has answered with nothing to show (no entries, or `unread`) is
// drawn only where it stood while it was read, until the next turn (#903).
export type AmbientPanel =
  | { kind: "news"; id: string; title: string; items: AmbientHeadline[]; pending?: boolean; unread?: boolean }
  | { kind: "media"; id: string; title: string; type: MediaCardType; items: AmbientTitle[]; pending?: boolean; unread?: boolean }
  | { kind: "comingUp"; id: string }
  | { kind: "note"; id: string; title: string; content: string }
  // What's still to do on a to-do list (#1438).
  | { kind: "todo"; id: string; title: string; items: string[] }
  // An API card's texts (#1416), and how many more its list has.
  | { kind: "texts"; id: string; title: string; items: AmbientText[]; more?: number }
  | { kind: "sky"; id: string; title: string; parts: SkyPart[]; sky: SkyData }
  // `title`: its one card's own, where all of them are from it (#1491).
  | { kind: "numbers"; id: string; title?: string; items: AmbientNumber[] };

// An event of the week's: a calendar's, or an announcement that's on until
// it's taken down (#1224), which is never over. `detail` is what it is,
// where its name doesn't say: "S02E03", "digital release", "maintenance".
// `color` is the calendar page's for where it's from (--cal-1 …).
export type WeekEvent = CalendarEvent & { untilRemoved?: boolean; detail?: string; color?: number };

// The view's data, drawn by the server and read by components/Ambient.
export type AmbientData = {
  // The server's clock, for the first render; the view keeps its own after
  // that.
  now: number;
  // The weather, where the board shows it and it's on, with the server's
  // reading and forecast to start from.
  weather: boolean;
  initialForecast: AmbientForecast | null;
  // The status ring, where the board shows status and checks are on, and
  // the apps it's about where its status cards are about only some (#1227).
  status: boolean;
  statusApps?: string[];
  // The board's calendars' events from today on, or null when it has none
  // that can be read. `eventsUnsure` when one of several couldn't be, or
  // hasn't answered yet: the week may hold more than is known, so a quiet
  // one isn't said to be.
  events: WeekEvent[] | null;
  eventsUnsure?: boolean;
  // A calendar that has never answered is still being read (#892): the
  // week and Coming up keep their places and say so, where the week used
  // to look quiet and everything under it moved when the events came.
  // `eventsReading` is which, for them to say: "the calendar", or "one of
  // the calendars" where the others have answered.
  eventsPending?: boolean;
  eventsReading?: string;
  // What can't keep until morning, in the words of the board's own cards (a
  // power cut, #1419): said in red under the clock, as an app that's down is
  // by the ring, where its card's number waits for its turn.
  outages?: string[];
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
  // Status checks are on, so a favorite that's down can say so (#892).
  appStatus?: boolean;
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
const ended = (e: WeekEvent, now: number, tz: string) => !e.untilRemoved && eventOverAt(e, tz) <= now;

// The days an event is on, first and last: all day or a day long and more,
// every day it covers; a shorter one the day it starts, or today when it
// started earlier and is still on (a late film). An announcement that's on
// until it's taken down is on today, once it has begun.
function span(e: WeekEvent, tz: string, today: string): [string, string] {
  const first = eventDayKey(e, tz);
  if (e.untilRemoved) {
    const day = e.allDay || first < today ? today : first;
    return [day, day];
  }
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
  // or a longer one on its last day; "" for one that takes the day (all day,
  // or a day long and carried over).
  time: string;
  // What it is, where its name doesn't say (WeekEvent).
  detail?: string;
  // Its calendar's colour, for one that takes the day.
  color?: number;
};
export type AmbientDay = {
  iso: string;
  // "Today", else the weekday ("Wednesday"), and its short form for a
  // narrow column ("Today", "Tue"). The second day goes by its weekday as
  // the rest do (#905: it was "Tomorrow" in a row and "Sat" in a column, so
  // the same board said two things by how the tablet was turned).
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
export function ambientWeek(events: readonly WeekEvent[], now: number, tz: string, format: TimeFormat = "12h"): AmbientDay[] {
  const today = dayKeyAt(now, tz);
  const last = addDays(today, AMBIENT_DAYS - 1);
  const byDay = new Map<string, { e: WeekEvent; carried: boolean }[]>();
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
    // A short one carried from last night (a night shift) says when it ends,
    // as a longer one does on the day it's over by midnight: "All day" of a
    // notice that ends at 2 PM wasn't true.
    const whole = (x: { e: WeekEvent; carried: boolean }) =>
      x.e.allDay || (x.carried && (x.e.untilRemoved === true || (endOf(x.e) - x.e.start >= DAY_MS && dayKeyAt(endOf(x.e), tz) !== iso)));
    const when = (x: { e: WeekEvent; carried: boolean }) =>
      whole(x)
        ? ""
        : x.carried
          ? `until ${hourIn(endOf(x.e), tz, format)}`
          : // On the hour, the hour is enough: "9 AM".
            hourIn(x.e.start, tz, format);
    const list = (byDay.get(iso) ?? []).sort((a, b) => Number(whole(b)) - Number(whole(a)) || a.e.start - b.e.start);
    const at = isoInstant(iso);
    return {
      iso,
      label: i === 0 ? "Today" : WEEKDAY.format(at),
      short: i === 0 ? "Today" : WEEKDAY_SHORT.format(at),
      date: MONTH_DAY.format(at),
      dayOfMonth: at.getUTCDate(),
      events: list.slice(0, AMBIENT_DAY_EVENTS).map((x) => ({
        summary: x.e.summary.trim() || "(untitled)",
        time: when(x),
        ...(x.e.detail ? { detail: x.e.detail } : {}),
        ...(x.e.color && whole(x) ? { color: x.e.color } : {}),
      })),
      more: Math.max(0, list.length - AMBIENT_DAY_EVENTS),
    };
  });
}

// How a day of the week is set to fit: how many of its events it lists at a
// time (the rest take their turn, a page of them after another), and how
// many lines an event may run to: three to start with, and up to
// WEEK_LINES_MOST in a column with room under it (#922: five cut a long
// name short over a column a third empty). `full` once it has had to
// give something up: it takes no line more after that, however much room
// it's then said to have, so a line that was tried and didn't fit isn't
// tried again for ever.
export type DayFit = { listed: number; lines: number; full?: boolean };
export const WEEK_LINES_MOST = 8;

// How the week is set to fit its box (#892). `dense` is the ordinary print
// where the larger was on offer (a week with the stage to itself), `snug`
// its rows closer together. Once an event has gone to a page of its own
// (`paged`), what was given up before it is tried again, one thing at a
// time (`trial`, with what to go back to; `eased` is what has been).
type Ease = "print" | "room" | "lines";
export type WeekFit = { days: DayFit[]; dense: boolean; snug: boolean; paged?: boolean; eased?: Ease[]; trial?: { what: Ease; back: WeekFit } };

// Everything, for as many days: where it starts, and what's drawn wherever
// nothing can be measured.
export const weekAtMost = (days: number): WeekFit => ({ days: Array.from({ length: days }, () => ({ listed: AMBIENT_DAY_LISTED, lines: 3 })), dense: false, snug: false });

// What's seen of the week as drawn: each day's events, the days that run
// past the box, and for each day how many more lines there's room for under
// its events, where a name there is cut short. On a tablet on its side
// (`across`) each day is a column with a box of its own; upright, the days
// are rows that share one. `large` where the larger print is on offer.
export type WeekSeen = { counts: readonly number[]; over: readonly boolean[]; room?: readonly number[]; across: boolean; large: boolean };

// One step down for the days of a week that doesn't fit, or null when
// there's nothing left to give up.
//
// In columns each day gives up only what it must: an event's lines down to
// three (its time, which often takes the first, and two of its name), then
// events, which go to a page of their own, and the name's own lines last,
// since a name cut to one line of a narrow column says nothing
// ("Quarte…"). A day with room keeps its long name.
//
// In rows a line given up anywhere is room for all: every name's third and
// second lines first, then an event from whichever days list the most.
function tightenDays(fits: readonly DayFit[], seen: WeekSeen): DayFit[] | null {
  const listed = (d: number) => Math.min(fits[d].listed, seen.counts[d]);
  if (seen.across) {
    const next = fits.map((fit, d): DayFit => {
      if (!seen.over[d]) return fit;
      if (fit.lines > 3) return { ...fit, lines: fit.lines - 1, full: true };
      if (listed(d) > 1) return { ...fit, listed: listed(d) - 1, full: true };
      if (fit.lines > 1) return { ...fit, lines: fit.lines - 1, full: true };
      return fit;
    });
    return next.some((fit, d) => fit !== fits[d]) ? next : null;
  }
  const lines = Math.max(...fits.map((fit) => fit.lines));
  if (lines > 1) return fits.map((fit) => ({ ...fit, lines: Math.min(fit.lines, lines - 1) }));
  const most = Math.max(...fits.map((_, d) => listed(d)));
  if (most <= 1) return null;
  return fits.map((fit, d) => (listed(d) === most ? { ...fit, listed: most - 1 } : fit));
}

// The next thing to try back, of what was given up before the events were
// paged: the room between rows, a name's second line, then the larger
// print. In rows, not the larger print while names are down to a line:
// it would cut them shorter still. Null when each has had its try.
function easeWeek(fit: WeekFit, seen: WeekSeen): WeekFit | null {
  const tried = fit.eased ?? [];
  const tries: [Ease, WeekFit | null][] = [
    ["room", !seen.across && fit.snug ? { ...fit, snug: false } : null],
    ["lines", !seen.across && fit.days.some((d) => d.lines < 2) ? { ...fit, days: fit.days.map((d) => ({ ...d, lines: Math.max(d.lines, 2) })) } : null],
    ["print", seen.large && fit.dense && (seen.across || fit.days.every((d) => d.lines >= 2)) ? { ...fit, dense: false } : null],
  ];
  for (const [what, next] of tries) {
    if (next && !tried.includes(what)) return { ...next, trial: { what, back: fit } };
  }
  return null;
}

// How to draw the week next, from how it's set and what's seen of it, or
// null when it's settled. While it doesn't fit, it gives up what costs the
// reader least: the larger print first, then, in rows, the room between
// them, then lines and events (tightenDays). Paging frees a day's worth of
// room at a time, so what was given up before it is then tried back; and in
// a column with room under it, a name that's cut short takes a line more
// (#892: Sunday's long title stopped at two lines over an empty column).
//
// It settles whatever it's told, since what's seen is measured and a
// measure can be a pixel out: each thing is tried back once (`eased`), the
// larger print is given up for good only before anything else has been, and
// a day takes a line more only until it has had to give one up (`full`).
export function refitWeek(fit: WeekFit, seen: WeekSeen): WeekFit | null {
  const over = seen.over.some(Boolean);
  if (fit.trial) {
    // Kept if it fits, undone if not; either way it has had its try.
    const { what, back } = fit.trial;
    const settled: WeekFit = { ...(over ? back : fit), trial: undefined, eased: [...(back.eased ?? []), what] };
    return easeWeek(settled, seen) ?? settled;
  }
  if (over) {
    // The larger print goes first, and everything starts again in the
    // ordinary one. Not once the larger has been tried back and kept: what
    // runs over then is a line or an event more, which is what gives way.
    if (seen.large && !fit.dense && !(fit.eased ?? []).includes("print")) return { ...weekAtMost(fit.days.length), dense: true };
    if (!seen.across && !fit.snug) return { ...fit, snug: true };
    const days = tightenDays(fit.days, seen);
    // With nothing else left to give, the larger print that was kept.
    if (!days) return seen.large && !fit.dense ? { ...fit, dense: true } : null;
    const listed = (of: readonly DayFit[], d: number) => Math.min(of[d].listed, seen.counts[d]);
    return { ...fit, days, paged: fit.paged || days.some((_, d) => listed(days, d) < listed(fit.days, d)) };
  }
  if (fit.paged) {
    const eased = easeWeek(fit, seen);
    if (eased) return eased;
  }
  if (seen.across && seen.room) {
    // A line more for each event a day lists at a time, where there's room
    // for them all. Should it run past the box all the same, the line is
    // taken back and the day is full.
    const room = seen.room;
    const days = fit.days.map((day, d) =>
      !day.full && day.lines < WEEK_LINES_MOST && seen.counts[d] > 0 && room[d] >= Math.min(day.listed, seen.counts[d]) ? { ...day, lines: day.lines + 1 } : day
    );
    if (days.some((day, d) => day !== fit.days[d])) return { ...fit, days };
  }
  return null;
}

// "11 AM", "4:30 PM", in `tz`.
function hourIn(ms: number, tz: string, format: TimeFormat = "12h"): string {
  const time = normalizeIntlSpaces(formatInZone(new Date(ms), tz, timeOpts(format)));
  // "16:00" on a 24-hour clock: "16" isn't a time.
  return format === "24h" ? time : time.replace(":00", "");
}

export type ComingUp = {
  label: string;
  // Whole days from today: 0 today.
  days: number;
  // "Thu, Dec 17".
  date: string;
  // "digital release", say (WeekEvent).
  detail?: string;
};

// "Today", "Tomorrow", "In 12 days".
export const inDays = (days: number): string => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`);

// What's coming up: the board's countdowns still ahead, and its calendars'
// events past this week, soonest first. A countdown is a date to count down
// to, so it's here even inside the week, unless a calendar has it on the
// week already (#1224); past the week, one they share is here once. Past the
// most it holds, the countdowns stay: they were put on the board to be
// counted down to.
export function ambientComingUp(
  events: readonly WeekEvent[] | null,
  countdowns: readonly AmbientCountdown[],
  now: number,
  tz: string
): ComingUp[] {
  const today = dayKeyAt(now, tz);
  const items: ComingUp[] = [];
  const shown = (label: string, days: number) => (events ?? []).some((e) => e.allDay && e.summary.trim() === label && daysBetween(today, span(e, tz, today)[0]) === days);
  for (const c of countdowns) {
    if (!isCalendarDate(c.date) || !c.label.trim()) continue;
    const days = daysBetween(today, c.date.trim());
    if (days < AMBIENT_DAYS && shown(c.label.trim(), days)) continue;
    if (days >= 0) items.push({ label: c.label.trim(), days, date: SHORT_DAY.format(isoInstant(c.date.trim())) });
  }
  for (const e of events ?? []) {
    if (items.length >= AMBIENT_COMING_UP) break;
    if (ended(e, now, tz)) continue;
    const [day] = span(e, tz, today);
    const days = daysBetween(today, day);
    const label = e.summary.trim() || "(untitled)";
    if (days < AMBIENT_DAYS || items.some((i) => i.days === days && i.label === label)) continue;
    items.push({ label, days, date: SHORT_DAY.format(isoInstant(day)), ...(e.detail ? { detail: e.detail } : {}) });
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
// with the headline itself. What turned a tile red goes before either, and
// in red itself where the headline is a good number (#1138: "5 guests
// running" with "5 problems" in grey, and UniFi's devices down not said).
export function tileNumber(tile: {
  label: string;
  center: string;
  caption: string;
  alert?: boolean;
  calm?: boolean;
  lines: string[];
  arc?: string;
  counts?: string;
  wrong?: string;
  needs?: string;
  outages?: string[];
  low?: boolean;
}): AmbientNumber {
  // The headline in a line, plural or singular ("1 stream active" under
  // "1 streams").
  const heads = [tile.caption, tile.caption.replace(/s$/, "")].map((c) => `${tile.center} ${c}`);
  const opens = (line: string) => heads.some((h) => line === h || line.startsWith(`${h} `));
  const good = tile.alert && tile.calm;
  // Red on the board with nothing in it a visitor is told: said as that.
  const wrong = tile.alert ? (tile.wrong ?? (good ? (tile.needs ?? "Something needs fixing") : undefined)) : undefined;
  const detail = wrong ?? (tile.counts ? tile.counts.charAt(0).toUpperCase() + tile.counts.slice(1) : [...tile.lines, ...(tile.arc ? [tile.arc] : [])].find((line) => !tile.caption || !opens(line)));
  return {
    name: tile.label,
    value: tile.center,
    ...(tile.caption ? { unit: tile.caption } : {}),
    ...(detail ? { detail } : {}),
    // A calm alert's headline is the good number (#755): not red on the wall,
    // but for a battery's that's low (#1419).
    ...(tile.alert && (tile.low || !tile.calm) ? { tone: "critical" as const } : tile.low ? { tone: "warn" as const } : {}),
    ...(good ? { detailTone: "critical" as const } : {}),
    ...(tile.outages ? { outages: tile.outages } : {}),
  };
}

// How many rows of an API card become numbers.
const API_ROWS = 4;
// Longer than this, an API card's value is a text to read, and no number: as
// one it was cut at two lines, some five words (#1416). A day with its year and
// time is shorter.
const FIGURE_LETTERS = 24;
export const apiName = (title: string): string => title.trim() || "API";

// Which rows of an API card are texts. Its fields are each a thing of its own;
// a list is one, so where one of its values is a text, all of it is.
function textRows(view: Extract<ApiView, { rows: ApiRow[] }>): ApiRow[] {
  const texts = view.rows.filter((r) => r.value.length > FIGURE_LETTERS);
  return view.display === "list" && texts.length > 0 ? view.rows : texts;
}

// An API card's texts, for a panel of their own; null where it has none.
export function apiTexts({ view }: ApiResult): { items: AmbientText[]; more?: number } | null {
  if (!view) return null;
  if (view.display === "stat" || view.display === "gauge")
    return view.value.length > FIGURE_LETTERS ? { items: [{ text: [view.value, view.unit].filter(Boolean).join(" "), ...(view.label ? { label: view.label } : {}) }] } : null;
  const rows = textRows(view);
  if (rows.length === 0) return null;
  return { items: rows.map((r) => ({ text: r.value || "—", label: r.label })), ...(view.display === "list" && view.more ? { more: view.more } : {}) };
}
const UNREAD = { value: "!", detail: "Can't read it", tone: "warn" } as const;

// An API card's numbers, its texts aside (apiTexts): its stat or gauge; each
// row of its values; each item of a list that has values, or how many items a
// list of names holds. The first few rows, with how many more there are: four
// of nine looked like all of them (#1416).
export function apiNumbers(title: string, result: ApiResult): AmbientNumber[] {
  const name = apiName(title);
  const { view } = result;
  const short = (text: string) => clipText(text, SHORT_LETTERS);
  if (!view) return [{ name, ...UNREAD }];
  if (view.display === "stat" || view.display === "gauge") {
    if (view.value.length > FIGURE_LETTERS) return [];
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
    const names = view.rows.slice(0, 3).map((r) => short(r.label));
    return [{ name, value: String(view.rows.length + (view.more ?? 0)), detail: names.join(", ") + (view.rows.length > names.length ? "…" : "") }];
  }
  const texts = textRows(view);
  const figures = view.rows.filter((r) => !texts.includes(r));
  const over = figures.length - API_ROWS + ((texts.length === 0 && view.display === "list" && view.more) || 0);
  // One more has the room that saying so would take.
  const shown = over > 1 ? figures.slice(0, API_ROWS) : figures;
  return [...shown.map((r) => ({ name, value: r.value || "—", detail: short(r.label) })), ...(over > 1 ? [{ name, value: String(over), unit: "more" }] : [])];
}

// A card of sensors' (#1233): each with what it says, and when that's from
// while Home Assistant can't be read. With nothing known of any, the card says
// so once.
export function sensorNumbers(title: string, { rows, note }: SensorsView, clock: Clock): AmbientNumber[] {
  if (note && note.from === undefined) return [{ name: title.trim() || "Home Assistant", ...UNREAD }];
  const from = note?.from === undefined ? {} : { detail: `From ${saidWords({ at: note.from }, clock).value}` };
  return rows.map(({ name, says, tone }) => {
    const { value, unit, missing, also } = saidWords(says, clock);
    return {
      name,
      value,
      ...(unit ? { unit } : {}),
      ...(also ? { detail: also } : {}),
      ...from,
      ...(missing ? { missing } : tone ? { tone: tone === "down" ? ("critical" as const) : ("warn" as const) } : {}),
    };
  });
}

// A Needs a look card's number (#1490): how many integrations need one, and
// which, as its lines name them to a visitor. The apps that do are the ring's.
// None where a visitor is told of no integration.
export function attentionNumber(title: string, { lines, beyond, of }: Pick<AttentionIntegrations, "lines" | "beyond" | "of">): AmbientNumber[] {
  if (of === 0) return [];
  const name = title.trim() || "Needs a look";
  const count = lines.length + beyond;
  if (count === 0) return [{ name, value: "0", detail: of === 1 ? "The one integration is fine" : `All ${of} integrations are fine` }];
  return [{ name, value: String(count), unit: `of ${of}`, detail: lines.map((l) => l.name).join(", "), tone: lines.some((l) => l.level === "down") ? "critical" : "warn" }];
}

// The system stats' numbers: the CPU, the memory and each disk as a share
// in use, with how much that is of under the name; for the CPU, "in use"
// (#905: it alone said its card's title there, "This server", as if the
// memory and the disks beside it were some other machine's). Not its cores: a
// signed-out kiosk would be told the server's size, which no other public card
// says. The rest (#1234) each as itself: the load's last minute, and what comes
// in and goes out as two. The temperature is in the site's units, as the
// sensors' are.
export function statNumbers(title: string, stats: SystemStats | null, units: Units): AmbientNumber[] {
  const card = title.trim() || "System stats";
  if (!stats) return [{ name: card, ...UNREAD }];
  const share = (used: number, total: number) => String(Math.round((used / total) * 100));
  const of = (used: number, total: number) => `${formatBytes(used)} of ${formatBytes(total)}`;
  const out: AmbientNumber[] = [];
  if (stats.cpu) out.push({ name: "CPU", value: stats.cpu.percent.toFixed(0), unit: "%", detail: "in use" });
  if (stats.load) out.push({ name: "Load", value: stats.load.one.toFixed(2), detail: "over the last minute" });
  if (stats.temperature) out.push({ name: "CPU temperature", value: String(Math.round(temperatureIn(stats.temperature.celsius, "metric", units))), unit: units === "metric" ? "°C" : "°F" });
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
  if (stats.network) {
    const pace = stats.network;
    const [came, went] = "measuring" in pace ? [] : [pace.inPerSecond, pace.outPerSecond];
    for (const [name, each] of [["Network in", came], ["Network out", went]] as const) {
      // Its place kept until it's been measured.
      const [value, unit] = each === undefined ? ["…"] : formatSpeed(each).split(" ");
      out.push({ name, value, ...(unit ? { unit } : {}) });
    }
  }
  if (stats.uptime) {
    const { seconds } = stats.uptime;
    const [n, unit] = seconds >= 86_400 ? [seconds / 86_400, "day"] : seconds >= 3600 ? [seconds / 3600, "hour"] : [seconds / 60, "minute"];
    out.push({ name: "Uptime", value: String(Math.floor(n)), unit: `${unit}${Math.floor(n) === 1 ? "" : "s"}` });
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
  return evenly(count, Math.ceil(count / slots)).map((onPage) => evenly(onPage, Math.ceil(onPage / cols)));
}

// `total` shared over `over` as evenly as it comes, the larger shares first.
const evenly = (total: number, over: number): number[] => Array.from({ length: over }, (_, i) => Math.floor(total / over) + (i < total % over ? 1 : 0));

// A list in pages of at most `most`, as even as they come: where each page
// starts and ends. A day's events on the week, and the favorites in their
// row (#892): ten at four a page are 4, 3 and 3, not 4, 4 and 2. One page,
// empty, for nothing.
export function evenPages(count: number, most: number): [number, number][] {
  const sizes = count > 0 ? evenly(count, Math.ceil(count / Math.max(1, Math.floor(most)))) : [0];
  let from = 0;
  return sizes.map((size) => [from, (from += size)]);
}

// How wide a panel is to how tall, where the stage could lay them out more
// than one way: a card, not a tower or a strip.
const PANEL_SHAPE = 1.6;

// How many panels go across where the stage has room for several rows
// (#892: two panels on an upright tablet stood side by side as towers a
// third full, with room to lie one over the other at twice the width). Of
// the ways that take the fewest pages, the one whose panels come nearest
// that shape. `columns` and `rows` are the most that fit; `width`, `height`
// and `gap` are the stage's.
export function panelColumns(count: number, columns: number, rows: number, width: number, height: number, gap = 0): number {
  const most = Math.max(1, Math.floor(columns));
  if (count <= 0 || rows <= 1 || width <= 0 || height <= 0) return most;
  let best = most;
  let bestScore = Infinity;
  for (let across = most; across >= 1; across--) {
    const pages = panelPages(count, across, rows);
    const page = pages[0];
    const wide = (width - (page[0] - 1) * gap) / page[0];
    const tall = (height - (page.length - 1) * gap) / page.length;
    const score = pages.length * 1000 + Math.abs(Math.log(wide / tall / PANEL_SHAPE));
    // On a tie, the wider grid: what it was before.
    if (score < bestScore - 1e-9) {
      best = across;
      bestScore = score;
    }
  }
  return best;
}

// Where `count` items end each of `columns` columns, shared evenly, the
// first the fuller: 5 over 2 is [3, 5].
export function columnEnds(count: number, columns: number): number[] {
  const over = Math.min(count, columns);
  return Array.from({ length: over }, (_, i) => Math.floor(count / over) * (i + 1) + Math.min(i + 1, count % over));
}

// How many of a list's columns the first of its two groups could have, the
// best first: at least one for each, and the ones that leave the fullest
// column the least full. On a tie, the second group starts a page (of
// `onPage` columns), or else the first has the fewer.
export function groupColumns(first: number, second: number, columns: number, onPage = columns): number[] {
  const fullest = (n: number) => Math.max(Math.ceil(first / n), Math.ceil(second / (columns - n)));
  return Array.from({ length: Math.max(0, columns - 1) }, (_, i) => i + 1).sort(
    (a, b) => fullest(a) - fullest(b) || Number(a % onPage > 0) - Number(b % onPage > 0) || a - b
  );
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

