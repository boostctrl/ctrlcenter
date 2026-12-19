// Server-side: build the home page's widget data (#285). Most of it comes
// straight from the config; the widgets that fetch at request time have a
// loader each, keyed by the widget that owns the data and run concurrently,
// so a slow upstream only costs its own time, not the sum. Each fetch is
// independently time-boxed and degrades to null/[] on failure, so one
// unresponsive service can never hang the render — the page loads and that
// widget simply degrades or fills in client-side. Widgets are instances since
// 3.0 (#297): a loader works through every instance of its type.
//
// A calendar, a feed or an integration's tile that hasn't answered within
// BOARD_WAIT_MS doesn't hold the board (#955, #1171): the page is drawn with
// its card saying it's loading, and the card streams in when the source
// answers.
import { Suspense, type ReactNode } from "react";
import CalendarWidget from "@/components/CalendarWidget";
import FeedWidget from "@/components/widgets/FeedWidget";
import SectionTitle from "@/components/SectionTitle";
import { asCalendar, readCalendar, readCalendarRange } from "../calendar-fetch";
import { fetchFeeds } from "../feed";
import { fetchWeather } from "../weather";
import { collectSystemStats, type SystemStats } from "../system-stats";
import { greetingFor, hourIn, shortDate } from "../datetime";
import { getCalendarAuth, getSiteConfig } from "../config";
import { integrationTiles, tileShownTo, type IntegrationTile, type Who } from "./integration-tiles";
import Complication from "@/components/monitor/Complication";
import { integrationLabels } from "../services/ids";
import { getApiView, type ApiResult } from "../api-widget";
import {
  feedUrls,
  monitoredApps,
  type AppItem,
  type BookmarkItem,
  type InstanceOf,
  type Settings,
  type Group,
  type WidgetInstance,
} from "../schema";
import type { LayoutWidget } from "../layout";
import type { HomeData } from "./data";
import { instanceLabels } from "./labels";
import { publicInstance } from "./public";
import { within } from "../within";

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
  // Who's looking, for an integration tile set to signed-in people
  // (#1165); without it, the admin or a visitor.
  who?: Who;
  now: Date;
};

type Loader = (ctx: LoadContext) => Promise<Partial<HomeData>>;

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
// a line saying it's coming, about as tall as the card will be: the board
// packs its cards by their heights, and a short one moved the cards around
// it when the real one came. Not role="status": every card on a slow board
// would speak at once.
function Pending({ title, showTitle, height }: { title: string; showTitle: boolean; height: string }) {
  return (
    <section aria-busy="true">
      {showTitle && <SectionTitle>{title}</SectionTitle>}
      <div className="glass-card p-6" style={{ minHeight: height }}>
        <p className="text-sm text-ink-50">Loading…</p>
      </div>
    </section>
  );
}

// The board applies a card's heading on its side (registry.tsx's withTitle),
// which can't reach into a late one: its own row says, from the layout.
const showsTitle = (ctx: LoadContext, id: string) => !ctx.widgets.some((w) => w.id === id && w.hideLabel);

// The instances of `type` worth loading: shown on the board, or (for the admin
// previewing the editor) placed at all.
function shownOf<T extends WidgetInstance["type"]>(
  ctx: Pick<LoadContext, "instances" | "widgets" | "isAdmin">,
  type: T
): InstanceOf<T>[] {
  const visible = new Set(
    ctx.widgets.filter((w) => w.type === type && (ctx.isAdmin || !w.hidden)).map((w) => w.id)
  );
  return ctx.instances.filter((i): i is InstanceOf<T> => i.type === type && visible.has(i.id));
}

const LOADERS: Loader[] = [
  // The month view needs every event across the current month grid (a range),
  // the agenda the next N upcoming. A ~40-day window either side of now covers
  // the current month plus its leading/trailing neighbour days in any zone.
  // One fetch per calendar widget; the credentials come from the server-only
  // accessor, since the public config has them redacted.
  async (ctx) => {
    const t = ctx.now.getTime();
    const nodes: Record<string, ReactNode> = {};
    await Promise.all(
      shownOf(ctx, "calendar")
        .filter((cal) => cal.url.trim() !== "")
        .map(async (cal) => {
          const read = (async () => {
            const auth = await getCalendarAuth(cal.id);
            // null: the calendar couldn't be read, which the card says (#954).
            return asCalendar(cal.id, () =>
              cal.homeView === "month"
                ? readCalendarRange(cal.url, t - 40 * DAY, t + 40 * DAY, auth)
                : readCalendar(cal.url, cal.count, auth)
            );
          })().catch(() => null);
          const card = (events: Awaited<typeof read>, showTitle?: boolean) => (
            <CalendarWidget
              events={events ?? []}
              unreadable={events === null}
              now={t}
              enabled
              view={cal.homeView}
              hideWhenEmpty={cal.hideWhenEmpty}
              {...(showTitle === undefined ? {} : { showTitle })}
            />
          );
          const answer = await within(read, BOARD_WAIT_MS);
          if (answer.late) {
            // One set to hide when empty stays hidden while it's slow: it
            // may have nothing to show (#955).
            if (cal.hideWhenEmpty) return;
            const showTitle = showsTitle(ctx, cal.id);
            nodes[cal.id] = (
              <Suspense
                fallback={
                  // Its heading as CalendarWidget's, and its height: an
                  // agenda's rows, or a month.
                  <Pending
                    title={cal.homeView === "month" ? "Calendar" : "Upcoming"}
                    showTitle={showTitle}
                    height={cal.homeView === "month" ? "19rem" : `${3 + cal.count * 3.4}rem`}
                  />
                }
              >
                <Arrives read={read}>{(events) => card(events, showTitle)}</Arrives>
              </Suspense>
            );
            return;
          }
          // Rendered only when the widget will actually show (CalendarWidget's
          // own guards), so its layout cell isn't left empty when it won't.
          if (cal.hideWhenEmpty && (answer.value ?? []).length === 0) return;
          nodes[cal.id] = card(answer.value);
        })
    );
    return { nodes };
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
        const card = (value: Awaited<typeof read>, showTitle?: boolean) => (
          <FeedWidget
            feed={value}
            titleOverride={feed.title}
            showSummaries={feed.summaries}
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
        nodes[feed.id] = (
          <Suspense fallback={<Pending title={feed.title.trim() || "Feed"} showTitle={showTitle} height={`${3 + feed.count * 2.1}rem`} />}>
            <Arrives read={read}>{(value) => card(value, showTitle)}</Arrives>
          </Suspense>
        );
      })
    );
    return { nodes };
  },

  // Seeds both the Weather widget and the combined header card.
  async ({ settings }) => {
    const w = settings.weather;
    if (!w.enabled) return {};
    return { initialWeather: await fetchWeather(w.latitude, w.longitude, w.units) };
  },

  loadSystemStats,
  loadApiViews,
  loadBoardIntegrationTiles,
];

// These three are also what a kiosk's ambient view reads its numbers with
// (lib/widgets/ambient-load.ts, #847), so it carries exactly what the board
// would: one rule for who sees what, in one place.
type NumbersContext = Pick<LoadContext, "settings" | "instances" | "widgets" | "isAdmin" | "who" | "now">;

// Gated on the widget actually being shown (or the admin, who previews every
// widget in the editor), so a hidden card costs no reads on a guest render.
export async function loadSystemStats(ctx: NumbersContext): Promise<{ systemStats: Record<string, SystemStats | null> }> {
  const systemStats: Record<string, SystemStats | null> = {};
  await Promise.all(
    shownOf(ctx, "systemStats").map(async (w) => {
      systemStats[w.id] = await collectSystemStats(w.disks);
    })
  );
  return { systemStats };
}

// API widgets (#302): admin-only ones only for the admin, and a visitor
// never sees why one failed (the message could name a host).
export async function loadApiViews(ctx: NumbersContext): Promise<{ apiViews?: Record<string, ApiResult> }> {
  const widgets = shownOf(ctx, "api").filter((w) => ctx.isAdmin || w.visibility === "public");
  if (widgets.length === 0) return {};
  // The page's instances have their header values blanked (secret); the
  // fetch needs the stored ones.
  const stored = new Map((await getSiteConfig()).widgets.map((w) => [w.id, w]));
  const apiViews: Record<string, ApiResult> = {};
  await Promise.all(
    widgets.map(async (w) => {
      const full = stored.get(w.id);
      const result = await getApiView(full?.type === "api" ? full : w);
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
      who: ctx.who ?? (ctx.isAdmin ? "admin" : "visitor"),
      now: ctx.now.getTime(),
      // Built on the server, so an *arr's week is the site's (#752).
      timeZone: ctx.settings.timezone || "UTC",
    }),
  };
}

// A tile is the integration's own Complication, filling its cell, as the
// board's registry draws one that came in time.
const tileOf = (tile: IntegrationTile) => {
  const { label, ...content } = tile;
  return <Complication label={label} fill {...content} />;
};

// Its place while its service answers: the tile's name and size, saying
// it's coming. Not role="status", as Pending isn't.
function PendingTile({ label }: { label: string }) {
  return (
    <div role="group" aria-label={label} aria-busy="true" className="glass-card flex min-h-[7rem] w-full items-center gap-4 p-4">
      <span aria-hidden className="h-16 w-16 shrink-0 rounded-full border-[2.5px] border-fg/10" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[11px] font-medium tracking-wide text-ink-40 uppercase">{label}</span>
        <span className="text-sm text-ink-50">Loading…</span>
      </span>
    </div>
  );
}

// The board's integration tiles, each as its service answers: in time,
// with the board; a slow one streamed into its place after it, as a late
// feed is (#1171: a service that didn't answer held every card on the
// board for 3.6 seconds the first time, until the Monitor's cache held
// its failure). Each is read alone, so one slow service holds only its
// own tile; the cache shares the reads with the Monitor. The kiosk's
// ambient view waits for them all (loadIntegrationTiles).
async function loadBoardIntegrationTiles(ctx: NumbersContext): Promise<Partial<HomeData>> {
  const who = ctx.who ?? (ctx.isAdmin ? "admin" : "visitor");
  const widgets = shownOf(ctx, "integration").filter((w) => tileShownTo(w, who));
  if (widgets.length === 0) return {};
  const { integrations } = await getSiteConfig();
  const names = integrationLabels(integrations);
  const opts = { who, now: ctx.now.getTime(), timeZone: ctx.settings.timezone || "UTC" };
  const tiles: Record<string, IntegrationTile> = {};
  const nodes: Record<string, ReactNode> = {};
  const labels: Record<string, string> = {};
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
          labels[w.id] = answer.value.label;
        }
        return;
      }
      const label = names[w.integration];
      if (label === undefined) return;
      labels[w.id] = label;
      nodes[w.id] = (
        <Suspense fallback={<PendingTile label={label} />}>
          <Arrives read={read}>{(tile) => (tile ? tileOf(tile) : null)}</Arrives>
        </Suspense>
      );
    })
  );
  return { integrationTiles: tiles, nodes, labels };
}

export async function loadHomeData(ctx: LoadContext): Promise<HomeData> {
  const { settings, apps, bookmarks, instances, now } = ctx;
  // Server-computed seeds (admin default tz/location) so the SSR'd widgets
  // have real content before the client applies the visitor's prefs.
  const timeZone = settings.timezone || "UTC";
  const base: HomeData = {
    apps,
    bookmarks,
    search: settings.search,
    groups: ctx.groups,
    initialDate: shortDate(now, timeZone),
    initialGreeting: greetingFor(hourIn(now, timeZone)),
    initialWeather: null,
    initialNow: now.toISOString(),
    weatherEnabled: settings.weather.enabled,
    // One poller wraps both the status widgets and the per-app dots; only on
    // when status checks are on and there are apps to monitor.
    statusEnabled: settings.statusChecks && monitoredApps(apps).length > 0,
    // A visitor's page carries only what each widget shows (#380), never the
    // settings behind it: a calendar's address, feed URLs, disk paths, an API
    // widget's request (#302). The loaders below read ctx.instances, so the
    // fetches still have them.
    instances: Object.fromEntries(instances.map((i) => [i.id, ctx.isAdmin ? i : publicInstance(i)])),
    labels: instanceLabels(instances),
    nodes: {},
    systemStats: {},
    integrationTiles: {},
    apiViews: {},
  };
  const parts = await Promise.all(LOADERS.map((load) => load(ctx)));
  // Merge, combining the per-instance maps rather than letting one loader's
  // map replace another's.
  for (const part of parts) {
    const { nodes, systemStats, labels, ...rest } = part;
    Object.assign(base, rest);
    if (nodes) Object.assign(base.nodes, nodes);
    if (systemStats) Object.assign(base.systemStats, systemStats);
    // An integration tile goes by its integration's name in the editor,
    // a late one too.
    if (labels) Object.assign(base.labels, labels);
  }
  return base;
}
