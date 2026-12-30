"use client";

// How each widget renders on the home page (#285): one renderer per widget type,
// beside the metadata in lib/widgets/defs.ts. A renderer returns the widget's
// node, or null when it has nothing to show right now (feature off, or
// empty) — Dashboard then leaves it out of the grid
// and, in the editor, shows its empty reason in the tray. Typed as a Record
// over every widget type, so a type without a renderer fails to compile. A
// renderer reads its own instance's content (#297) through `instanceOf`: only
// the fields a visitor's page carries (lib/widgets/public.ts, #380).
//
// The edit-mode contract: hidden widgets are skipped by Dashboard's render
// loop in view mode, so a renderer only decides content-existence. Search is
// the site bar's (#640), not the board's: no widget filters itself as you
// type any more.
import type { ReactNode } from "react";
import AppCard from "../AppCard";
import BookmarkGroup from "../BookmarkGroup";
import Greeting from "../Greeting";
import SectionTitle, { HeadingShown } from "../SectionTitle";
import HeaderCardWidget from "./HeaderCardWidget";
import ClockWidget from "./ClockWidget";
import WeatherWidget from "./WeatherWidget";
import SkyWidget from "./SkyWidget";
import StatusWidget from "./StatusWidget";
import NotesWidget from "./NotesWidget";
import TodoWidget from "./TodoWidget";
import CountdownWidget, { isValidCountdownDate } from "./CountdownWidget";
import SystemStatsWidget, { hasStats } from "./SystemStatsWidget";
import WorldClocksWidget from "./WorldClocksWidget";
import { isValidTimeZone } from "@/lib/datetime";
import { appMatches, groupBookmarks } from "@/lib/groups";
import type { LayoutWidget, WidgetType } from "@/lib/layout";
import { monitoredApps } from "@/lib/schema";
import { skyShown } from "@/lib/sky";
import type { HomeData } from "@/lib/widgets/data";
import type { PublicInstanceOf } from "@/lib/widgets/public";
import { LIST_SPAN } from "@/lib/widgets/list-span";
import IntegrationCard, { WideEnough } from "./IntegrationCard";
import ApiWidget from "./ApiWidget";
import TilesBox from "./TilesBox";
import PhoneFavorites, { CustomizeToggle } from "./PhoneFavorites";
import { GroupHide, PhoneFold } from "../Customize";
import type { PublicApp } from "@/lib/widgets/public";

// What a renderer can read: the server-built data, plus Dashboard's live
// state (edit mode, the favorites).
export type WidgetRenderContext = {
  data: HomeData;
  editing: boolean;
  // Editing a phone's view of the board (#828): its groups fold as they do on
  // one, and Favorites is there with none pinned.
  phoneView?: boolean;
  favoriteApps: PublicApp[];
  // Whether there are apps on this board to pin: without them, Favorites
  // with none pinned has nothing to offer (#726), not even how to pin
  // (#819: on a board with none, it said to press Customize and a star).
  hasApps: boolean;
  // A board other than the first: its name, shown where the greeting goes
  // (#640); null on the first board.
  boardTitle: string | null;
  // The first apps widget on show: on a phone it starts unfolded, the
  // others folded (#642).
  firstAppsId: string | null;
  // Customize is on (#642), and what this member hid from their dashboard
  // (#643): hidden apps and groups leave it, except while customizing,
  // which shows them faded to show again.
  customizing: boolean;
  hiddenApps: ReadonlySet<string>;
  hiddenGroups: ReadonlySet<string>;
  // A member's board seen with View as (#786), where their own choices
  // are left out.
  viewAs?: boolean;
};

type Renderer = (widget: LayoutWidget, ctx: WidgetRenderContext) => ReactNode;

// The instance a placed widget renders, typed by its type as a visitor's page
// carries it; undefined when the data has no such instance (it was removed
// since the page loaded).
function instanceOf<T extends WidgetType>(
  type: T,
  widget: LayoutWidget,
  data: HomeData
): PublicInstanceOf<T> | undefined {
  const i = data.instances[widget.id];
  return i?.type === type ? (i as PublicInstanceOf<T>) : undefined;
}

// A card the server drew whole (lib/widgets/load.tsx): the calendar, a feed,
// what needs a look and the Media page's. Its heading goes by the layout's label toggle here,
// so the editor shows it on and off without drawing the card again.
const serverCard: Renderer = (widget, { data }) => {
  const node = data.nodes[widget.id];
  return node ? <HeadingShown shown={!widget.hideLabel}>{node}</HeadingShown> : null;
};

// How the inner card/bookmark grids reflow. An explicit `cards` override wins;
// otherwise the count derives from the widget's span (a wide widget, ≥18 of 24
// columns, fits three cards across; a mid one ≥10 two; narrower stacks — the
// same output the old bucket thresholds produced). The count is a cap: the
// steps are container queries against the widget's own width (the section
// around each grid is the @container), not viewport media queries — tile width
// is a function of the card, and span, the page max-width, and the UI scale
// all move it independently of the viewport (#145).
//
// Each rung's threshold is set so the tile stays at least ~280px wide at the
// moment a column is added — the width where a real multi-word name (e.g.
// "Network Attached Storage") still wraps to AppCard's two lines instead of
// ellipsizing. The 1.9.5 rungs (@md/@3xl/@5xl) let tiles bottom out near 245px,
// which truncated names before the grid ever dropped a column; the fix is to
// step DOWN sooner, so a narrowing card sheds a column rather than squeezing
// its tiles. `cards` therefore means "up to N across" — the dense end only
// appears once the card is genuinely wide enough for it. Rem-based thresholds
// track the UI scale, so a scaled-up dashboard collapses proportionally sooner.
// Complete, static class strings so Tailwind's extractor keeps every variant.
const CARD_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 @xl:grid-cols-2",
  3: "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3",
  4: "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-4",
};
export const cardsFor = (widget: LayoutWidget): number =>
  widget.cards ?? (widget.span >= 18 ? 3 : widget.span >= 10 ? 2 : 1);
const cardGridClass = (widget: LayoutWidget, gap: string): string =>
  `grid ${gap} ${CARD_COLS[cardsFor(widget)] ?? CARD_COLS[1]}`;
// Apps on a phone: two across as compact tiles (#642), whatever the widget's
// width says on a larger screen; one while customizing, whose pin left a name
// room for five letters (#1392).
const appGridClass = (widget: LayoutWidget, customizing: boolean): string =>
  `${cardGridClass(widget, "gap-4")} ${customizing ? "" : "on-phone:grid-cols-2"} on-phone:gap-2`;
export const WIDGET_RENDERERS: Record<WidgetType, Renderer> = {
  greeting: (_, { data, boardTitle }) =>
    boardTitle ? (
      <h1 className="on-page-plain text-4xl font-bold tracking-tight off-small:text-5xl">{boardTitle}</h1>
    ) : (
      <Greeting initialGreeting={data.initialGreeting} />
    ),

  headerCard: (widget, { data }) => {
    const { showClock = true, seconds = true } = instanceOf("headerCard", widget, data) ?? {};
    return showClock || data.weatherEnabled || data.statusEnabled ? (
      <HeaderCardWidget
        initialDate={data.initialDate}
        initialWeather={data.initialWeather}
        weatherEnabled={data.weatherEnabled}
        showClock={showClock}
        seconds={seconds}
        statusEnabled={data.statusEnabled}
        apps={data.apps}
      />
    ) : null;
  },

  clock: (widget, { data }) => <ClockWidget initialDate={data.initialDate} seconds={instanceOf("clock", widget, data)?.seconds ?? true} />,

  weather: (widget, { data }) => {
    const { show = "now", hours = 6, days = 5 } = instanceOf("weather", widget, data) ?? {};
    return data.weatherEnabled ? <WeatherWidget initial={data.initialForecast} initialNow={data.initialNow} show={show} hours={hours} days={days} /> : null;
  },

  // The sky and the days (#1229), worked out on the server.
  sky: (widget, { data }) => {
    const w = instanceOf("sky", widget, data);
    return w && data.sky && skyShown(data.sky, w.parts).length > 0 ? (
      <SkyWidget sky={data.sky} parts={w.parts} title={w.title} initialNow={data.initialNow} pageOpen={data.calendarPage} showTitle={!widget.hideLabel} />
    ) : null;
  },

  // About the apps its filter takes (#1227), which the server says: a line,
  // or a list of them.
  status: (widget, { data }) => {
    const w = instanceOf("status", widget, data);
    const mine = new Set(data.statusApps[widget.id]);
    const apps = data.apps.filter((a) => mine.has(a.id));
    if (!w || !data.statusEnabled || apps.length === 0) return null;
    return (
      <StatusWidget
        apps={apps}
        some={apps.length < monitoredApps(data.apps).length}
        title={w.title}
        view={w.view}
        range={w.range}
        showTitle={!widget.hideLabel}
      />
    );
  },

  attention: serverCard,

  sensors: serverCard,

  calendar: serverCard,

  notes: (widget, { data }) => {
    const notes = instanceOf("notes", widget, data);
    return notes && notes.content.trim() !== "" ? (
      <NotesWidget title={notes.title} content={notes.content} showTitle={!widget.hideLabel} />
    ) : null;
  },

  // Under View as it's only looked at (#1438): a change would be made as
  // whoever is really here.
  todo: (widget, { data, viewAs }) => {
    const w = instanceOf("todo", widget, data);
    const todo = data.todo[widget.id];
    return w && todo ? <TodoWidget id={widget.id} title={w.title} list={todo.list} changeable={todo.changeable && !viewAs} showTitle={!widget.hideLabel} /> : null;
  },

  feed: serverCard,

  embed: serverCard,

  countdown: (widget, { data }) => {
    const c = instanceOf("countdown", widget, data);
    return c && c.items.some((i) => isValidCountdownDate(i.date)) ? (
      <CountdownWidget title={c.title} items={c.items} showTitle={!widget.hideLabel} />
    ) : null;
  },

  worldClocks: (widget, { data }) => {
    const w = instanceOf("worldClocks", widget, data);
    return w && w.items.some((i) => isValidTimeZone(i.timeZone.trim())) ? (
      <WorldClocksWidget
        title={w.title}
        items={w.items}
        seconds={w.seconds}
        initialNow={data.initialNow}
        showTitle={!widget.hideLabel}
      />
    ) : null;
  },

  systemStats: (widget, { data }) => {
    const w = instanceOf("systemStats", widget, data);
    const stats = data.systemStats[widget.id];
    return w && stats && hasStats(stats) ? (
      <SystemStatsWidget title={w.title} stats={stats} showTitle={!widget.hideLabel} />
    ) : null;
  },

  // An integration's tile (#301), built on the server (lib/widgets/
  // integration-tiles.ts): the same Complication the Monitor face shows,
  // filling its cell, or the list it's set to be where it's wide enough
  // (#1232). Nothing when there's no tile (none picked, or a guest
  // and the tile is admin-only). One whose service was slow to answer
  // streams in after the board, in its place (#1171).
  integration: (widget, { data }) => {
    const tile = data.integrationTiles[widget.id];
    const card = data.nodes[widget.id] ?? (tile ? <IntegrationCard tile={tile} now={Date.parse(data.initialNow)} /> : null);
    if (!card) return null;
    return (
      <HeadingShown shown={!widget.hideLabel}>
        <WideEnough value={widget.span >= LIST_SPAN}>{card}</WideEnough>
      </HeadingShown>
    );
  },

  // The generic API widget (#302): the server-mapped view.
  api: (widget, { data }) => {
    const w = instanceOf("api", widget, data);
    const result = data.apiViews[widget.id];
    return w && result ? (
      <ApiWidget title={w.title.trim() || "API"} result={result} showTitle={!widget.hideLabel} />
    ) : null;
  },

  // The Media page's rows (#1202), built on the server.
  mediaAdded: serverCard,
  mediaEpisodes: serverCard,
  mediaFilms: serverCard,

  // On a larger screen the pinned apps as cards; on a phone four across as
  // icons, first, with Customize to pin more (#642), even before any are.
  // A favorite's mark is its app's own, integration included, so one app
  // doesn't read green here and amber in its group; its figures are left to
  // the group (#1231).
  favorites: (widget, { data, favoriteApps, hasApps, viewAs, editing, phoneView }) => {
    // With no apps on the board there's nothing to pin here (#726, #819).
    if (favoriteApps.length === 0 && !hasApps) return null;
    // View as (#786): the card keeps its place, and says whose pins aren't
    // shown, rather than show none as if they had none.
    if (viewAs)
      return (
        <section className="@container" aria-label="Favorites">
          {!widget.hideLabel && <SectionTitle>Favorites</SectionTitle>}
          <p className="glass-card px-5 py-4 text-sm text-ink-70">Their favorites go here. What they pinned is theirs, so View as leaves it out.</p>
        </section>
      );
    // In the editor, none pinned waits under "Not on the live page", saying
    // why, rather than sit on the grid as an unseen 0×0 Tab stop (#1205).
    if (editing && !phoneView && favoriteApps.length === 0) return null;
    // With none pinned, a larger screen shows nothing, so the region goes
    // with it rather than stay, empty and named, for a screen reader (#911).
    return (
      <section data-favorites className={favoriteApps.length > 0 ? "@container" : "@container off-phone:hidden"} aria-label="Favorites">
        <PhoneFavorites apps={favoriteApps} services={data.appFigures} showTitle={!widget.hideLabel} />
        {favoriteApps.length > 0 && (
          <>
            {!widget.hideLabel && (
              <SectionTitle className="on-phone:hidden" action={<CustomizeToggle />}>
                Favorites
              </SectionTitle>
            )}
            <TilesBox className="on-phone:hidden">
              <div className={cardGridClass(widget, "gap-4")} data-rows>
                {favoriteApps.map((app) => (
                  <AppCard key={app.id} app={app} service={data.appFigures[app.id]} figures={false} />
                ))}
              </div>
            </TilesBox>
          </>
        )}
      </section>
    );
  },

  // Each apps widget shows the apps its filter takes (#299): a group, a tag,
  // the private apps alone or without them. Its title, else "Applications".
  // On a phone an apps widget folds, showing its count, the first one
  // open (#642); a widget without its label stays open.
  apps: (widget, { data, editing, phoneView, firstAppsId, customizing, hiddenApps, hiddenGroups }) => {
    const w = instanceOf("apps", widget, data);
    if (!w) return null;
    const groupHidden = !editing && hiddenGroups.has(widget.id);
    if (groupHidden && !customizing) return null;
    const list = data.apps.filter(
      (a) => appMatches(a, w.filter) && (editing || customizing || !hiddenApps.has(a.id))
    );
    if (list.length === 0) return null;
    const title = w.title.trim() || "Applications";
    // Customize's Hide for the whole group (#643), beside its title.
    const hide = editing ? null : <GroupHide id={widget.id} name={title} />;
    // Said of a hidden one as of a hidden card (#1481): folded on a phone, it
    // looked the same as any other. In one box either way, or the button would be
    // another one once it's pressed, and the keyboard's place lost.
    const hideHere =
      customizing && hide ? (
        <span className="flex shrink-0 items-center gap-1">
          {groupHidden && <span className="text-sm font-normal tracking-normal text-ink-55 normal-case">hidden</span>}
          {hide}
        </span>
      ) : (
        hide
      );
    const grid = (box: { id?: string; className?: string } = {}) => (
      <TilesBox id={box.id} className={`${box.className ?? ""} ${groupHidden ? "opacity-50" : ""}`}>
        <div className={appGridClass(widget, customizing)} data-rows>
          {list.map((app) => (
            <AppCard key={app.id} app={app} hideable service={data.appFigures[app.id]} />
          ))}
        </div>
      </TilesBox>
    );
    return (
      <section className="@container" aria-label={widget.hideLabel ? undefined : title}>
        {widget.hideLabel || (editing && !phoneView) ? (
          <>
            {!widget.hideLabel && <SectionTitle>{title}</SectionTitle>}
            {/* No title to sit beside: the Hide sits over the group alone. */}
            {widget.hideLabel && customizing && hide && <div className="mb-2 flex justify-end">{hideHere}</div>}
            {grid()}
          </>
        ) : (
          <PhoneFold
            // Folded or not again as another becomes the first.
            key={String(phoneView && widget.id === firstAppsId)}
            title={title}
            count={`${list.length === 1 ? "1 app" : `${list.length} apps`}${groupHidden ? " · hidden" : ""}`}
            apps={list.map((a) => a.id)}
            initiallyOpen={widget.id === firstAppsId}
            action={hide}
            desktopTitle={
              <SectionTitle className="on-phone:hidden" action={hideHere}>
                {title}
              </SectionTitle>
            }
          >
            {grid}
          </PhoneFold>
        )}
      </section>
    );
  },

  // A bookmarks widget shows every group, or the one its filter names (#299).
  bookmarks: (widget, { data }) => {
    const w = instanceOf("bookmarks", widget, data);
    if (!w) return null;
    const all = groupBookmarks(data.bookmarks, data.groups);
    const groups = w.filter.group ? all.filter((g) => g.id === w.filter.group) : all;
    return groups.length > 0 ? (
      <section className="@container">
        {!widget.hideLabel && <SectionTitle>{w.title.trim() || "Bookmarks"}</SectionTitle>}
        <TilesBox>
          <div className={cardGridClass(widget, "gap-6")}>
            {groups.map((g) => (
              <BookmarkGroup key={g.id} name={g.name} icon={g.icon} color={g.color} items={g.items} />
            ))}
          </div>
        </TilesBox>
      </section>
    ) : null;
  },
};
