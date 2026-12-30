// The server's half of the calendar page (#839): everything it shows, read
// for this viewer and cut down to what the page draws.
//
// Who sees what follows each source's own rule, and no source widens
// another's:
//  - a calendar or a countdown, when it's on a board the viewer can open
//    (lib/nav.ts), as on the boards themselves;
//  - announcements and maintenance, everyone: the status page shows them to
//    all;
//  - holidays, the sun, the moon and the weather, everyone: they say nothing
//    about the site but its place, which the weather already names;
//  - what Sonarr and Radarr have coming, whoever the admin chose for the
//    integrations' media (#840's terms, and its one setting,
//    `settings.media`): nobody until it's turned on, then signed-in people
//    or everyone (lib/media-access.ts), from the Sonarrs and Radarrs picked
//    there, as a title, a time, and an episode's number and name or how
//    a film comes out, and no more (lib/services/arr-releases.ts).
//
// What a source is read with (a calendar's address and sign-in, an
// integration's address and key) stays here.
import { createHash } from "node:crypto";
import type { PublicConfig } from "./api-auth";
import { calendarSpot, getSiteConfig, type SiteConfig } from "./config";
import { ENV_CALENDAR_ID, asCalendar, readCalendarDetails } from "./calendar-fetch";
import { DAY_MS, dayKeyAt } from "./calendar";
import { isCalendarDate, isValidTimeZone } from "./datetime";
import { holidaysBetween } from "./holidays";
import { holidayCountryName } from "./holiday-countries";
import { canSeeMedia } from "./media-access";
import type { Access } from "./permissions";
import { mediaFeeds } from "./media";
import { nextMoonPhase } from "./moon";
import { activeCalendars, activeCountdowns } from "./nav";
import { boardName, type CalendarExtra } from "./schema";
import { weatherPlace } from "./schema/widgets";
import { getArrReleases, type ArrRelease } from "./services/arr-releases";
import { resolveIntegration } from "./services/resolve";
import { isOtherClock, placeZoneOf, sunAndMoon } from "./sky-load";
import { announcementState, STATUS_ANNOUNCEMENT_KIND_META } from "./status-announcements";
import { fetchForecast } from "./weather";
import { log, errorReason } from "./log";
import { ADMIN_VIEW, boardOpeners, type Viewing } from "./visibility";
import {
  FEED_COLORS,
  SOURCE_COLORS,
  addDays,
  type CalendarEntry,
  type CalendarPageData,
  type CalendarSource,
  type DayWeather,
} from "./calendar-page";

// The dates the page covers around today: last month to look back at, and
// the months ahead the views can page to.
export const PAGE_BACK_DAYS = 70;
export const PAGE_AHEAD_DAYS = 130;
// What the page carries at most: a busy shared calendar has thousands of
// events, and a pasted agenda in each one's notes.
export const MAX_PAGE_ENTRIES = 2000;
const MAX_NOTE = 1000;
// The calendars' notes, all told: handed out nearest today first, once the
// page is cut down to what it carries.
export const NOTES_BUDGET = 150_000;
// How long the page waits for each calendar, Sonarr and Radarr (#883's
// lesson, and #955's on the boards: one slow source held the whole page).
// Late, the page goes without it this once and its chip says so; the read
// carries on, and the page is drawn again to show it (CalendarPageView).
export const READ_WAIT_MS = 1_500;

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

async function within<T>(read: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

// Labels told apart by a number: "Family", "Family 2".
function unique(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return n === 1 ? l : `${l} ${n}`;
  });
}

// One kind's releases, and whether any of its integrations couldn't be
// read (it failed), or hadn't answered in time.
type Releases = { rows: ArrRelease[]; unread: boolean; late: boolean };

// The releases of the integrations picked, each kind's together: two
// Sonarrs' episodes are one list, and one both have is listed once. A kind
// with none picked is null.
async function readReleases(site: SiteConfig, now: number, waitMs: number): Promise<{ episodes: Releases | null; movies: Releases | null }> {
  // The ones the admin chose for the household's media that are still
  // there, switched on and set up (lib/media.ts); of those, the *arrs.
  const feeding = mediaFeeds(site.settings.media, site.integrations).filter((i) => i.type === "sonarr" || i.type === "radarr");
  const read = await Promise.all(
    feeding.map(async (i) => {
      const cfg = resolveIntegration(i);
      // Null when it couldn't be read, undefined when it was late: either
      // way not an answer of nothing coming.
      const rows = await within(
        getArrReleases(i.type as "sonarr" | "radarr", { url: cfg.url, apiKey: cfg.apiKey }, now).catch((e: unknown) => {
          log.warn(`the calendar couldn't read an integration's releases: ${errorReason(e)}`);
          return null;
        }),
        waitMs
      );
      return { type: i.type, rows };
    })
  );
  const of = (type: string): Releases | null => {
    const mine = read.filter((r) => r.type === type);
    if (mine.length === 0) return null;
    const rows: ArrRelease[] = [];
    const listed = new Map<string, number>();
    for (const r of mine.flatMap((feed) => feed.rows ?? []).sort((a, b) => a.at - b.at)) {
      // Two Sonarrs can disagree about a title or an air time. As on Media,
      // keep the first airing and the fuller description for a numbered
      // episode; a day or more apart, one has moved, and both are kept.
      const key = r.episode === undefined ? `${r.series ?? r.title}|${r.detail}|${r.at}` : `${r.series}|${r.season}|${r.episode}`;
      const at = listed.get(key);
      const prior = at === undefined ? undefined : rows[at];
      if (at === undefined || !prior || r.at - prior.at >= DAY_MS) listed.set(key, rows.push(r) - 1);
      else if (r.detail.length > prior.detail.length) rows[at] = { ...prior, detail: r.detail };
    }
    return { rows, unread: mine.some((r) => r.rows === null), late: mine.some((r) => r.rows === undefined) };
  };
  return { episodes: of("sonarr"), movies: of("radarr") };
}

// An entry before it's given its id and its source.
type EntryRow = Omit<CalendarEntry, "id" | "source">;

// The sources CtrlCenter has itself, as their chips name them.
const BUILT_IN_LABELS = { holidays: "Holidays", notices: "Announcements", countdowns: "Countdowns", episodes: "Episodes", movies: "Films" };
const builtIn = (kind: CalendarExtra): CalendarSource => ({ id: kind, kind, label: BUILT_IN_LABELS[kind], color: SOURCE_COLORS[kind] });

// The site's country's public holidays.
function holidayRows(settings: SiteConfig["settings"], from: string, to: string): EntryRow[] {
  const country = settings.calendarPage.holidays;
  return holidaysBetween(country, from, to).map((h) => ({ title: h.name, start: utc(h.date), allDay: true, detail: `Public holiday, ${holidayCountryName(country)}` }));
}

// Announcements and maintenance, by their windows. One with no start that's
// up now is on today, the reader's, as it's on every page's banner or the status page
// until it's taken down. One with a start and no end (or an end before
// it) is on from its start until it's taken down, as the status page has
// it, unless that page counts it over: a maintenance window holding apps
// whose end is broken (lib/status-announcements.ts).
function noticeRows(settings: SiteConfig["settings"], now: number, today: string, inRange: (start: number, end?: number) => boolean, toMs: number): EntryRow[] {
  const notices: EntryRow[] = [];
  for (const a of settings.statusAnnouncements) {
    const start = Date.parse(a.startsAt);
    const parsedEnd = Date.parse(a.endsAt);
    const kind = STATUS_ANNOUNCEMENT_KIND_META[a.kind].label;
    const text = { title: a.title.trim() || kind, detail: kind, ...(a.body.trim() ? { notes: cut(a.body.trim(), MAX_NOTE), markdown: true } : {}) };
    if (Number.isFinite(start)) {
      const end = Number.isFinite(parsedEnd) && parsedEnd > start ? parsedEnd : undefined;
      const untilRemoved = end === undefined && announcementState(a, now) !== "expired";
      // One on until it's taken down is on today, however long ago it began.
      if (untilRemoved ? start <= toMs : inRange(start, end)) notices.push({ ...text, start, ...(end === undefined ? {} : { end }), allDay: false, ...(untilRemoved ? { untilRemoved } : {}) });
    } else if (announcementState(a, now) === "active") {
      notices.push({ ...text, start: utc(today), allDay: true, untilRemoved: true });
    }
  }
  return notices;
}

// The countdowns on the boards this viewer can open, on their dates. The
// same date on two cards is one date.
function countdownRows(site: SiteConfig, viewer: Viewing | null, from: string, to: string): EntryRow[] {
  const seen = new Set<string>();
  return activeCountdowns(site, viewer)
    .flatMap((w) => w.items)
    .filter((item) => isCalendarDate(item.date) && item.date >= from && item.date <= to)
    .map((item) => ({ title: item.label.trim() || "Countdown", start: utc(item.date), allDay: true }))
    .filter((e) => !seen.has(`${e.title}|${e.start}`) && seen.add(`${e.title}|${e.start}`));
}

// How far ahead a calendar's card and a kiosk's week look for what's beside
// the calendar's own events: past a month, a quiet calendar was a list of
// far-off holidays.
export const EXTRAS_AHEAD_DAYS = 30;
// Episodes come by the week: further off, a busy Sonarr's would be most of a
// kiosk's Coming up.
const EPISODES_AHEAD_DAYS = 7;

// A film that comes out two ways on a day, once: "In cinemas, digital
// release".
function onceADay(rows: readonly ArrRelease[]): ArrRelease[] {
  const byDay = new Map<string, ArrRelease>();
  for (const r of rows) {
    const key = `${r.title}|${r.at}`;
    const had = byDay.get(key);
    byDay.set(key, had ? { ...had, detail: [had.detail, r.detail.toLowerCase()].filter(Boolean).join(", ") } : r);
  }
  return [...byDay.values()];
}

// Each episode with a number for its show, by which a day's are joined into
// one: the reader's clock decides which share a day. The numbers are the
// page's own, so no service's identifiers leave the server.
function episodeRows(rows: readonly ArrRelease[]): EntryRow[] {
  const shows = new Map<string, number>();
  return rows.map((r) => {
    const key = r.series ?? r.title;
    if (!shows.has(key)) shows.set(key, shows.size);
    return { ...releaseRow(r), show: shows.get(key), season: r.season, episode: r.episode };
  });
}
const releaseRow = (r: ArrRelease): EntryRow => ({ title: r.title, start: r.at, allDay: r.allDay, ...(r.detail ? { detail: r.detail } : {}) });

// What the page shows beside its calendars, for a calendar's card on a
// board and a kiosk's week (#1224): the kinds the card is set to, from
// today on, each to the people the page shows it to and nobody else.
// Without an announcement's words, which the page's details have.
export async function readCalendarExtras(
  kinds: readonly CalendarExtra[],
  { viewer, access }: { viewer: Viewing | null; access: Access },
  now: number,
  // `backDays` and `aheadDays`: from how long before today and to how long
  // after, for a month that shows all its days. A day before at the least: a
  // reader's zone can be behind the site's.
  opts: { waitMs?: number; backDays?: number; aheadDays?: number } = {}
): Promise<{ sources: CalendarSource[]; entries: CalendarEntry[] }> {
  const sources: CalendarSource[] = [];
  const entries: CalendarEntry[] = [];
  if (kinds.length === 0) return { sources, entries };
  const site = await getSiteConfig();
  const { settings } = site;
  const today = dayKeyAt(now, isValidTimeZone(settings.timezone) ? settings.timezone : "UTC");
  const from = addDays(today, -(opts.backDays ?? 1));
  const to = addDays(today, opts.aheadDays ?? EXTRAS_AHEAD_DAYS);
  const [fromMs, toMs] = [utc(from), utc(to) + DAY_MS];
  const inRange = (start: number, end?: number) => (end ?? start) >= fromMs && start <= toMs;
  const add = (source: CalendarSource, rows: EntryRow[]) => {
    if (rows.length === 0 && !source.unread && !source.late) return;
    sources.push(source);
    rows.forEach((row, i) => {
      const entry: CalendarEntry = { id: `${source.id}${i}`, source: source.id, ...row };
      delete entry.notes;
      delete entry.markdown;
      entries.push(entry);
    });
  };
  if (kinds.includes("holidays")) add(builtIn("holidays"), holidayRows(settings, from, to));
  if (kinds.includes("notices")) add(builtIn("notices"), noticeRows(settings, now, today, inRange, toMs));
  // Said in words there, where the page has its chip.
  if (kinds.includes("countdowns")) add(builtIn("countdowns"), countdownRows(site, viewer, from, to).map((row) => ({ ...row, detail: "Countdown" })));
  const arrs = (["episodes", "movies"] as const).filter((k) => kinds.includes(k));
  if (arrs.length > 0 && canSeeMedia(settings.media, access)) {
    const releases = await readReleases(site, now, opts.waitMs ?? READ_WAIT_MS);
    for (const kind of arrs) {
      const read = releases[kind];
      if (!read) continue;
      const until = kind === "episodes" && opts.aheadDays === undefined ? utc(addDays(today, EPISODES_AHEAD_DAYS + 1)) : toMs;
      const due = (r: ArrRelease) => inRange(r.at) && r.at <= until;
      add(
        { ...builtIn(kind), ...(read.unread ? { unread: true } : read.late ? { late: true } : {}) },
        kind === "movies" ? onceADay(read.rows).filter(due).map(releaseRow) : episodeRows(read.rows.filter(due))
      );
    }
  }
  return { sources, entries };
}

// One read for each address: the same calendar on two boards, or as an
// agenda card and a month card, is one calendar on the page.
function calendarsByAddress(site: SiteConfig, viewer: Viewing | null): Map<string, ReturnType<typeof activeCalendars>> {
  const byAddress = new Map<string, ReturnType<typeof activeCalendars>>();
  for (const c of activeCalendars(site, viewer)) {
    const key = JSON.stringify([c.url.trim(), c.username, c.password]);
    byAddress.set(key, [...(byAddress.get(key) ?? []), c]);
  }
  return byAddress;
}

// Any account at all, in no group: it sees what every member does.
const ANY_MEMBER: Viewing = { account: { id: "", groups: [] }, isAdmin: false };

// The colour each of this viewer's calendars has, by its address: the same
// for everyone who sees it (#1243), and nothing in it to say there are others.
// Those everyone sees take the colours in turn, then those every member sees,
// so nobody's page skips one. One for a few people or for admins would leave
// a gap where the others' are, so it has one of the colours left, in an order
// of its own that's worked out from its address, so adding another later leaves
// it be, though taking one away may not. With all eight taken, the
// rest have whichever is least used on the page they're on: that alone can
// differ from one person to another, as two of one colour on a short list
// would say there's a longer one.
function colorsByAddress(site: SiteConfig, viewer: Viewing | null): Map<string, number> {
  const colors = new Map<string, number>();
  for (const who of [null, ANY_MEMBER]) {
    for (const key of calendarsByAddress(site, who).keys()) if (!colors.has(key)) colors.set(key, FEED_COLORS[colors.size % FEED_COLORS.length]);
  }
  const ownOrder = (key: string) => {
    // Not its password: a new one is no new calendar.
    const address = JSON.stringify((JSON.parse(key) as unknown[]).slice(0, 2));
    const rank = new Map(FEED_COLORS.map((c) => [c, createHash("sha256").update(`${c}\0${address}`).digest("hex")]));
    return [...FEED_COLORS].sort((a, b) => (rank.get(a)! < rank.get(b)! ? -1 : 1));
  };
  const left = new Set(FEED_COLORS);
  for (const c of colors.values()) left.delete(c);
  for (const key of calendarsByAddress(site, ADMIN_VIEW).keys()) {
    const color = colors.has(key) ? undefined : ownOrder(key).find((c) => left.has(c));
    if (color === undefined) continue;
    colors.set(key, color);
    left.delete(color);
  }
  const theirs = [...calendarsByAddress(site, viewer).keys()];
  const used = theirs.flatMap((key) => colors.get(key) ?? []);
  for (const key of theirs) {
    if (colors.has(key)) continue;
    const times = (c: number) => used.filter((u) => u === c).length;
    const color = ownOrder(key).reduce((best, c) => (times(c) < times(best) ? c : best));
    colors.set(key, color);
    used.push(color);
  }
  return new Map(theirs.map((key) => [key, colors.get(key)!]));
}

// The same by its card's id, for the card to have it too: every one was the
// first's blue (#1248).
export async function calendarColors(viewer: Viewing | null): Promise<Map<string, number>> {
  const site = await getSiteConfig();
  const colors = colorsByAddress(site, viewer);
  return new Map([...calendarsByAddress(site, viewer)].flatMap(([key, group]) => group.map((c) => [c.id, colors.get(key)!] as const)));
}

export async function loadCalendarPage(
  pub: Pick<PublicConfig, "viewer" | "access">,
  now: number,
  opts: { waitMs?: number } = {}
): Promise<CalendarPageData> {
  const { viewer, access } = pub;
  // The full config: each calendar's credentials go into its fetch, and the
  // integrations and what feeds the page are the admin's alone.
  const site = await getSiteConfig();
  const { settings } = site;
  const siteZone = isValidTimeZone(settings.timezone) ? settings.timezone : "UTC";
  const today = dayKeyAt(now, siteZone);
  const from = addDays(today, -PAGE_BACK_DAYS);
  const to = addDays(today, PAGE_AHEAD_DAYS);
  // A day's slack either side: a reader's zone can be most of a day from
  // the site's.
  const fromMs = utc(from) - DAY_MS;
  const toMs = utc(to) + 2 * DAY_MS;
  const inRange = (start: number, end?: number) => (end ?? start) >= fromMs && start <= toMs;

  const byAddress = calendarsByAddress(site, viewer);
  const feeds = [...byAddress.values()];
  const feedColors = [...colorsByAddress(site, viewer).values()];
  const { weather } = settings;

  const [reads, releases, forecast] = await Promise.all([
    Promise.all(
      feeds.map((group) => {
        // Read as the calendar 2.x had when it's one of them: only its read
        // is given the environment's password (CTRLCENTER_CALDAV_PASS), and
        // the others share its address and sign-in.
        const c = group.find((w) => w.id === ENV_CALENDAR_ID) ?? group[0];
        // Null when it can't be read, undefined when it's late.
        const read = asCalendar(c.id, () => readCalendarDetails(c.url, fromMs, toMs, { username: c.username, password: c.password })).catch(() => null);
        return within(read, opts.waitMs ?? READ_WAIT_MS);
      })
    ),
    // Off, or not this viewer's to see: nothing is asked of the services.
    canSeeMedia(settings.media, access) ? readReleases(site, now, opts.waitMs ?? READ_WAIT_MS) : { episodes: null, movies: null },
    // The same forecast the weather page reads, so the two share its cache.
    weather.enabled ? fetchForecast(weather.latitude, weather.longitude, weather.units) : null,
  ]);

  const sources: CalendarSource[] = [];
  const entries: CalendarEntry[] = [];
  const add = (source: string, tag: string, rows: Omit<CalendarEntry, "id" | "source">[]) => {
    rows.forEach((row, i) => entries.push({ id: `${tag}${i}`, source, ...row }));
  };

  // Public holidays, first: a day's name leads what's on it.
  const country = settings.calendarPage.holidays;
  const holidays = holidayRows(settings, from, to);
  if (holidays.length > 0) {
    sources.push(builtIn("holidays"));
    add("holidays", "h", holidays);
  }

  // The calendars. One names itself in its settings, or by what its feed
  // calls itself, unless that's an address (Google names a person's own
  // calendar by their email); else it's "Calendar", told from the next by a
  // number.
  const feedLabels = unique(
    feeds.map((widgets, i) => {
      const named = widgets.map((w) => w.name?.trim() ?? "").find(Boolean);
      const own = reads[i]?.name ?? "";
      return named || (own && !own.includes("@") ? own : "") || "Calendar";
    })
  );
  // Each event's notes, by its entry's id, for later: see NOTES_BUDGET.
  const feedNotes = new Map<string, string>();
  feeds.forEach(([c], i) => {
    const id = `feed:${c.id}`;
    const read = reads[i];
    sources.push({ id, kind: "feed", label: feedLabels[i], color: feedColors[i], ...(read === null ? { unread: true } : read === undefined ? { late: true } : {}) });
    add(
      id,
      `f${i}-`,
      (read?.events ?? []).map((e, n) => {
        if (e.description) feedNotes.set(`f${i}-${n}`, e.description);
        return {
          title: e.summary,
          start: e.start,
          ...(e.end === undefined ? {} : { end: e.end }),
          allDay: e.allDay,
          ...(e.location ? { where: e.location } : {}),
        };
      })
    );
  });

  const notices = noticeRows(settings, now, today, inRange, toMs);
  if (notices.length > 0) {
    sources.push(builtIn("notices"));
    add("notices", "n", notices);
  }

  // Countdowns, on their dates.
  const dates = countdownRows(site, viewer, from, to);
  if (dates.length > 0) {
    sources.push(builtIn("countdowns"));
    add("countdowns", "c", dates);
  }

  // What Sonarr and Radarr have coming.
  // One that couldn't be read, or hadn't answered, is marked so, as a
  // calendar is.
  const unread = (r: Releases) => (r.unread ? { unread: true } : r.late ? { late: true } : {});
  if (releases.episodes) {
    sources.push({ id: "episodes", kind: "episodes", label: "Episodes", color: SOURCE_COLORS.episodes, ...unread(releases.episodes) });
    add("episodes", "e", episodeRows(releases.episodes.rows.filter((r) => inRange(r.at))));
  }
  if (releases.movies) {
    sources.push({ id: "movies", kind: "movies", label: "Films", color: SOURCE_COLORS.movies, ...unread(releases.movies) });
    add("movies", "m", onceADay(releases.movies.rows).filter((r) => inRange(r.at)).map(releaseRow));
  }

  // The sun and the moon on each date, at the site's place, by its clock:
  // the one the header names a moon's day by.
  const placeZone = placeZoneOf(siteZone, forecast?.timeZone);
  const { sun, moon } = sunAndMoon(from, to, weather, placeZone);

  const days: Record<string, DayWeather> = {};
  for (const d of forecast?.daily ?? []) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.date)) days[d.date] = { code: d.code, max: d.max, min: d.min, precip: d.precipProbabilityMax };
  }

  // Nearest now first, one under way counting as now: when there are more
  // than the page carries, what's cut is the far end of either side, and
  // the calendars' notes go first to what's on today and soon, not to the
  // weeks behind.
  const away = (e: CalendarEntry) => (e.start > now ? e.start - now : e.untilRemoved ? 0 : Math.max(0, now - (e.end ?? e.start)));
  const kept = [...entries].sort((a, b) => away(a) - away(b)).slice(0, MAX_PAGE_ENTRIES);
  let notesLeft = NOTES_BUDGET;
  for (const e of kept) {
    const said = feedNotes.get(e.id);
    if (!said) continue;
    const notes = cut(said, MAX_NOTE);
    if (notes.length > notesLeft) continue;
    e.notes = notes;
    notesLeft -= notes.length;
  }

  return {
    now,
    from,
    to,
    placeZone,
    otherClock: placeZone !== forecast?.timeZone && isOtherClock(placeZone, weather.longitude, Number(from.slice(0, 4))),
    place: weatherPlace(weather),
    southern: weather.latitude < 0,
    sources,
    entries: kept.sort((a, b) => a.start - b.start),
    sun,
    moon,
    nextMoons: { full: nextMoonPhase(now, 2), new: nextMoonPhase(now, 0) },
    weather: forecast
      ? {
          units: weather.units,
          now: { temperature: forecast.current.temperature, code: forecast.current.code, isDay: forecast.current.isDay },
          days,
        }
      : null,
    holidaysFor: holidays.length > 0 ? holidayCountryName(country) : "",
    hasFeed: feeds.length > 0,
    // An admin with no calendar adds one here, onto a board they choose:
    // each board, with who can open it, and the one it would go on unasked.
    ...(viewer?.isAdmin && feeds.length === 0
      ? {
          addTo: {
            boards: site.boards.map((b) => ({ id: b.id, name: boardName(b), who: boardOpeners(b) })),
            chosen: calendarSpot(site)?.board.id ?? "",
          },
        }
      : {}),
  };
}
