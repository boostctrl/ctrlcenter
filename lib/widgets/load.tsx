// Server-side: build the home page's widget data (#285). Most of it comes
// straight from the config; the widgets that fetch at request time have a
// loader each, keyed by the widget that owns the data and run concurrently,
// so a slow upstream only costs its own time, not the sum. Each fetch is
// independently time-boxed and degrades to null/[] on failure, so one
// unresponsive service can never hang the render — the page loads and that
// widget simply degrades or fills in client-side. Widgets are instances since
// 3.0 (#297): a loader works through every instance of its type.
//
// A calendar, a feed, a media card or an integration's tile that hasn't
// answered within BOARD_WAIT_MS doesn't hold the board (#955, #1171): the page is drawn with
// its card saying it's loading, and the card streams in when the source
// answers.
import { Suspense, type CSSProperties, type ReactNode } from "react";
import CalendarWidget from "@/components/CalendarWidget";
import AttentionWidget from "@/components/widgets/AttentionWidget";
import SensorsWidget from "@/components/widgets/SensorsWidget";
import FeedWidget from "@/components/widgets/FeedWidget";
import EmbedWidget from "@/components/widgets/EmbedLater";
import IntegrationCard, { IntegrationPending } from "@/components/widgets/IntegrationCard";
import { Loading } from "@/components/kit/states";
import MediaWidget, { MediaWidgetOff } from "@/components/widgets/MediaWidget";
import SectionTitle from "@/components/SectionTitle";
import { asCalendar, lastReadFailed, readCalendar, readCalendarRange } from "../calendar-fetch";
import { CARD_CALENDAR, FEED_COLORS, LATER_LISTED, aheadRows, entryOver, entrySpan, eventEntries, listPicks, weekPicks, type CalendarEntry, type CalendarSource } from "../calendar-page";
import { calendarColors, readCalendarExtras } from "../calendar-page-load";
import { buildMonthGrid, dayKeyAt } from "../calendar";
import { fetchFeeds, knownFeedTitle } from "../feed";
import { pictureSrc } from "../feed-picture";
import { storyPage } from "../story";
import { cardForecast, fetchForecast, fetchWeather } from "../weather";
import { readSky } from "../sky-load";
import { collectSystemStats, statsShown, type SystemStats } from "../system-stats";
import { greetingFor, hourIn, shortDate } from "../datetime";
import { getCalendarAuth, getFigureApps, getSiteConfig } from "../config";
import { channelFacts } from "../channel-health";
import { attentionIntegrations, attentionLines, readForAttention } from "./attention";
import type { AttentionIntegrations } from "./attention-shape";
import { integrationTiles, tileShownTo, viewFor, type IntegrationTile } from "./integration-tiles";
import { homeAssistantOf, readSensors, sensorsView, sensorsWaiting, type SensorsView } from "./sensors";
import { loadAppFigures } from "./app-figures";
import type { Access } from "../permissions";
import { integrationLabels } from "../services/ids";
import { readTodoList } from "../todo-lists";
import { embedOrigin, embedVersion } from "../embed";
import { askEmbed } from "../embed-ask";
import { getApiView, type ApiResult } from "../api-widget";
import { hasSomeOf } from "../board-rows";
import { appMatches, statusMatches } from "../groups";
import {
  feedUrls,
  monitoredApps,
  newInstance,
  type AppItem,
  type BookmarkItem,
  type InstanceOf,
  type Settings,
  type Group,
  type WidgetInstance,
} from "../schema";
import { WIDGET_LABELS, type LayoutWidget } from "../layout";
import { readMediaCard, type MediaRow } from "../media";
import { MEDIA_CARD_TYPES, mediaCardAudiences, mediaCardShownTo, type MediaCardType } from "../media-access";
import type { HomeData } from "./data";
import { cardNames, shownFirst } from "./labels";
import { publicApp, publicBookmark, publicInstance, withoutNames } from "./public";
import { within } from "../within";
import { isValidTimeZone } from "../datetime";
import type { MonitorEntry } from "../monitor";
import { cardShownTo, type Viewing } from "../visibility";

const DAY = 86_400_000;

type LoadContext = {
  settings: Settings;
  // The widget instances on show, as stored but for the schema secrets
  // (readPublicConfig redacts those): the loaders fetch with the addresses
  // and paths here. What reaches the page is cut down per type (#380).
  instances: WidgetInstance[];
  apps: AppItem[];
  bookmarks: BookmarkItem[];
  // The groups apps and bookmarks belong to (#299).
  groups: Group[];
  // The resolved arrangement, so a loader can skip work for a hidden widget.
  widgets: LayoutWidget[];
  // The admin previews every widget in the editor, hidden ones included.
  isAdmin: boolean;
  // What whoever's looking may see (#1183): an integration tile, what's on
  // it, the Media page's cards, and the pages a card's heading links to.
  access: Access;
  // The account looking, for what goes by the boards it can open (a
  // calendar's countdowns, #1224); without it, nobody's.
  viewer?: Viewing | null;
  // This site's address, as whoever's looking has it: whether a page lets it
  // frame it goes by that (#1439).
  origin?: string;
  now: Date;
};

// `tileNames`: the integration's name on each tile, by the card's id.
type Loaded = Partial<HomeData> & { tileNames?: Record<string, string> };
type Loader = (ctx: LoadContext) => Promise<Loaded>;

// How long the board waits for a calendar or a feed before it's drawn
// without it (#955). One on the same network answers well inside it; a slow
// one held every widget on the page, four seconds and more.
export const BOARD_WAIT_MS = 1_000;

// `read`'s answer, if it comes within `ms`. Late, it goes on, for the card
// to stream in with.
export { within };

// A late card, streamed into its place when its source answers (#955).
async function Arrives<T>({ read, children }: { read: Promise<T>; children: (value: T) => ReactNode }) {
  return <>{children(await read)}</>;
}

// Its place meanwhile: the card's heading, as the board will show it, and
// what says it's coming, about as tall as the card will be: the board
// packs its cards by their heights, and a short one moved the cards around
// it when the real one came. `mid` and `wide` where it's another height
// with room for more beside it, or to spread. Not role="status": every card on a slow board would speak at once.
function Pending({ title, showTitle, height, mid = height, wide = mid }: { title: string; showTitle: boolean; height: string; mid?: string; wide?: string }) {
  return (
    <section aria-busy="true">
      {showTitle && <SectionTitle>{title}</SectionTitle>}
      <div className="glass-card @container p-6">
        <div className="min-h-[calc(var(--narrow)-3rem)] @sm:min-h-[calc(var(--mid)-3rem)] @2xl:min-h-[calc(var(--wide)-3rem)]" style={{ "--narrow": height, "--mid": mid, "--wide": wide } as CSSProperties}>
          <Loading live={false} />
        </div>
      </div>
    </section>
  );
}

// Whether a late card has its heading, from the layout, for its place and
// for it. The board hides one too (registry.tsx's serverCard).
const showsTitle = (ctx: Pick<LoadContext, "widgets">, id: string) => !ctx.widgets.some((w) => w.id === id && w.hideLabel);

// The instances of `type` worth loading: shown on the board, or (for the admin
// previewing the editor) placed at all; and never one that's for others
// (#1235), whoever it's handed to.
function shownOf<T extends WidgetInstance["type"]>(
  ctx: Pick<LoadContext, "instances" | "widgets" | "isAdmin" | "access">,
  type: T
): InstanceOf<T>[] {
  const visible = new Set(
    ctx.widgets.filter((w) => w.type === type && (ctx.isAdmin || !w.hidden)).map((w) => w.id)
  );
  return ctx.instances.filter((i): i is InstanceOf<T> => i.type === type && visible.has(i.id) && cardShownTo(i, ctx.access.who));
}

// What a calendar shows beside its own as it's made: one with no address, no
// name and these alone hasn't been set up (#1294), where one for the holidays
// has been.
const UNSET_SOURCES = newInstance("calendar", "calendar").sources.join();

// The most of a calendar's coming events its card is made from.
const CARD_EVENTS = 150;
// What a card is sent: the next seven days whole, a day more for a reader's
// zone, and past them as many as it lists, whatever else is coming: its own
// aren't cut short by a month of films.
function cardEntries(entries: CalendarEntry[], now: number, count: number): CalendarEntry[] {
  const soon = entries.filter((e) => e.start < now + 8 * DAY);
  const after = entries.slice(soon.length);
  const own = after.filter((e) => e.source === CARD_CALENDAR).slice(0, Math.max(count, LATER_LISTED));
  return [...soon.slice(0, CARD_EVENTS), ...after.filter((e) => e.source !== CARD_CALENDAR || own.includes(e)).slice(0, CARD_EVENTS)];
}

// What a card has room for, as it's drawn from two thirds of the board's
// width or under it, in the site's zone: so what it shows beside its own
// events isn't on the next calendar's card as well.
const WIDE_SPAN = 16;
function cardShows(entries: CalendarEntry[], sources: CalendarSource[], now: number, zone: string, count: number, span: number): CalendarEntry[] {
  if (span < WIDE_SPAN) return listPicks(aheadRows(entries, now, zone), count, dayKeyAt(now, zone)).rows.map((r) => r.entry);
  const { days, later } = weekPicks(entries, sources, now, zone);
  return [...days.flatMap((d) => d.picks), ...later.map((r) => r.entry)];
}

const LOADERS: Loader[] = [
  // The month view needs every event across the current month grid (a range),
  // the agenda the next upcoming. A ~40-day window either side of now covers
  // the current month plus its leading/trailing neighbour days in any zone.
  // One fetch per calendar widget; the credentials come from the server-only
  // accessor, since the public config has them redacted.
  async (ctx) => {
    const t = ctx.now.getTime();
    const zone = isValidTimeZone(ctx.settings.timezone) ? ctx.settings.timezone : "UTC";
    const nodes: Record<string, ReactNode> = {};
    const unanswered: string[] = [];
    const place = (id: string) => ctx.widgets.findIndex((w) => w.id === id);
    // One with no address yet has no events of its own, and is there while
    // what it shows beside them has something (#1294): holidays and
    // announcements need no address. Not when a calendar with one on the
    // board shows all of it too: the stock card, never set up, would have a
    // second "Upcoming" there, and take the holidays from the first. One
    // that's set to show something more, and has it, has what those had no
    // room for too: a holiday was on neither.
    const addressed = (cal: InstanceOf<"calendar">) => cal.url.trim() !== "";
    const onShow = shownOf(ctx, "calendar");
    const theirs = new Set(onShow.filter((cal) => addressed(cal) && !ctx.widgets[place(cal.id)].hidden).flatMap((cal) => cal.sources));
    const calendars = onShow
      .filter((cal) => addressed(cal) || cal.sources.some((s) => !theirs.has(s)))
      .sort((a, b) => Number(addressed(b)) - Number(addressed(a)) || place(a.id) - place(b.id));
    // Each in the calendar page's colour for it.
    const colors = calendars.length > 0 ? await calendarColors(ctx.viewer ?? null).catch(() => new Map<string, number>()) : new Map<string, number>();
    const answers = await Promise.all(
      calendars.map(async (cal) => {
        const month = cal.homeView === "month";
        const own = (async () => {
          if (!addressed(cal)) return [];
          const auth = await getCalendarAuth(cal.id);
          // null: the calendar couldn't be read, which the card says (#954).
          return asCalendar(cal.id, () => (month ? readCalendarRange(cal.url, t - 40 * DAY, t + 40 * DAY, auth) : readCalendar(cal.url, CARD_EVENTS, auth)));
        })().catch(() => null);
        // What it shows beside the calendar's own (#1224), to the people
        // the calendar page shows it to. Its slow ones are left for the
        // next drawing, which says so: they don't hold the calendar.
        const beside = readCalendarExtras(cal.sources, { viewer: ctx.viewer ?? null, access: ctx.access }, t, { waitMs: BOARD_WAIT_MS * 0.8, ...(month ? { backDays: 40, aheadDays: 40 } : {}) }).catch(() => ({
          sources: [],
          entries: [],
        }));
        const read = Promise.all([own, beside]);
        const answer = await within(read, BOARD_WAIT_MS);
        // One set to hide when empty stays hidden while it's slow, as it may
        // have nothing to show (#955), but not from the admin when it couldn't
        // be read the last time (#1322).
        const hides = answer.late && (cal.hideWhenEmpty || !addressed(cal)) && !(ctx.isAdmin && addressed(cal) && (await asCalendar(cal.id, async () => lastReadFailed(cal.url, await getCalendarAuth(cal.id)))));
        return { read, answer, hides };
      })
    );
    // In the board's order: each thing beside a calendar's own is listed once
    // on it, on the first card with room, so Christmas isn't there three times
    // over for three people's calendars, nor on none of them behind a busy
    // one. Those with an address come first, wherever they are. A month only
    // marks days, so it has them all, and what it or a late one with an
    // address has is left to it.
    const listed = new Set<string>();
    const left = new Set<string>();
    // A show's episodes on a day are one thing, joined or not.
    const keyOf = (e: CalendarEntry) => (e.show === undefined ? `${e.source}|${e.start}|${e.title}|${e.detail ?? ""}` : `${e.source}|${dayKeyAt(e.start, zone)}|${e.title}`);
    calendars.forEach((cal, i) => {
      const { read, answer, hides } = answers[i];
      const month = cal.homeView === "month";
      if (addressed(cal) && (month || answer.late) && !ctx.widgets[place(cal.id)].hidden) for (const s of cal.sources) left.add(s);
      const title = cal.name?.trim() ?? "";
      const made = ([events, extras]: Awaited<typeof read>) => {
        const beside = month ? extras.entries : extras.entries.filter((e) => !listed.has(keyOf(e)) && (addressed(cal) || !left.has(e.source)));
        const all = [...eventEntries(events ?? [], CARD_CALENDAR), ...beside].sort((a, b) => a.start - b.start);
        const source: CalendarSource = { id: CARD_CALENDAR, kind: "feed", label: title || "Calendar", color: colors.get(cal.id) ?? FEED_COLORS[0] };
        return { unreadable: events === null, sources: [source, ...extras.sources], entries: month ? all : cardEntries(all, t, cal.count) };
      };
      const card = (value: ReturnType<typeof made>, showTitle?: boolean) => (
        <CalendarWidget
          {...value}
          title={title}
          named={title !== "" && addressed(cal)}
          setUp={ctx.isAdmin && !addressed(cal) && title === "" && cal.sources.join() === UNSET_SOURCES ? `/admin/boards?edit=${encodeURIComponent(cal.id)}` : undefined}
          now={t}
          enabled
          pageOpen={ctx.access.can.has("calendarPage")}
          view={cal.homeView}
          count={cal.count}
          // A late one has its place already.
          hideWhenEmpty={cal.hideWhenEmpty && showTitle === undefined}
          {...(showTitle === undefined ? {} : { showTitle })}
        />
      );
      if (answer.late) {
        if (hides) return void unanswered.push(cal.id);
        const showTitle = showsTitle(ctx, cal.id);
        // A month's rows are as tall as its days are wide, up to 3.5rem.
        const weeks = month ? buildMonthGrid(t, zone, 0, ctx.settings.weekStart).weeks.length : 0;
        const monthHeight = (day: number) => `${7 + weeks * day + (weeks - 1) * 0.25}rem`;
        nodes[cal.id] = (
          <Suspense
            fallback={
              // Its heading as CalendarWidget's, and its height: an
              // agenda's rows, a week side by side, or a month.
              <Pending
                title={title || (month ? "Calendar" : "Upcoming")}
                showTitle={showTitle}
                height={month ? monthHeight(2.5) : `${3 + cal.count * 3.4}rem`}
                mid={month ? monthHeight(3.5) : undefined}
                wide={month ? undefined : "14rem"}
              />
            }
          >
            <Arrives read={read}>{(value) => card(made(value), showTitle)}</Arrives>
          </Suspense>
        );
        return;
      }
      const value = made(answer.value);
      // Rendered only when the widget will actually show (CalendarWidget's
      // own guards), so its layout cell isn't left empty when it won't.
      // What's beside its own counts within the week, and not once it's
      // over: a holiday a month off, or a month ago in a month's view,
      // would never let it hide. One that can't be read isn't known to be
      // empty: the admin, who can put it right, is told (#1322).
      const counts = (e: CalendarEntry) => e.source === CARD_CALENDAR || (e.start < t + 7 * DAY && !entryOver(e, t, zone));
      if (cal.hideWhenEmpty && !value.entries.some(counts) && !(ctx.isAdmin && value.unreadable)) return;
      // With no address, one has nothing but these: not a holiday that's past,
      // in the days read behind for other zones and for a month's view.
      const thisMonth = dayKeyAt(t, zone).slice(0, 7);
      const drawn = (e: CalendarEntry) => {
        if (!month) return !entryOver(e, t, zone);
        const [first, last] = entrySpan(e, zone, t).map((day) => day.slice(0, 7));
        return first <= thisMonth && thisMonth <= last;
      };
      const own = (source: string) => !theirs.has(source as (typeof cal.sources)[number]);
      if (!addressed(cal) && !value.entries.some((e) => own(e.source) && drawn(e)) && !value.sources.some((s) => own(s.id) && (s.unread || s.late))) return;
      nodes[cal.id] = card(value);
      const row = ctx.widgets[place(cal.id)];
      if (month || row.hidden) return;
      for (const e of cardShows(value.entries, value.sources, t, zone, cal.count, row.span)) if (e.source !== CARD_CALENDAR) listed.add(keyOf(e));
    });
    return { nodes, ...(ctx.isAdmin && unanswered.length > 0 ? { unanswered } : {}) };
  },

  // One rendered card per active feed widget (enabled with at least one URL);
  // one render can fan out to every active card, MAX_FEED_URLS fetches each.
  // A save holds the list to MAX_FEED_CARDS, but the stored list may hold
  // more after the 3.0 upgrade of a hand-edited 2.x file (#426, #438), and
  // every stored card renders — the cap bounds what can be added, not what
  // one render fetches.
  async (ctx) => {
    const nodes: Record<string, ReactNode> = {};
    await Promise.all(
      shownOf(ctx, "feed").map(async (feed) => {
        const urls = feedUrls(feed);
        if (urls.length === 0) return;
        const read = fetchFeeds(urls, feed.count).catch(() => null);
        const inReading = feed.reading !== "hidden" && ctx.access.can.has("readingPage");
        const card = (value: Awaited<typeof read>, showTitle?: boolean) => (
          <FeedWidget
            feed={value}
            readingCard={inReading ? feed.id : null}
            titleOverride={feed.title}
            showSummaries={feed.summaries}
            pictureOf={feed.pictures ? (image) => pictureSrc(feed.id, image) : undefined}
            pageOf={inReading ? (item) => storyPage(feed, item) : undefined}
            {...(showTitle === undefined ? {} : { showTitle })}
          />
        );
        const answer = await within(read, BOARD_WAIT_MS);
        if (!answer.late) {
          nodes[feed.id] = card(answer.value);
          return;
        }
        // Streamed in when it answers (#955), under the name it's given,
        // or "Feed" until its own comes.
        const showTitle = showsTitle(ctx, feed.id);
        // A headline, and under it two lines of summary and its feed's name;
        // with pictures, every row is at least one's height (FeedStory).
        const row = 2.3 + (feed.summaries ? 2 : 0) + (urls.length > 1 ? 1 : 0);
        const height = `${2 + feed.count * row}rem`;
        const mid = feed.pictures ? `${2 + feed.count * Math.max(4.6, row)}rem` : undefined;
        nodes[feed.id] = (
          <Suspense fallback={<Pending title={feed.title.trim() || "Feed"} showTitle={showTitle} height={height} mid={mid} />}>
            <Arrives read={read}>{(value) => card(value, showTitle)}</Arrives>
          </Suspense>
        );
      })
    );
    return { nodes };
  },

  // The weather, for the weather cards and the header card. With a weather
  // card (#1226) it's the forecast the weather page reads, whose cache they
  // share, and the header card's reading is from it too: one request either
  // way. So with a card for the sky (#1229), whose times are by the clock of
  // the site's place, which the forecast says; with the weather off, or no
  // answer, they're by the site's.
  async (ctx) => {
    const w = ctx.settings.weather;
    const cards = shownOf(ctx, "weather").length > 0;
    const sky = shownOf(ctx, "sky").length > 0;
    const skyBy = (zone?: string | null) => (sky ? { sky: readSky(ctx.settings, ctx.now.getTime(), zone) } : {});
    if (!w.enabled) return skyBy();
    if (cards || sky) {
      const read = await fetchForecast(w.latitude, w.longitude, w.units);
      if (!read) return skyBy();
      const { temperature, humidity, code, isDay } = read.current;
      return { ...skyBy(read.timeZone), ...(cards ? { initialForecast: cardForecast(read) } : {}), initialWeather: { temperature, humidity, code, isDay } };
    }
    return { initialWeather: await fetchWeather(w.latitude, w.longitude, w.units) };
  },

  // Another page in a frame (#1439), with a word from the server first: only
  // it can tell that a page won't be framed. One that's slow to answer is
  // framed meanwhile (null), as the browser may have it sooner.
  async (ctx) => {
    const nodes: Record<string, ReactNode> = {};
    await Promise.all(
      shownOf(ctx, "embed").map(async (w) => {
        if (!embedOrigin(w.url)) return;
        const url = w.url.trim();
        const answer = await within(askEmbed(url, ctx.origin ?? ""), BOARD_WAIT_MS);
        // Where the page sent the server on to may be known inside the home
        // alone: who isn't an admin has it from their own browser, if at all.
        const said = answer.late || !answer.value ? null : ctx.isAdmin ? answer.value : { ...answer.value, sentTo: null };
        nodes[w.id] = (
          <EmbedWidget
            src={`/api/embed/${encodeURIComponent(w.id)}?v=${embedVersion(w)}`}
            url={url}
            title={w.title.trim() || new URL(url).host}
            said={said}
            admin={ctx.isAdmin}
            drawnAt={ctx.now.getTime()}
          />
        );
      })
    );
    return { nodes };
  },

  loadSystemStats,
  loadApiViews,
  loadBoardIntegrationTiles,
  loadAttention,
  loadSensors,
  loadMediaCards,
  loadCardFigures,
  loadTodoLists,
];

// These three are also what a kiosk's ambient view reads its numbers with
// (lib/widgets/ambient-load.ts, #847), so it carries exactly what the board
// would: one rule for who sees what, in one place.
type NumbersContext = Pick<LoadContext, "settings" | "instances" | "widgets" | "isAdmin" | "access" | "now">;

// Gated on the widget actually being shown (or the admin, who previews every
// widget in the editor), so a hidden card costs no reads on a guest render.
export async function loadSystemStats(ctx: NumbersContext): Promise<{ systemStats: Record<string, SystemStats | null> }> {
  const systemStats: Record<string, SystemStats | null> = {};
  await Promise.all(
    shownOf(ctx, "systemStats").map(async (w) => {
      systemStats[w.id] = await statsShown(await collectSystemStats(w.disks), w.parts);
    })
  );
  return { systemStats };
}

// API widgets (#302). Nobody but the admin sees why one failed (the message
// could name a host).
export async function loadApiViews(ctx: NumbersContext): Promise<{ apiViews?: Record<string, ApiResult> }> {
  const widgets = shownOf(ctx, "api");
  if (widgets.length === 0) return {};
  // The page's instances have their header values blanked (secret); the
  // fetch needs the stored ones.
  const stored = new Map((await getSiteConfig()).widgets.map((w) => [w.id, w]));
  const { timezone, timeFormat } = ctx.settings;
  const clock = { now: ctx.now.getTime(), timeZone: timezone || "UTC", timeFormat };
  const apiViews: Record<string, ApiResult> = {};
  await Promise.all(
    widgets.map(async (w) => {
      const full = stored.get(w.id);
      const result = await getApiView(full?.type === "api" ? full : w, clock);
      apiViews[w.id] = ctx.isAdmin ? result : { view: result.view, error: result.view ? null : "Unavailable" };
    })
  );
  return { apiViews };
}

// Integration tiles (#301): admin-only ones only for the admin, members'
// ones for anyone signed in (#1165). The
// integrations' credentials come from the server-side config; the public
// config the page renders from carries none.
export async function loadIntegrationTiles(ctx: NumbersContext): Promise<{ integrationTiles?: Record<string, IntegrationTile> }> {
  const widgets = shownOf(ctx, "integration");
  if (widgets.length === 0) return {};
  const { integrations } = await getSiteConfig();
  return {
    integrationTiles: await integrationTiles(widgets, integrations, {
      access: ctx.access,
      now: ctx.now.getTime(),
      // Built on the server, so an *arr's week is the site's (#752).
      timeZone: ctx.settings.timezone || "UTC",
    }),
  };
}

// The board's integration tiles, each as its service answers: in time,
// with the board; a slow one streamed into its place after it, as a late
// feed is (#1171: a service that didn't answer held every card on the
// board for 3.6 seconds the first time, until the Monitor's cache held
// its failure). Each is read alone, so one slow service holds only its
// own tile; the cache shares the reads with the Monitor. The kiosk's
// ambient view waits for them all (loadIntegrationTiles).
async function loadBoardIntegrationTiles(ctx: NumbersContext): Promise<Loaded> {
  const { access } = ctx;
  const widgets = shownOf(ctx, "integration").filter((w) => tileShownTo(w, access));
  if (widgets.length === 0) return {};
  const { integrations, settings } = await getSiteConfig();
  const names = integrationLabels(integrations);
  // The page's own settings don't say what feeds the Media page (public.ts).
  const opts = { access, now: ctx.now.getTime(), timeZone: ctx.settings.timezone || "UTC", lists: settings.media };
  const tiles: Record<string, IntegrationTile> = {};
  const nodes: Record<string, ReactNode> = {};
  const tileNames: Record<string, string> = {};
  await Promise.all(
    widgets.map(async (w) => {
      // A read that throws loses its tile, not the board, as a feed's does.
      const read = integrationTiles([w], integrations, opts)
        .then((t) => t[w.id] ?? null)
        .catch(() => null);
      const answer = await within(read, BOARD_WAIT_MS);
      if (!answer.late) {
        if (answer.value) {
          tiles[w.id] = answer.value;
          tileNames[w.id] = answer.value.label;
        }
        return;
      }
      const label = names[w.integration];
      if (label === undefined) return;
      tileNames[w.id] = label;
      nodes[w.id] = (
        <Suspense fallback={<IntegrationPending label={label} list={viewFor(w, integrations, access, settings.media) === "list"} />}>
          <Arrives read={read}>{(tile) => (tile ? <IntegrationCard tile={tile} now={opts.now} /> : null)}</Arrives>
        </Suspense>
      );
    })
  );
  return { integrationTiles: tiles, nodes, tileNames };
}

// Cards of a Home Assistant's sensors (#1233), each cut down to what it's set
// to show to whoever may see it. What's read has every entity, and stays here.
const sensorCards = (ctx: NumbersContext) => shownOf(ctx, "sensors").filter((w) => tileShownTo(w, ctx.access) && w.entities.length > 0);
async function sensorReads(ctx: NumbersContext): Promise<{ w: InstanceOf<"sensors">; view: Promise<SensorsView | null> }[]> {
  const cards = sensorCards(ctx);
  if (cards.length === 0) return [];
  const { integrations } = await getSiteConfig();
  const at = { access: ctx.access, now: ctx.now.getTime(), homes: integrations.some((i) => i.type === "homeassistant") };
  return cards.map((w) => {
    const integration = homeAssistantOf(w.integration, integrations);
    const read = integration ? readSensors(integration, integrations) : Promise.resolve(null);
    return { w, view: read.then((r) => sensorsView(w, r, at)).catch(() => null) };
  });
}
export async function loadSensorViews(ctx: NumbersContext): Promise<Record<string, SensorsView>> {
  const views = await Promise.all((await sensorReads(ctx)).map(async ({ w, view }) => [w.id, await view] as const));
  return Object.fromEntries(views.flatMap(([id, view]) => (view ? [[id, view]] : [])));
}
async function loadSensors(ctx: LoadContext): Promise<Loaded> {
  const nodes: Record<string, ReactNode> = {};
  await Promise.all(
    (await sensorReads(ctx)).map(async ({ w, view }) => {
      const answer = await within(view, BOARD_WAIT_MS);
      if (!answer.late) {
        if (answer.value) nodes[w.id] = <SensorsWidget title={w.title} view={answer.value} />;
        return;
      }
      nodes[w.id] = (
        <Suspense fallback={<SensorsWidget title={w.title} view={sensorsWaiting(w, ctx.access)} />}>
          <Arrives read={view}>{(v) => (v ? <SensorsWidget title={w.title} view={v} /> : null)}</Arrives>
        </Suspense>
      );
    })
  );
  return { nodes };
}

// The Needs a look cards (#1230): what the integrations have to say, each
// read as a tile is, and the apps this viewer has a status of, which the
// page's own checks bring. One that's slow to answer doesn't hold the board,
// nor the lines of the rest: the card says it's still checking until it
// streams in whole. A card on no one's screen (the editor's tray) waits for
// nothing.
async function loadAttention(ctx: LoadContext): Promise<Loaded> {
  const { access } = ctx;
  const cards = shownOf(ctx, "attention");
  if (cards.length === 0) return {};
  const site = await getSiteConfig();
  // The page's apps don't say which integration they name.
  const mine = new Set(ctx.apps.map((a) => a.id));
  const { integrations, byApp } = attentionIntegrations(site, ctx.viewer ?? null, access, (await getFigureApps()).apps.filter((a) => mine.has(a.id)));
  const apps = ctx.settings.statusChecks ? monitoredApps(ctx.apps).map(({ id, name }) => ({ id, name })) : [];
  if (integrations.length === 0 && apps.length === 0) return {};
  const channels = access.who === "admin" ? await channelFacts(site.settings.alerts) : [];
  // One that can't be worked out loses the card, not the board, as a tile's.
  const linesOf = (entries: MonitorEntry[], waiting: boolean): AttentionIntegrations | null => {
    try {
      return { ...attentionLines(entries, { access, now: ctx.now.getTime(), timeZone: ctx.settings.timezone || "UTC", byApp, channels }), waiting };
    } catch {
      return null;
    }
  };
  const reads = integrations.map((i) => readForAttention(i, site.integrations, access));
  const all = Promise.all(reads);
  const onShow = cards.some((c) => ctx.widgets.some((w) => w.id === c.id && !w.hidden));
  const answers = await Promise.all(reads.map((r) => within(r, onShow ? BOARD_WAIT_MS : 0)));
  const late = answers.some((a) => a.late);
  const now = linesOf(answers.flatMap((a) => (a.late ? [] : [a.value])), late);
  const nodes: Record<string, ReactNode> = {};
  for (const w of cards) {
    // Not with nothing to watch: no app, and no integration with an address.
    const card = (value: AttentionIntegrations | null) =>
      value && (apps.length > 0 || value.of > 0 || value.waiting ? <AttentionWidget title={w.title} admin={access.who === "admin"} apps={apps} integrations={value} /> : null);
    nodes[w.id] = late ? (
      <Suspense fallback={card(now)}>
        <Arrives read={all}>{(entries) => card(linesOf(entries, false))}</Arrives>
      </Suspense>
    ) : (
      card(now)
    );
  }
  return { nodes };
}

// The Media page's rows as cards (#1202), read through the page's cache,
// each waiting for its own sources alone: the page's audience and what
// feeds it are the site's settings, read as stored. Nobody but an admin gets one that
// isn't theirs (lib/board-rows.ts leaves its row out; held to it here too),
// and an admin gets one that's for nobody saying why, and is told which
// integration couldn't be read, as on the page (#1246).
async function loadMediaCards(ctx: NumbersContext): Promise<Partial<HomeData>> {
  const { access } = ctx;
  const placed = MEDIA_CARD_TYPES.flatMap((type) => shownOf(ctx, type));
  if (placed.length === 0) return {};
  const { settings, integrations } = await getSiteConfig();
  const audiences = mediaCardAudiences(settings.media, integrations);
  const nodes: Record<string, ReactNode> = {};
  const live = new Map<MediaCardType, typeof placed>();
  for (const w of placed) {
    const audience = audiences[w.type];
    if (!mediaCardShownTo(audience, access)) continue;
    if (audience === "off" || audience === "unfed") nodes[w.id] = <MediaWidgetOff type={w.type} title={WIDGET_LABELS[w.type]} reason={audience} />;
    else live.set(w.type, [...(live.get(w.type) ?? []), w]);
  }
  const card = (type: MediaCardType, row: MediaRow | null, showTitle?: boolean) => (
    <MediaWidget
      type={type}
      title={WIDGET_LABELS[type]}
      cards={row?.cards ?? []}
      more={row?.more ?? 0}
      unread={!row || row.unread}
      notes={row?.notes ?? []}
      trouble={row?.trouble ?? []}
      late={row?.late || row?.stale ? type : undefined}
      drawnAt={ctx.now.getTime()}
      {...(showTitle === undefined ? {} : { showTitle })}
    />
  );
  await Promise.all(
    [...live].map(async ([type, cards]) => {
      const read = readMediaCard(type, settings.media, integrations, { zone: settings.timezone, admin: ctx.isAdmin }).catch(() => null);
      const answer = await within(read, BOARD_WAIT_MS);
      for (const w of cards) {
        if (!answer.late) {
          nodes[w.id] = card(type, answer.value);
          continue;
        }
        const showTitle = showsTitle(ctx, w.id);
        nodes[w.id] = (
          <Suspense fallback={<Pending title={WIDGET_LABELS[type]} showTitle={showTitle} height="19rem" />}>
            <Arrives read={read}>{(row) => card(type, row, showTitle)}</Arrives>
          </Suspense>
        );
      }
    })
  );
  return { nodes };
}

// The figures on the apps' cards (#1231), for the apps an Applications card
// here shows. Favorites are each viewer's own, kept in their browser, so a
// board with that card reads them for every app it could show. Which
// integration an app names isn't in the public config the page renders from.
async function loadCardFigures(ctx: LoadContext): Promise<Partial<HomeData>> {
  const cards = shownOf(ctx, "apps");
  const favorites = shownOf(ctx, "favorites").length > 0;
  const shown = new Set(ctx.apps.filter((a) => favorites || cards.some((w) => appMatches(a, w.filter))).map((a) => a.id));
  if (shown.size === 0) return {};
  const { apps, integrations } = await getFigureApps();
  const named = apps.filter((a) => shown.has(a.id));
  if (named.length === 0) return {};
  return {
    appFigures: await loadAppFigures(named, integrations, {
      access: ctx.access,
      now: ctx.now.getTime(),
      timeZone: ctx.settings.timezone || "UTC",
      checksOn: ctx.settings.statusChecks,
      wait: BOARD_WAIT_MS,
    }),
  };
}

// What's on the to-do lists (#1438), and whether this viewer may change them:
// anyone signed in, as they can see the card. The route asks again.
async function loadTodoLists(ctx: LoadContext): Promise<Partial<HomeData>> {
  const cards = shownOf(ctx, "todo");
  if (cards.length === 0) return {};
  const changeable = ctx.access.who !== "visitor";
  return { todo: Object.fromEntries(await Promise.all(cards.map(async (w) => [w.id, { list: await readTodoList(w.id).catch(() => null), changeable }] as const))) };
}

// The checked apps each status card is about (#1227), of the viewer's own.
export function statusAppsOf(instances: readonly WidgetInstance[], apps: AppItem[]): Record<string, string[]> {
  const checked = monitoredApps(apps);
  return Object.fromEntries(
    instances.flatMap((w) => (w.type === "status" ? [[w.id, checked.filter((a) => statusMatches(a, w.filter)).map((a) => a.id)]] : []))
  );
}

// The cards as they are for whoever's looking: an integration's says it's a
// list only where it's one for them (#1232), as its heading, its look and its
// height go by that.
async function asSeen({ instances, access }: Pick<LoadContext, "instances" | "access">): Promise<WidgetInstance[]> {
  if (!instances.some((w) => w.type === "integration" && w.view === "list")) return instances;
  const { integrations, settings } = await getSiteConfig();
  return instances.map((w) => (w.type === "integration" ? { ...w, view: viewFor(w, integrations, access, settings.media) } : w));
}

export async function loadHomeData(ctx: LoadContext): Promise<HomeData> {
  const { settings, apps, bookmarks, now } = ctx;
  const instances = await asSeen(ctx);
  // The cards by what they may be called on this page (lib/widgets/public.ts).
  const named = ctx.isAdmin ? instances : instances.map((w) => (hasSomeOf(w, apps, bookmarks) ? w : withoutNames(w)));
  // Server-computed seeds (admin default tz/location) so the SSR'd widgets
  // have real content before the client applies the visitor's prefs.
  const timeZone = settings.timezone || "UTC";
  const base: HomeData = {
    apps: ctx.isAdmin ? apps : apps.map(publicApp),
    bookmarks: ctx.isAdmin ? bookmarks : bookmarks.map(publicBookmark),
    search: settings.search,
    groups: ctx.groups,
    initialDate: shortDate(now, timeZone),
    initialGreeting: greetingFor(hourIn(now, timeZone)),
    initialWeather: null,
    initialForecast: null,
    sky: null,
    initialNow: now.toISOString(),
    weatherEnabled: settings.weather.enabled,
    calendarPage: ctx.access.can.has("calendarPage"),
    // One poller wraps both the status widgets and the per-app dots; only on
    // when status checks are on and there are apps to monitor.
    statusEnabled: settings.statusChecks && monitoredApps(apps).length > 0,
    statusApps: statusAppsOf(instances, apps),
    // A visitor's page carries only what each widget shows (#380), never the
    // settings behind it: a calendar's address, feed URLs, disk paths, an API
    // widget's request (#302). The loaders below read ctx.instances, so the
    // fetches still have them.
    instances: Object.fromEntries(named.map((i) => [i.id, ctx.isAdmin ? i : publicInstance(i)])),
    names: {},
    nodes: {},
    systemStats: {},
    integrationTiles: {},
    appFigures: {},
    apiViews: {},
    todo: {},
  };
  const parts = await Promise.all(LOADERS.map((load) => load(ctx)));
  const tiles: Record<string, string> = {};
  // Merge, combining the per-instance maps rather than letting one loader's
  // map replace another's.
  for (const part of parts) {
    const { nodes, systemStats, tileNames, ...rest } = part;
    Object.assign(base, rest);
    if (nodes) Object.assign(base.nodes, nodes);
    if (systemStats) Object.assign(base.systemStats, systemStats);
    // An integration tile goes by its integration's name, a late one too.
    if (tileNames) Object.assign(tiles, tileNames);
  }
  // Another of the same integration too, hidden in the editor's tray.
  const byIntegration = Object.fromEntries(instances.flatMap((w) => (w.type === "integration" && tiles[w.id] ? [[w.integration, tiles[w.id]]] : [])));
  // Once the feeds are read, whose own titles head a card without one.
  base.names = cardNames(shownFirst(named, ctx.widgets), {
    weather: settings.weather.enabled,
    holidays: settings.calendarPage.holidays !== "",
    tile: (w) => byIntegration[w.integration],
    feed: (w) => knownFeedTitle(feedUrls(w)),
  });
  return base;
}
