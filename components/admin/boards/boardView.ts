export { onlyOn, shownElsewhere } from "@/lib/board-widgets";
import { type Board, type WidgetInstance } from "@/lib/schema";
import { GRID_COLUMNS, WIDTH_PRESETS, defaultSpanFor, resolveLayout, type LayoutWidget, type WidgetType } from "@/lib/layout";
import { NO_MEDIA_CARDS, isMediaCard, type MediaCardAudiences } from "@/lib/media-access";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { cardRange } from "@/lib/status";

// A board as the Boards & widgets page lists it (#588): its widgets in page
// order, then the ones it doesn't show. Plain functions over the stored
// layout, tested without a browser.

type Row = Board["layout"]["sections"][number];

// The board's widgets: the ones it shows, in the order the page lays them
// out; then the ones placed but hidden; then the ones it has never placed.
export function boardRows(board: Board, widgets: readonly WidgetInstance[]): LayoutWidget[] {
  const all = resolveLayout(board.layout.sections, widgets);
  return [...all.filter((w) => !w.hidden), ...all.filter((w) => w.hidden)];
}

// Show or hide a widget on a board. One it never placed joins the end, at
// its type's usual width.
export function withShown(rows: Row[], id: string, type: WidgetType, shown: boolean): Row[] {
  return rows.some((r) => r.widget === id)
    ? rows.map((r) => (r.widget === id ? { ...r, hidden: !shown } : r))
    : [...rows, { widget: id, span: defaultSpanFor(type), hidden: !shown }];
}

export function withSpan(rows: Row[], id: string, type: WidgetType, span: number): Row[] {
  return rows.some((r) => r.widget === id)
    ? rows.map((r) => (r.widget === id ? { ...r, span } : r))
    : [...rows, { widget: id, span, hidden: true }];
}

// Move a shown widget among the shown ones: `to` is its new place in page
// order. Hidden rows keep their places after them.
export function withPlace(rows: Row[], shownIds: readonly string[], id: string, to: number): Row[] {
  const from = shownIds.indexOf(id);
  if (from < 0 || to < 0 || to >= shownIds.length || from === to) return rows;
  const order = [...shownIds];
  order.splice(from, 1);
  order.splice(to, 0, id);
  const byId = new Map(rows.map((r) => [r.widget, r]));
  const shown = order.map((w) => byId.get(w)).filter((r): r is Row => !!r);
  const rest = rows.filter((r) => !order.includes(r.widget));
  return [...shown, ...rest];
}

// The widths offered, as the board's own editor has them.
export const WIDTHS = WIDTH_PRESETS;

export function widthLabel(span: number): string {
  return WIDTHS.find((w) => w.span === span)?.label ?? `${span} of ${GRID_COLUMNS} columns`;
}

const defOf = (type: WidgetType) => WIDGET_DEFS.find((d) => d.id === type);
export const typeLabel = (type: WidgetType): string => defOf(type)?.label ?? type;

// The choice to delete them with it, in words.
export const alsoTheirCards = (count: number) => (count === 1 ? "Also delete its one card that's on no other board" : `Also delete its ${count} cards that are on no other board`);

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Who an integration or API tile is for, when that's more than admins, as
// its Who sees it says (#1165's try-out: "Plex 2" and "Plex 3" read the
// same until each was opened). Admins only, the default, goes unsaid.
const FOR = { admin: null, members: "for members", public: "for everyone", nobody: "for nobody yet" } as const;
// A card of the Media page's is for the page's audience (#1202): `media`.
export function visibilityOf(w: WidgetInstance | undefined, media: MediaCardAudiences = NO_MEDIA_CARDS): keyof typeof FOR | undefined {
  if (w?.type === "integration" || w?.type === "api") return w.visibility;
  if (!w || !isMediaCard(w.type)) return undefined;
  const audience = media[w.type];
  return audience === "everyone" ? "public" : audience === "members" ? "members" : "nobody";
}

// The same for one widget, or nothing where there's nothing to choose, for
// the layout editor's tray (#1182).
export const forWhom = (w: { type: string; visibility?: string } | undefined): string | null =>
  w && (w.type === "integration" || w.type === "api") ? (FOR[(w.visibility ?? "admin") as keyof typeof FOR] ?? "for admins") : null;

// What a weather card has with the weather now (#1226), which tells two of
// them apart: "next 12 hours".
export function weatherAhead(w: WidgetInstance | undefined): string | null {
  if (w?.type !== "weather" || w.show === "now") return null;
  return w.show === "hours" ? `next ${w.hours} hours` : `${w.days} days`;
}

// And a status card, where it's more than its line (#1227): "list", over
// what, and the group, the tag or the apps it's about.
export function statusShows(w: WidgetInstance | undefined, groups: readonly { id: string; name: string }[] = []): string | null {
  if (w?.type !== "status") return null;
  const { group, tag, apps } = w.filter;
  const about =
    apps.length > 0
      ? [apps.length === 1 ? "one app" : `${apps.length} apps`]
      : [group && (groups.find((g) => g.id === group)?.name ?? "a group that’s gone"), tag && `#${tag}`];
  const parts = [w.view === "list" ? `list, uptime over ${cardRange(w.range).label}` : null, ...about];
  return parts.filter(Boolean).join(" · ") || null;
}

// One line for a widget's row: what kind it is (when its name doesn't already
// say), what's in it (`has`), who it's for when that's more than admins, and how it sits on the
// board. One the board doesn't show says where it is shown instead, or what
// it is.
export function rowLine(w: LayoutWidget, label: string, elsewhere: readonly string[] = [], visibility?: keyof typeof FOR, has: string | null = null): string {
  const kind = label === typeLabel(w.type) ? null : typeLabel(w.type);
  const who = visibility ? FOR[visibility] : null;
  const parts = w.hidden
    ? [kind, has, who, elsewhere.length > 0 ? `on ${elsewhere.join(", ")}` : (defOf(w.type)?.blurb ?? "not on this board")]
    : [kind, has, who, `${widthLabel(w.span).toLowerCase()} width`, elsewhere.length > 0 ? `also on ${elsewhere.join(", ")}` : null];
  return sentence(parts.filter(Boolean).join(" · "));
}
