// The server's half of a kiosk's ambient view (#649, #847): what the board
// shows, read for the view. Only the parts it shows are fetched: the
// forecast, its calendars from today to well past this week, its feeds, the
// Media page's cards, and the numbers of its integration tiles, API cards and system stats.
//
// A kiosk is a visitor's view, whoever is signed in. `widgets` are the rows
// a visitor gets (lib/board-rows.ts) and the numbers come through the
// board's own loaders, read as a visitor: the view carries what the board
// would, and no more. What a widget is fetched with (a calendar's address,
// feed URLs, an API card's request) stays here.
//
// Each source has a deadline (#883), so the clock never waits for one: the
// page is drawn with what has answered, and the kiosk asks again soon for
// what hadn't.

import { log, errorReason } from "../log";
import { asCalendar, readCalendarRange } from "../calendar-fetch";
import { getCalendarAuth, getFigureApps, getSiteConfig } from "../config";
import { cardShownTo } from "../visibility";
import { WIDGET_LABELS } from "../layout";
import { readMediaCard, type MediaRow } from "../media";
import type { Access } from "../permissions";
import { isMediaCard, mediaCardAudiences, mediaCardShownTo, type MediaCardType } from "../media-access";
import { RELEASE_WORDS, SOURCE_COLORS, addDays, cardDetail, isRelease, type CalendarEntry } from "../calendar-page";
import { EXTRAS_AHEAD_DAYS, calendarColors, readCalendarExtras } from "../calendar-page-load";
import { fetchFeeds } from "../feed";
import { skyShown, skyTitle } from "../sky";
import { readSky } from "../sky-load";
import { fetchForecast } from "../weather";
import { DAY_MS, dayKeyAt } from "../calendar";
import { isCalendarDate, isValidTimeZone, zoneName } from "../datetime";
import { appMatches } from "../groups";
import { globalSingleton } from "../singleton";
import { TODO_TITLE } from "../todo";
import { readTodoList } from "../todo-lists";
import {
  AMBIENT_CLOCKS,
  COMING_UP_ID,
  NUMBERS_ID,
  ambientParts,
  apiName,
  apiNumbers,
  apiTexts,
  attentionNumber,
  sensorNumbers,
  statNumbers,
  tileNumber,
  type AmbientCountdown,
  type AmbientData,
  type AmbientParts,
  type WeekEvent,
  type AmbientNumber,
  type AmbientPanel,
} from "../ambient";
import type { LayoutWidget } from "../layout";
import { CALENDAR_EXTRAS, boardApps, feedUrls, monitoredApps, type AppItem, type InstanceOf, type Settings, type WidgetInstance } from "../schema";
import { attentionIntegrations, attentionLines, readForAttention } from "./attention";
import { loadApiViews, loadIntegrationTiles, loadSensorViews, loadSystemStats, statusAppsOf } from "./load";

// How far ahead the calendars are read: this week, and what's coming up past
// it.
const AHEAD_MS = 60 * DAY_MS;
// What the page carries at most: a busy shared calendar has thousands.
const MAX_EVENTS = 300;

// How long a source may take before the page goes without it (#883): a slow
// API card held the whole kiosk, the clock included, for six seconds, and a
// slow calendar for twelve. One on the same network answers well inside it.
export const SOURCE_DEADLINE_MS = 1_000;

// Each source's read still going, and what it last answered. On globalThis,
// as the caches are: module state forks per route bundle (lib/singleton.ts).
type Slot = { run?: Promise<void>; last?: { value: unknown } };
const slots = globalSingleton("__ctrlcenterAmbientSources", () => new Map<string, Slot>());
// Well past any board's widgets. Beyond it, what's kept of sources nothing
// is reading (a widget since edited or removed) is let go.
const MAX_SLOTS = 500;

// A source read against the deadline. `answer` is what it said: now, or the
// last time when it's `late` now, so a calendar that has answered before
// stays on the page while it's slow, and one that failed still says so.
// Undefined when it never has. A late read isn't dropped: it goes on, the
// next render joins it in place of starting another, and its answer is
// there for the render after.
async function inTime<T>(key: string, read: () => Promise<T>, ms: number): Promise<{ late: boolean; answer?: { value: T } }> {
  let slot = slots.get(key);
  if (!slot) {
    if (slots.size >= MAX_SLOTS) {
      for (const [k, s] of slots) if (!s.run) slots.delete(k);
    }
    slot = {};
    slots.set(key, slot);
  }
  const mine = slot;
  mine.run ??= Promise.resolve()
    .then(read)
    .then(
      (value) => {
        mine.last = { value };
      },
      // The readers answer null where they fail. One that throws leaves the
      // last answer standing, or, with none, counts as a failure, so it's
      // said rather than waited on for ever.
      (e: unknown) => {
        log.warn(`the ambient view couldn't read a source: ${errorReason(e)}`);
        mine.last ??= { value: null };
      }
    )
    .finally(() => {
      mine.run = undefined;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = await Promise.race([
    mine.run.then(() => false),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), ms);
    }),
  ]);
  clearTimeout(timer);
  return { late, answer: mine.last as { value: T } | undefined };
}

// Which of the board's calendars can't be read, or are still being read, by
// the names on their cards: "Bins", "Bins and Family" (#1248), as many as
// `named`. By how many where one has none, or there are more: "the calendar",
// or "one of the calendars" where the rest have answered (#903: with one of
// two late, the week listed the other's events over "Reading the calendar…").
function calendarWords(which: readonly { name?: string }[], of: number, named: number): string | null {
  const names = which.map((c) => c.name?.trim() ?? "");
  if (names.length === 0) return null;
  if (names.length <= named && names.every(Boolean)) {
    const each = [...new Set(names)];
    return each.length < 2 ? each[0] : `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
  }
  if (names.length === of) return of === 1 ? "the calendar" : "the calendars";
  return names.length === 1 ? "one of the calendars" : `${names.length} of the calendars`;
}

// The Media page's cards on the board (#1202), as a visitor gets them: none
// that aren't for everyone, whatever rows it's given. The page's cache holds
// each source's last answer and joins a read still going, as a slot above
// does, so each is asked with the view's deadline and says which are late.
const MEDIA_WORDS: Record<MediaCardType, string> = { mediaAdded: "what was added lately", mediaEpisodes: "this week's episodes", mediaFilms: "the films coming" };
async function readMedia(types: readonly MediaCardType[], access: Access, deadlineMs: number): Promise<Map<MediaCardType, MediaRow | null>> {
  if (types.length === 0) return new Map();
  const { settings, integrations } = await getSiteConfig();
  const audiences = mediaCardAudiences(settings.media, integrations);
  const shown = [...new Set(types)].filter((t) => mediaCardShownTo(audiences[t], access));
  const read = async (t: MediaCardType) =>
    [t, await readMediaCard(t, settings.media, integrations, { zone: settings.timezone, waitMs: deadlineMs }).catch(() => null)] as const;
  return new Map(await Promise.all(shown.map(read)));
}

// What a calendar's card shows beside its calendar (#1224) as an event of
// the week's. With what it is, where its name alone doesn't say: from across
// a room, "Paper Harbour" was an appointment. A holiday's does, and a
// countdown's. It follows the name after a comma, so in small letters.
const weekEvent = (e: CalendarEntry): WeekEvent => {
  const detail = isRelease(e) || e.source === "notices" ? cardDetail(e)?.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()) : undefined;
  const color = SOURCE_COLORS[e.source as keyof typeof SOURCE_COLORS];
  return { summary: e.title, start: e.start, allDay: e.allDay, color, ...(e.end === undefined ? {} : { end: e.end }), ...(e.untilRemoved ? { untilRemoved: true } : {}), ...(detail ? { detail } : {}) };
};

// Theirs in turn, a show's episodes that air together as one: "Shōgun, 3
// episodes".
function weekEvents(entries: readonly CalendarEntry[]): WeekEvent[] {
  const airings = new Map<string, number>();
  const airing = (e: CalendarEntry) => `${e.start}|${e.title}`;
  const episodes = entries.filter((e) => e.source === "episodes");
  for (const e of episodes) airings.set(airing(e), (airings.get(airing(e)) ?? 0) + 1);
  return entries.map((e) => {
    const together = e.source === "episodes" ? airings.get(airing(e))! : 1;
    return together > 1 ? { ...weekEvent(e), detail: `${together} episodes` } : weekEvent(e);
  });
}

// The apps the favorites may be where they stand in for the board's apps
// cards: those cards' apps. Null where the board has the favorites row, or
// neither.
function standInIds(parts: AmbientParts, instances: readonly WidgetInstance[], apps: readonly AppItem[]): string[] | null {
  if (!parts.favorites || !parts.standIn) return null;
  const cards = instances.filter((w): w is InstanceOf<"apps"> => w.type === "apps" && parts.standIn!.includes(w.id));
  return apps.filter((a) => cards.some((w) => appMatches(a, w.filter))).map((a) => a.id);
}

// The apps a board's ambient view offers to pin, before any this person
// hid (components/ambient/Favorites.tsx, offeredApps): the board's own
// with its favorites row, those of its apps cards where the favorites
// stand in for them, none with neither. For the board to say how to pin
// one, on a tablet with none of them pinned (WallScreen, #819).
export function ambientOffered(rows: Parameters<typeof ambientParts>[0], instances: readonly WidgetInstance[], apps: readonly AppItem[]): string[] {
  const parts = ambientParts(rows);
  if (!parts.favorites) return [];
  const among = standInIds(parts, instances, apps);
  return boardApps([...apps])
    .filter((a) => among === null || among.includes(a.id))
    .map((a) => a.id);
}

export async function loadAmbient({
  settings,
  widgets,
  instances,
  apps,
  statusEnabled,
  access,
  now,
  deadlineMs = SOURCE_DEADLINE_MS,
}: {
  settings: Settings;
  // The board's rows a visitor sees, and the widgets behind them.
  widgets: LayoutWidget[];
  instances: WidgetInstance[];
  // The apps a visitor sees.
  apps: AppItem[];
  statusEnabled: boolean;
  // What a visitor may see (#1183).
  access: Access;
  now: Date;
  // How long each source has to answer.
  deadlineMs?: number;
}): Promise<AmbientData> {
  const parts = ambientParts(widgets);
  const t = now.getTime();
  const byId = new Map(instances.map((i) => [i.id, i]));
  const of = <T extends WidgetInstance["type"]>(type: T, ids: string[]): InstanceOf<T>[] =>
    ids.map((id) => byId.get(id)).filter((w): w is InstanceOf<T> => w?.type === type);
  const weather = parts.weather && settings.weather.enabled;
  // The clock of the site's place, for its sun's times (#1229), is the
  // forecast's; holidays alone don't need it.
  const skies = of("sky", widgets.flatMap((row) => (row.hidden ? [] : [row.id])));

  // A calendar or a feed on the board with no address yet is none, but for
  // what a calendar's card shows beside its events, which needs none (#1294).
  const calendarCards = of("calendar", parts.calendars);
  const calendars = calendarCards.filter((c) => c.url.trim() !== "");
  const feeds = of("feed", parts.feeds).filter((f) => feedUrls(f).length > 0);
  // Never the admin's view: a kiosk shows what a visitor sees.
  const asVisitor = { settings, instances, widgets, isAdmin: false, access, now };

  // The widgets that become numbers, each read through the board's own
  // loader for its kind, on its own, so one that's slow holds up no other.
  type Numbered = InstanceOf<"systemStats"> | InstanceOf<"integration"> | InstanceOf<"sensors"> | InstanceOf<"api"> | InstanceOf<"attention">;
  const isNumbered = (w: WidgetInstance): w is Numbered => ["systemStats", "integration", "sensors", "api", "attention"].includes(w.type);
  const numbered = widgets.flatMap((row) => {
    const w = row.hidden ? undefined : byId.get(row.id);
    return w && isNumbered(w) ? [{ row, w }] : [];
  });
  // An API card's texts come with its numbers, in a panel of their own.
  type Numbers = { items: AmbientNumber[]; texts?: AmbientPanel };
  const readNumbers = async (row: LayoutWidget, w: Numbered): Promise<Numbers> => {
    if (w.type !== "api") return { items: await readFigures(row, w) };
    const view = (await loadApiViews({ ...asVisitor, widgets: [row] })).apiViews?.[w.id];
    if (!view) return { items: [] };
    const texts = apiTexts(view);
    return { items: apiNumbers(w.title, view), ...(texts ? { texts: { kind: "texts", id: w.id, title: apiName(w.title), ...texts } } : {}) };
  };
  const readFigures = async (row: LayoutWidget, w: Exclude<Numbered, InstanceOf<"api">>): Promise<AmbientNumber[]> => {
    const alone = { ...asVisitor, widgets: [row] };
    if (w.type === "systemStats") return statNumbers(w.title, (await loadSystemStats(alone)).systemStats[w.id] ?? null, settings.weather.units);
    if (w.type === "attention") {
      if (!cardShownTo(w, access.who)) return [];
      const site = await getSiteConfig();
      const mine = new Set(apps.map((a) => a.id));
      const { integrations, byApp } = attentionIntegrations(site, null, access, (await getFigureApps()).apps.filter((a) => mine.has(a.id)));
      const entries = await Promise.all(integrations.map((i) => readForAttention(i, site.integrations, access)));
      return attentionNumber(w.title, attentionLines(entries, { access, now: t, timeZone: settings.timezone || "UTC", byApp }));
    }
    if (w.type === "sensors") {
      const view = (await loadSensorViews(alone))[w.id];
      return view ? sensorNumbers(w.title, view, { now: t, timeZone: settings.timezone || "UTC", timeFormat: settings.timeFormat, units: settings.weather.units }) : [];
    }
    const tile = (await loadIntegrationTiles(alone)).integrationTiles?.[w.id];
    return tile ? [tileNumber(tile)] : [];
  };

  // A source by what it's read with, so an edited widget is read afresh.
  const keyOf = (w: WidgetInstance) => `${w.type}|${JSON.stringify(w)}`;
  // And by what a visitor may see of it: a tile kept from before an admin
  // took something out of Everyone's set would still say it.
  const sees = [...access.can].join();
  const { latitude, longitude, units } = settings.weather;
  const mediaTypes = widgets.flatMap((row) => (!row.hidden && isMediaCard(row.type) ? [row.type] : []));
  // What the board's calendars show beside their own, together: once each.
  const kinds = CALENDAR_EXTRAS.filter((k) => calendarCards.some((c) => c.sources.includes(k)));
  const [forecastRead, calendarReads, feedReads, numberReads, media, extras] = await Promise.all([
    // The same forecast the weather page reads, so the two share its cache.
    weather || (settings.weather.enabled && skies.some((s) => s.parts.some((p) => p !== "holidays"))) ? inTime(`forecast|${latitude}|${longitude}|${units}`, () => fetchForecast(latitude, longitude, units), deadlineMs) : null,
    Promise.all(
      calendars.map((cal) =>
        inTime(
          keyOf(cal),
          async () => {
            const auth = await getCalendarAuth(cal.id);
            // From a day back, so an event on since yesterday is still read.
            return asCalendar(cal.id, () => readCalendarRange(cal.url, t - DAY_MS, t + AHEAD_MS, auth));
          },
          deadlineMs
        )
      )
    ),
    // Each headline with its feed's name, a single feed's too (#883).
    Promise.all(feeds.map((f) => inTime(keyOf(f), () => fetchFeeds(feedUrls(f), f.count, { sources: "always" }), deadlineMs))),
    Promise.all(numbered.map(({ row, w }) => inTime(`${keyOf(w)}|${sees}`, () => readNumbers(row, w), deadlineMs))),
    readMedia(mediaTypes, access, deadlineMs),
    readCalendarExtras(kinds, { viewer: null, access }, t, { waitMs: deadlineMs }).catch(() => ({ sources: [], entries: [] })),
  ]);
  // What a source answered; one that's late is asked for again soon.
  let late = [...media.values()].some((row) => row?.late) || extras.sources.some((s) => s.late);
  const said = <T>(read: { late: boolean; answer?: { value: T } }): { value: T } | undefined => {
    late ||= read.late;
    return read.answer;
  };
  const forecast = forecastRead ? (said(forecastRead)?.value ?? null) : null;
  const lists = calendarReads.map(said);
  const news = feedReads.map(said);
  const numbersOf = new Map(numbered.map(({ w }, i) => [w.id, said(numberReads[i])?.value ?? { items: [] }]));
  // Two cards of one say it once.
  const outages = [...new Set([...numbersOf.values()].flatMap((n) => n.items).flatMap((n) => n.outages ?? []))];

  // The board's calendars as one, an event two of them share listed once.
  // One that hasn't answered yet is neither read nor unreadable.
  const colors = calendars.length > 0 ? await calendarColors(null).catch(() => new Map<string, number>()) : new Map<string, number>();
  const read = lists.flatMap((l, i) => (l?.value ? [l.value.map((e): WeekEvent => ({ ...e, color: colors.get(calendars[i].id) }))] : []));
  const seen = new Set<string>();
  const events: WeekEvent[] = [];
  for (const e of [...read.flat(), ...weekEvents(extras.entries)].sort((a, b) => a.start - b.start)) {
    const key = `${e.start}|${e.allDay}|${e.summary}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // What the view draws of it, and nothing else it came with.
    events.push({ summary: e.summary, start: e.start, allDay: e.allDay, ...(e.end === undefined ? {} : { end: e.end }), ...(e.untilRemoved ? { untilRemoved: true } : {}), ...(e.detail ? { detail: e.detail } : {}), ...(e.color ? { color: e.color } : {}) });
    if (events.length >= MAX_EVENTS) break;
  }
  const troubles: string[] = [];
  // A line of the screen's own holds a few names (#1476: four that couldn't be
  // read were "4 of the calendars"); a day's column in the week, two.
  const unread = calendarWords(calendars.filter((_, i) => lists[i]?.value === null), calendars.length, 5);
  if (unread) troubles.push(`Can't read ${unread}`);
  for (const s of extras.sources) if (s.unread && RELEASE_WORDS[s.id]) troubles.push(`Can't read ${RELEASE_WORDS[s.id]}`);
  const reading = calendarWords(calendars.filter((_, i) => lists[i] === undefined), calendars.length, 2);

  const countdowns: AmbientCountdown[] = of("countdown", parts.countdowns).flatMap((c) => c.items.map(({ label, date }) => ({ label, date })));
  const clocks = of("worldClocks", parts.worldClocks)
    .flatMap((w) => w.items)
    .filter((i) => isValidTimeZone(i.timeZone.trim()))
    .slice(0, AMBIENT_CLOCKS)
    .map((i) => ({ label: i.label.trim() || zoneName(i.timeZone.trim()), timeZone: i.timeZone.trim() }));

  // The panels, in the board's order: a feed's headlines, a note, what's
  // coming up where the first calendar or countdown sits, and the numbers
  // together where the first of them sits.
  const panels: AmbientPanel[] = [];
  let numbers: Extract<AmbientPanel, { kind: "numbers" }> | null = null;
  let comingUp = false;
  for (const row of widgets) {
    const w = row.hidden ? undefined : byId.get(row.id);
    if (!w) continue;
    if (w.type === "feed") {
      const at = feeds.indexOf(w);
      if (at < 0) continue;
      // Not yet answered: its panel keeps its place and says it's being
      // read (#892: it came later, and everything beside it moved), with
      // no word about whether it can be.
      const answer = news[at];
      if (!answer) {
        panels.push({ kind: "news", id: w.id, title: w.title.trim() || "News", items: [], pending: true });
        continue;
      }
      const feed = answer.value;
      const title = w.title.trim() || feed?.title.trim() || "";
      if (!feed) troubles.push(`Can't read ${title || "the news"}`);
      // One that can't be read, or that answers with no entries (which
      // isn't one that can't be read, #883), has nothing to show: no box is
      // empty, so the view draws it only where it stood while the feed was
      // being read, until the next turn (#903: its neighbours moved the
      // moment it answered).
      panels.push({
        kind: "news",
        id: w.id,
        title: title || "News",
        items: (feed?.items ?? []).map((i) => ({ title: i.title, at: i.publishedAt, ...(i.source ? { source: i.source } : {}) })),
        ...(feed ? {} : { unread: true }),
      });
    } else if (isMediaCard(w.type)) {
      const got = media.get(w.type);
      if (got === undefined) continue;
      const base = { kind: "media", id: w.id, title: WIDGET_LABELS[w.type], type: w.type } as const;
      // As a feed's, above: its place while it's read, and its trouble said.
      if (got?.late && got.cards.length === 0) {
        panels.push({ ...base, items: [], pending: true });
        continue;
      }
      // Nor is one left out without a word when all it has left to show is
      // that a source is down: its last week's episodes, by now all past.
      const unread = !got || got.unread || (got.cards.length === 0 && got.notes.length > 0);
      if (unread) troubles.push(`Can't read ${MEDIA_WORDS[w.type]}`);
      // Nor one of several that's down, which the board's card says under its
      // titles (#1246). One that's only slow is asked for again soon.
      else if (got.partly && !got.late) troubles.push(`Can't read some of ${MEDIA_WORDS[w.type]}`);
      panels.push({
        ...base,
        items: (got?.cards ?? []).map(({ key, name, year, detail, at, allDay, release, on }) => ({
          key,
          name,
          year,
          detail,
          at,
          ...(allDay ? { allDay } : {}),
          ...(release ? { release } : {}),
          ...(on ? { on } : {}),
        })),
        ...(unread ? { unread: true } : {}),
      });
    } else if (w.type === "sky") {
      const sky = readSky(settings, t, forecast?.timeZone);
      // Its holidays aren't said twice: a calendar that shows them has them
      // on the week and in Coming up, while the next is near enough for it.
      const has = skyShown(sky, w.parts);
      const today = dayKeyAt(t, sky.placeZone);
      const said = kinds.includes("holidays") && sky.holidays.some((h) => h.date >= today && h.date <= addDays(today, EXTRAS_AHEAD_DAYS));
      const shown = said && has.length > 1 ? has.filter((p) => p !== "holidays") : has;
      if (shown.length > 0) panels.push({ kind: "sky", id: w.id, title: w.title.trim() || skyTitle(shown), parts: shown, sky });
    } else if (w.type === "notes") {
      if (w.content.trim() !== "") panels.push({ kind: "note", id: w.id, title: w.title.trim(), content: w.content });
    } else if (w.type === "todo") {
      const list = await readTodoList(w.id).catch(() => null);
      const items = (list?.items ?? []).filter((i) => !i.done).map((i) => i.text);
      if (!list) troubles.push("Can't read the to-do list");
      else if (items.length > 0) panels.push({ kind: "todo", id: w.id, title: w.title.trim() || TODO_TITLE, items });
    } else if (w.type === "calendar" || w.type === "countdown") {
      const any = w.type === "calendar" ? calendars.includes(w) || (w.sources.length > 0 && extras.entries.length > 0) : w.items.some((i) => isCalendarDate(i.date));
      if (any && !comingUp) panels.push({ kind: "comingUp", id: COMING_UP_ID });
      comingUp ||= any;
    } else if (isNumbered(w)) {
      const { items, texts }: Numbers = numbersOf.get(w.id) ?? { items: [] };
      if (texts) panels.push(texts);
      if (items.length === 0) continue;
      if (!numbers) {
        // One card of several is called what it is on the board; a card that's
        // one number has its title over that.
        const title = w.type === "sensors" && items.length > 1 ? w.title.trim() : "";
        numbers = { kind: "numbers", id: NUMBERS_ID, ...(title ? { title } : {}), items: [] };
        panels.push(numbers);
      } else delete numbers.title;
      numbers.items.push(...items.map(({ outages: _said, ...n }) => (void _said, n)));
    }
  }

  // Where favorites stand in for the board's apps cards, only the apps
  // those cards show are offered.
  const favoriteIds = standInIds(parts, instances, apps);
  // A favorite can say it's down only where one of the apps it could be is
  // checked: else the page would poll status for nothing it can show (#903).
  const markable =
    parts.favorites && statusEnabled && monitoredApps(boardApps(apps)).some((a) => favoriteIds === null || favoriteIds.includes(a.id));

  // The ring is about what the board's status cards are (#1227): the apps
  // of any of them, or every one.
  const checked = monitoredApps(apps);
  const onCards = parts.statusCards && new Set(Object.values(statusAppsOf(of("status", parts.statusCards), apps)).flat());
  const statusApps = onCards && onCards.size < checked.length ? checked.filter((a) => onCards.has(a.id)).map((a) => a.id) : null;

  return {
    now: t,
    weather,
    initialForecast: forecast && weather
      ? {
          current: { temperature: forecast.current.temperature, humidity: forecast.current.humidity, code: forecast.current.code, isDay: forecast.current.isDay },
          daily: forecast.daily.map(({ date, code, max, min, precipProbabilityMax }) => ({ date, code, max, min, precipProbabilityMax })),
        }
      : null,
    status: parts.status && statusEnabled && statusApps?.length !== 0,
    ...(statusApps ? { statusApps } : {}),
    events: read.length > 0 || events.length > 0 ? events : null,
    ...((read.length > 0 || events.length > 0) && (read.length < lists.length || extras.sources.some((s) => s.unread || s.late)) ? { eventsUnsure: true } : {}),
    // One that has never answered is still being read.
    ...(reading ? { eventsPending: true, eventsReading: reading } : {}),
    ...(outages.length > 0 ? { outages } : {}),
    // Once each: two untitled feeds that fail both say "Can't read the news".
    troubles: [...new Set(troubles)],
    ...(late ? { late: true } : {}),
    countdowns,
    clocks,
    panels,
    favorites: parts.favorites,
    ...(markable ? { appStatus: true } : {}),
    ...(favoriteIds ? { favoriteIds } : {}),
  };
}
