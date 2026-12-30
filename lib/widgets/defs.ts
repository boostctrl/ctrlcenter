// The widget registry (#285): one entry per home-page widget type, in default
// layout order. Everything that used to be a parallel per-widget list —
// lib/layout.ts's ids, labels, defaults and capability lists, Dashboard's
// empty-state reasons and cell alignment — is derived from this table, so a
// widget's facts live in one place.
//
// Pure data, importable from server and client code alike. A widget's render
// component, server data loader and admin editor sit beside its entry in the
// other registries (see the new-widget skill).

// What a card's reason for being empty goes by: whether apps are checked, and
// whether a calendar has been given its address, is set to show something
// beside its own events, and has yet to answer.
type EmptyContext = { statusEnabled: boolean; address?: boolean; beside?: boolean; unanswered?: boolean };

// Every type can be placed any number of times (#297): each placement is an
// instance with its own content (lib/schema/instances.ts).
export type WidgetDef = {
  id: string;
  // Shown in the layout editor's frame and tray.
  label: string;
  // One line on what it shows, for the layout editor's add-widget palette.
  blurb: string;
  // The default layout entry: column span on the 24-column grid, and whether
  // it ships hidden. `hidden` is the upgrade-path decision — a widget missing
  // from a saved layout is added with these defaults, so `hidden: false` would
  // make a new widget appear on every existing dashboard. New widgets ship
  // hidden.
  span: number;
  hidden: boolean;
  // The least width the board's editor gives it, in columns (#1386), where
  // that isn't LEAST_SPAN: what still reads on a 1024px screen.
  least?: number;
  // A grid of cards: the layout editor offers a cards-per-row stepper.
  cards?: true;
  // Renders a section heading the layout editor can toggle off (hideLabel).
  titled?: true;
  // At an explicit height, scrolls its overflow (the others center instead).
  sized?: true;
  // Extra classes for the widget's grid cell (vertical alignment).
  align?: string;
  // The edit-mode placeholder: why the cell is empty and where to fix it.
  empty: string | ((ctx: EmptyContext) => string);
  // No stock instance: a fresh config doesn't get one, because it means
  // nothing until the admin configures it (an integration tile, #301).
  noStock?: true;
};

// The least width of a kind that doesn't say: a quarter of the board, where
// rows of names and times still read.
export const LEAST_SPAN = 6;

export const WIDGET_DEFS = [
  {
    id: "greeting",
    label: "Greeting",
    blurb: "A good-morning headline, with the visitor’s name.",
    span: 16,
    // Its words are large, and one doesn't break.
    least: 8,
    hidden: false,
    align: "lg:self-center",
    // Always has content.
    empty: "Nothing to show yet.",
  },
  {
    id: "headerCard",
    label: "Header card",
    blurb: "Clock, weather and status together in one card.",
    span: 8,
    least: 4,
    hidden: false,
    align: "lg:self-center",
    empty:
      "Everything this card shows is off — enable the clock, weather, or status checks. The separate Clock, Weather and Status widgets are an alternative to this combined card.",
  },
  // The split clock/weather/status widgets exist hidden, ready to be shown
  // from the layout editor as an alternative to the combined card.
  {
    id: "clock",
    label: "Clock",
    blurb: "The time and date.",
    span: 8,
    least: 4,
    hidden: true,
    empty: "Date & clock is toggled off in the admin Layout settings.",
  },
  {
    id: "weather",
    label: "Weather",
    blurb: "The weather now, with the hours or days ahead if you like.",
    span: 8,
    least: 4,
    hidden: true,
    sized: true,
    empty: "The weather is off for the site. Turn it on in Admin → General.",
  },
  // Worked out on the server, with no request (#1229). No stock instance:
  // it's one to add, not an alternative to the header card.
  {
    id: "sky",
    label: "Sun, moon & holidays",
    blurb: "Sunrise and sunset, the moon’s phase, and the next public holidays.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing to show: what it has is off in its settings, or it’s only holidays and no country is chosen for them (Admin → General).",
  },
  {
    id: "status",
    label: "Status",
    blurb: "Whether your monitored apps are up, in a line, or a list with their uptime.",
    span: 8,
    hidden: true,
    empty: ({ statusEnabled }) =>
      statusEnabled
        ? "No monitored app fits this card: choose which it’s about in its settings."
        : "Status checks are off, or there are no apps to monitor.",
  },
  // What's wrong across the apps and the integrations, in one list (#1230).
  // No stock instance: admins alone get it unless it's set to more.
  {
    id: "attention",
    label: "Needs a look",
    blurb: "What’s down or worth a look, across your apps and integrations.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing to watch yet: it lists the apps with a status check, and your integrations.",
  },
  {
    id: "calendar",
    label: "Calendar",
    blurb: "Upcoming events from an iCal or CalDAV calendar, with holidays and announcements.",
    span: 24,
    hidden: false,
    titled: true,
    sized: true,
    empty: ({ address, beside, unanswered }) =>
      !address
        ? beside
          ? "It has no calendar address yet, and the rest of what it’s set to show isn’t coming up, or is on another calendar here."
          : "No calendar address yet: add it in its settings."
        : unanswered
          ? "It hadn’t answered when this page opened, and it’s set to hide when nothing’s coming up."
          : "Nothing’s coming up, and it’s set to hide then.",
  },
  // Ship dormant (hidden) so upgrades don't surprise existing dashboards; the
  // admin shows them from the layout editor or Admin → Boards & widgets.
  {
    id: "notes",
    label: "Notes",
    blurb: "A card of notes, written in markdown.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    empty: "The note is empty: write it in its settings.",
  },
  // A list the household shares (#1438). No stock instance: it's one to add.
  {
    id: "todo",
    label: "To-do list",
    blurb: "A list to share: anyone signed in who sees it can add to it and tick things off.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    // Always there, to add to.
    empty: "Nothing to show yet.",
  },
  {
    id: "feed",
    label: "RSS feed",
    blurb: "Latest headlines from RSS, Atom or JSON feeds.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    empty: "No feed addresses yet: add them in its settings.",
  },
  {
    id: "countdown",
    label: "Countdown",
    blurb: "Days to go until the dates you choose.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    empty: "No dates yet: add them in its settings.",
  },
  {
    id: "worldClocks",
    label: "World clocks",
    blurb: "The time in the other zones you follow.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    empty: "No time zones yet: add them in its settings.",
  },
  {
    id: "systemStats",
    label: "System stats",
    blurb: "CPU, memory and disk use of this server, and its load, temperature, network and uptime if you like.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    empty: "Nothing on it is switched on, or it couldn't be read on this server: check the server logs.",
  },
  // A service from Admin → Integrations as a tile, the same one that page
  // shows (#301). No stock instance: the admin adds one per
  // integration they want on a board.
  {
    id: "integration",
    label: "Integration",
    blurb: "One of your integrations, as a tile or a list.",
    span: 8,
    hidden: true,
    noStock: true,
    empty:
      "No integration picked, or it’s off: choose one in its settings, and set it up under Admin → Integrations.",
  },
  // The entities picked from a Home Assistant (#1233). No stock instance:
  // it's empty until some are.
  {
    id: "sensors",
    label: "Home Assistant sensors",
    blurb: "What the sensors, doors and locks you pick say just now.",
    span: 8,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing picked yet: choose what it shows in its settings, once Home Assistant is connected under Admin → Integrations.",
  },
  // Any JSON endpoint as a stat, gauge, rows or a list (#302). No stock
  // instance: it needs a URL first.
  {
    id: "api",
    label: "API",
    blurb: "A stat, gauge or list from any JSON endpoint.",
    span: 8,
    least: 4,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty:
      "No data yet: set its URL and fields in its settings, and check them with Test.",
  },
  // Another page in a frame (#1439). No stock instance: it needs an address.
  {
    id: "embed",
    label: "Embedded page",
    blurb: "Another page of yours in a frame: a graph, a map, a wiki page.",
    span: 12,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "No address yet: add the page's in its settings.",
  },
  // The Media page's rows as cards (#1202), for whoever the page is for. No
  // stock instance: they show nothing until the page is on.
  {
    id: "mediaAdded",
    label: "Added lately",
    blurb: "What’s new on Plex and Jellyfin, with posters.",
    span: 12,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing to show: the Media page is off, or no Plex or Jellyfin feeds it (Admin → General).",
  },
  {
    id: "mediaEpisodes",
    label: "This week’s episodes",
    blurb: "The episodes Sonarr expects this week.",
    span: 12,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing to show: the Media page is off, or no Sonarr feeds it (Admin → General).",
  },
  {
    id: "mediaFilms",
    label: "Films coming",
    blurb: "The films Radarr is waiting for, and when.",
    span: 12,
    hidden: true,
    titled: true,
    sized: true,
    noStock: true,
    empty: "Nothing to show: the Media page is off, or no Radarr feeds it (Admin → General).",
  },
  {
    id: "favorites",
    label: "Favorites",
    blurb: "The apps each visitor has pinned.",
    span: 24,
    hidden: false,
    cards: true,
    titled: true,
    sized: true,
    empty: "You haven't pinned any. Someone who has sees theirs here, and the cards after it lower down. A phone has it either way, to pin some from.",
  },
  {
    id: "apps",
    label: "Applications",
    blurb: "Your application tiles, all or one group.",
    span: 24,
    hidden: false,
    cards: true,
    titled: true,
    sized: true,
    empty: "No applications yet — add them in the admin portal.",
  },
  {
    id: "bookmarks",
    label: "Bookmarks",
    blurb: "Your bookmarks, grouped.",
    span: 24,
    hidden: false,
    cards: true,
    titled: true,
    sized: true,
    empty: "No bookmarks yet — add them in the admin portal.",
  },
] as const satisfies readonly WidgetDef[];

export type WidgetId = (typeof WIDGET_DEFS)[number]["id"];

// The ids as a tuple type, in table order (z.enum needs the literal tuple).
// Generic so the mapped type keeps the tuple shape.
type IdsOf<T extends readonly { id: string }[]> = {
  readonly [K in keyof T]: T[K] extends { id: infer I } ? I : never;
};
export const WIDGET_IDS = WIDGET_DEFS.map((d) => d.id) as unknown as IdsOf<typeof WIDGET_DEFS>;

const BY_ID = new Map<string, WidgetDef>(WIDGET_DEFS.map((d) => [d.id, d]));

export function widgetDef(id: WidgetId): WidgetDef {
  return BY_ID.get(id)!;
}

// The ids whose entry has `flag` set, in table order.
export function widgetsWith(
  flag: "cards" | "titled" | "sized"
): WidgetId[] {
  return WIDGET_DEFS.filter((d: WidgetDef) => d[flag]).map((d) => d.id);
}

// The edit-mode placeholder text for an empty widget cell.
export function emptyReason(id: WidgetId, ctx: EmptyContext): string {
  const { empty } = widgetDef(id);
  return typeof empty === "function" ? empty(ctx) : empty;
}
