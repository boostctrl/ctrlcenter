import { areasUsed, gathered, inKnownAreas, type Area } from "./areas";
import { sameValue } from "./same-value";
import { LEAST_SPAN, WIDGET_DEFS, WIDGET_IDS, widgetDef, widgetsWith, type WidgetDef } from "./widgets/defs";

// The home-page widgets the admin can arrange on the dashboard's 24-column flow
// grid. Every widget has a position (its place in the ordered list), a column
// span (1–24) and a hidden flag; heights stay content-driven and rows pack
// automatically — there is no pinned x/y placement.

// The widget types, labels, defaults and capability lists below are derived
// from the widget registry (lib/widgets/defs.ts, #285) — add a widget there.
// What's placed on the grid is an instance of a type (#297): the layout names
// instances by id, and an instance's type decides how it renders.
export const WIDGET_TYPES = WIDGET_IDS;

export type WidgetType = (typeof WIDGET_TYPES)[number];

export const GRID_COLUMNS = 24;

// How many cards a widget's inner grid may show side by side (apps/bookmarks/
// favorites). `cards` on a layout entry is an explicit override; absent means
// "auto" — derived from the widget's span (see cardGridClass in Dashboard).
export const MAX_CARD_COLUMNS = 4;
export const CARD_WIDGET_TYPES: readonly WidgetType[] = widgetsWith("cards");

// Widgets that render a section heading (the shared SectionTitle) and so can
// have it toggled off per-widget from the layout editor (see `hideLabel`). The
// header widgets, search and the split clock and weather have no heading, and
// a status card has one or not by its settings (components/widgets/sizing.ts).
export const TITLED_WIDGET_TYPES: readonly WidgetType[] = widgetsWith("titled");

// The content/list widgets. When given an explicit `height` these scroll their
// overflow; the others (header widgets, search) center their content in the
// set height instead, so sizing the greeting/header card restores the classic
// centered header. Any widget can take a height — this set only decides
// scroll-vs-center behavior.
export const SIZED_WIDGET_TYPES: readonly WidgetType[] = widgetsWith("sized");

// The widths offered by name, as shares of the board's 24 columns: one press
// each in the board's editor (#1211) and on Admin → Boards & widgets.
export const WIDTH_PRESETS = [
  { span: 6, label: "A quarter", short: "¼" },
  { span: 8, label: "A third", short: "⅓" },
  { span: 12, label: "Half", short: "½" },
  { span: 16, label: "Two thirds", short: "⅔" },
  { span: 24, label: "Full", short: "Full" },
] as const;

// The least the editor makes a card (#1386): what its kind still reads at, as
// a calendar an eighth of the board wide was a column of dots. One stored
// narrower, as a board may have it, keeps its width until it's widened. Of a
// card whose kind isn't said, as wide as any may be.
const MIN_WIDGET_SPAN = Math.min(...WIDGET_DEFS.map((d: WidgetDef) => d.least ?? LEAST_SPAN));
export const leastSpan = (span: number, type?: WidgetType): number => Math.min(type ? (widgetDef(type).least ?? LEAST_SPAN) : MIN_WIDGET_SPAN, span);
export const spanWithin = (to: number, from: number, type?: WidgetType): number => Math.min(GRID_COLUMNS, Math.max(leastSpan(from, type), to));

// Per-widget explicit height (px): the card is exactly this tall — taller than
// its content (breathing room / a header band) or shorter (content scrolls or
// is clipped). Absent = auto (content height). Available on every widget.
export const MIN_WIDGET_HEIGHT = 80;
export const MAX_WIDGET_HEIGHT = 800;
export const DEFAULT_WIDGET_HEIGHT = 320;
export const WIDGET_HEIGHT_STEP = 20;

// Per-widget extra space around a card (px), on top of the grid gap — for
// deliberately spacing one card from its neighbours on any side (e.g. above the
// header, or beside a card sharing its row). Each side is independent; absent =
// none on that side.
export const MAX_WIDGET_SPACE = 200;
export const WIDGET_SPACE_STEP = 8;
// The sides a card's `space` can carry, in the order the editor's directional
// control lays them out.
export const SPACE_SIDES = ["top", "right", "bottom", "left"] as const;
export type SpaceSide = (typeof SPACE_SIDES)[number];
export type WidgetSpace = Partial<Record<SpaceSide, number>>;

// The grid's vertical gap between cards (px). One value for the whole board,
// tunable from the edit toolbar. Column spacing stays fixed.
export const MIN_GRID_GAP = 0;
export const MAX_GRID_GAP = 96;
export const DEFAULT_GRID_GAP = 32;
export const GRID_GAP_STEP = 4;

// The page's gap above the first row of widgets (px), tunable from the edit
// toolbar. One stored value: it applies as-is on large screens and is capped
// at the small-screen stock value below them (small screens rarely want more
// air — the stock spacing already stepped down the same way). The default
// reproduces the stock 48px/64px pair exactly, so dashboards saved before the
// control existed don't shift.
export const MIN_TOP_GAP = 0;
export const MAX_TOP_GAP = 160;
export const DEFAULT_TOP_GAP = 64;
export const SMALL_TOP_GAP_CAP = 48;
export const TOP_GAP_STEP = 8;

// The top gap actually used below the lg breakpoint for a stored value.
export const smallScreenTopGap = (topGap: number): number =>
  Math.min(topGap, SMALL_TOP_GAP_CAP);

// Site-wide UI scale (percent), rendered as font-size on <html>: the whole UI
// is rem-based, so one percentage scales text, paddings and cards uniformly.
export const MIN_UI_SCALE = 70;
export const MAX_UI_SCALE = 150;
export const DEFAULT_UI_SCALE = 100;
export const UI_SCALE_STEP = 5;

// One placed widget, resolved: the instance (`id`) and its type, plus where
// and how it sits on the grid.
export type LayoutWidget = {
  id: string;
  type: WidgetType;
  span: number;
  hidden: boolean;
  cards?: number;
  hideLabel?: boolean;
  height?: number;
  space?: WidgetSpace;
  // The section it's in (#829), by its id.
  area?: string;
};

// A layout row as stored and sent: the instance by id, and the placement.
export type LayoutSectionRow = Omit<LayoutWidget, "id" | "type"> & { widget: string };

// A card's place in the phone's own arrangement (#828), as stored: the order
// of the list, and whether a phone shows it.
export type PhoneRow = { widget: string; hidden?: boolean };

export const WIDGET_LABELS = Object.fromEntries(
  WIDGET_DEFS.map((d) => [d.id, d.label])
) as Record<WidgetType, string>;

const DEFAULT_BY_TYPE = Object.fromEntries(
  WIDGET_DEFS.map((d: WidgetDef) => [d.id, d])
) as Record<WidgetType, WidgetDef>;

export function defaultSpanFor(type: WidgetType): number {
  return DEFAULT_BY_TYPE[type].span;
}

// The stock arrangement, over the stock instances (one per type, each named
// after its type): greeting beside the header card up top, the body widgets
// full-width below, the optional ones hidden. Registry order and defaults.
export const DEFAULT_SECTIONS: LayoutSectionRow[] = (WIDGET_DEFS as readonly WidgetDef[])
  .filter((d) => !d.noStock)
  .map((d: WidgetDef) => ({
  widget: d.id,
  span: d.span,
  hidden: d.hidden,
}));

// Where something the board's full width can go among cards of these widths
// without parting two that are side by side: before the first of each row, and
// at the end. As indexes into them.
export function betweenRows(widgets: readonly { span: number }[], columns: number = GRID_COLUMNS): number[] {
  const at: number[] = [];
  let col = 0;
  widgets.forEach((w, i) => {
    const span = Math.min(columns, Math.max(1, w.span));
    if (col + span > columns) col = 0; // doesn't fit — wraps to a new row
    if (col === 0) at.push(i);
    col = (col + span) % columns;
  });
  return [...at, widgets.length];
}

// How many of a tablet's two columns each of these cards has, held upright
// (#1173): one for a card that's at most half of a wide screen, else both.
// One alone between wider ones has both, as nothing can go beside it.
// `fill`: the last of several with a wider one after them, which may take
// the whole row too where the columns are level by then (packGrid, which has
// their heights), rather than leave half of it empty.
export function tabletPlaces(widgets: readonly { span: number }[]): { span: 1 | 2; fill: boolean }[] {
  const narrow = (i: number) => i >= 0 && i < widgets.length && widgets[i].span <= GRID_COLUMNS / 2;
  return widgets.map((_, i) => ({
    span: narrow(i) && (narrow(i - 1) || narrow(i + 1)) ? 1 : 2,
    fill: narrow(i) && narrow(i - 1) && !narrow(i + 1) && i < widgets.length - 1,
  }));
}

const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

function coerceSpace(v: unknown): WidgetSpace | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const raw = v as Record<string, unknown>;
  const out: WidgetSpace = {};
  for (const side of SPACE_SIDES) {
    if (isInt(raw[side], 1, MAX_WIDGET_SPACE)) out[side] = raw[side] as number;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// The arrangement to render (#297): the saved rows in order, each bound to its
// instance, then every instance no row places, appended hidden (the editor's
// tray, where a widget added in Settings waits to be shown). A row naming an
// instance that's gone, or one already placed, is skipped. A bad span falls
// back to the type's default; a missing or bad `hidden` means shown, not the
// type's default, since the row places it (only a hand-edited file has such
// a row); the other placement values are left out when bad. A section's cards
// (#829) come together, and one naming a section that isn't there is a card
// like any other. Pure.
export function resolveLayout(
  sections: readonly Partial<Record<keyof LayoutSectionRow, unknown>>[] | undefined,
  instances: readonly { id: string; type: WidgetType }[],
  areas: readonly Area[] = []
): LayoutWidget[] {
  const known = new Set<unknown>(areas.map((a) => a.id));
  const typeOf = new Map(instances.map((i) => [i.id, i.type]));
  const placed = new Set<string>();
  const out: LayoutWidget[] = [];
  for (const row of sections ?? []) {
    const id = row?.widget;
    if (typeof id !== "string") continue;
    const type = typeOf.get(id);
    if (!type || placed.has(id)) continue;
    placed.add(id);
    const space = coerceSpace(row.space);
    out.push({
      id,
      type,
      span: isInt(row.span, 1, GRID_COLUMNS) ? row.span : defaultSpanFor(type),
      hidden: typeof row.hidden === "boolean" ? row.hidden : false,
      ...(isInt(row.cards, 1, MAX_CARD_COLUMNS) ? { cards: row.cards } : {}),
      ...(typeof row.hideLabel === "boolean" ? { hideLabel: row.hideLabel } : {}),
      ...(isInt(row.height, MIN_WIDGET_HEIGHT, MAX_WIDGET_HEIGHT) ? { height: row.height } : {}),
      ...(space ? { space } : {}),
      ...(known.has(row.area) ? { area: row.area as string } : {}),
    });
  }
  for (const { id, type } of instances) {
    if (!placed.has(id)) out.push({ id, type, span: defaultSpanFor(type), hidden: true });
  }
  return gathered(out);
}

// The cards of a board as a phone has them (#828): the ones the board shows,
// in the phone's own order where it has one, each hidden or not there. A card
// the list doesn't name (added to the board since) comes after those it does;
// one it names that the board doesn't show isn't on a phone either, so what a
// phone gets is never more than the board has. Without a list, the board's
// own order. A section (#829) is one there too, where the phone has the first
// of its cards. Pure.
export function phoneWidgets(widgets: readonly LayoutWidget[], phone: readonly PhoneRow[] | undefined): LayoutWidget[] {
  const shown = new Map(widgets.filter((w) => !w.hidden).map((w) => [w.id, w]));
  const out: LayoutWidget[] = [];
  for (const row of phone ?? []) {
    const w = shown.get(row.widget);
    if (!w) continue;
    shown.delete(row.widget);
    out.push(row.hidden ? { ...w, hidden: true } : w);
  }
  return gathered([...out, ...shown.values()]);
}

// The list to store once a phone's cards have been arranged, `next` as
// phoneWidgets gives them. The board's own order with nothing hidden is
// nothing of the phone's own, so there's no list then and it follows the
// board again. A card named before that the board doesn't show now keeps its
// place, after the card it followed, for when it's shown again.
export function phoneRows(widgets: readonly LayoutWidget[], before: readonly PhoneRow[] | undefined, next: readonly LayoutWidget[]): PhoneRow[] | undefined {
  const board = widgets.filter((w) => !w.hidden).map((w) => w.id);
  if (next.length === board.length && next.every((w, i) => !w.hidden && w.id === board[i])) return undefined;
  const rows: PhoneRow[] = next.map((w) => (w.hidden ? { widget: w.id, hidden: true } : { widget: w.id }));
  const there = new Set(widgets.map((w) => w.id));
  const placed = new Set(rows.map((r) => r.widget));
  let after = -1;
  for (const row of before ?? []) {
    if (!placed.has(row.widget) && there.has(row.widget)) {
      placed.add(row.widget);
      rows.splice(after + 1, 0, row);
    }
    const at = rows.findIndex((r) => r.widget === row.widget);
    if (at >= 0) after = at;
  }
  return rows;
}

// A phone's list as one viewer's page gets it: the cards they're given, and
// not a word of one they aren't, whose id can say what it is.
export function phoneFor(phone: PhoneRow[] | undefined, given: ReadonlySet<string>): PhoneRow[] | undefined {
  const rows = phone?.filter((r) => given.has(r.widget)) ?? [];
  return rows.length > 0 ? rows : undefined;
}

// A board's arrangement without some cards, deleted for good: neither its
// rows nor the phone's list names them any more, and a section with none left
// goes with them.
export function withoutWidgets<L extends { sections: { widget: string; area?: string }[]; phone?: PhoneRow[]; areas?: Area[] }>(layout: L, gone: ReadonlySet<string>): L {
  const kept = { ...layout, sections: layout.sections.filter((r) => !gone.has(r.widget)) };
  if (layout.phone) {
    const phone = layout.phone.filter((r) => !gone.has(r.widget));
    if (phone.length > 0) kept.phone = phone;
    else delete kept.phone;
  }
  if (layout.areas) {
    const areas = areasUsed(layout.areas, kept.sections);
    if (areas) kept.areas = areas;
    else delete kept.areas;
  }
  return kept;
}

// `list` with those of `was` that `back` names and it hasn't got, each after
// the one it came after there.
export function putBack<T>(list: readonly T[], was: readonly T[], idOf: (item: T) => string, back: ReadonlySet<string>): T[] {
  const next = [...list];
  const there = new Set(next.map(idOf));
  let after = -1;
  for (const item of was) {
    const id = idOf(item);
    if (back.has(id) && !there.has(id)) {
      there.add(id);
      next.splice(after + 1, 0, item);
    }
    const at = next.findIndex((x) => idOf(x) === id);
    if (at >= 0) after = at;
  }
  return next;
}

// withoutWidgets undone (#1527): the cards' rows as `was` had them, among what
// the arrangement is by now, and the sections that went with them. A phone's
// list made since is left as it is: a card it doesn't name follows the board.
export function withWidgetsBack<L extends { sections: { widget: string; area?: string }[]; phone?: PhoneRow[]; areas?: Area[] }>(layout: L, was: L, back: ReadonlySet<string>): L {
  const sections = putBack(layout.sections, was.sections, (r) => r.widget, back);
  const areas = areasUsed(putBack(layout.areas ?? [], was.areas ?? [], (a) => a.id, new Set(was.areas?.map((a) => a.id))), sections);
  const left = was.phone?.some((r) => !back.has(r.widget));
  const phone = was.phone && (layout.phone || !left) ? putBack(layout.phone ?? [], was.phone, (r) => r.widget, back) : layout.phone;
  const next = { ...layout, sections: inKnownAreas(sections, areas) };
  if (areas) next.areas = areas;
  else delete next.areas;
  if (phone && phone.length > 0) next.phone = phone;
  return next;
}

// The rows to store for a resolved arrangement.
export function toSections(widgets: readonly LayoutWidget[]): LayoutSectionRow[] {
  return widgets.map(({ id, type: _type, ...rest }) => {
    void _type;
    return { widget: id, ...rest };
  });
}

// The layout editor's save for one board (#396): of its rows, the phone's
// list (#828) and its sections (#829), each null for none, and the site-wide
// scale, gap and top gap, only what differs from what the editor loaded. A
// tab opened before a phone had its own would take it away with its next
// save, and a card moved on phones put back the wide screen another tab had
// changed. The editor used to send its snapshot of all three page-level
// values with every board save, so
// switching boards inside the debounce of a Scale change had the next
// board's editor write the old scale back. `unsure` is what saves that failed
// held, which may have been stored all the same and only the answer lost: what
// differs from one of them is sent too.
type EditorLayout = { sections: unknown; phone?: PhoneRow[]; areas?: Area[]; scale: number; gap: number; topGap: number };
type LayoutPatch<L extends EditorLayout> = Partial<Pick<L, "sections" | "scale" | "gap" | "topGap">> & { phone?: PhoneRow[] | null; areas?: Area[] | null };
export function boardLayoutPatch<L extends EditorLayout>(
  loaded: EditorLayout,
  layout: L,
  unsure: readonly EditorLayout[] = []
): LayoutPatch<L> {
  const out: LayoutPatch<L> = {};
  const goes = (key: keyof EditorLayout) => [loaded, ...unsure].some((l) => !sameValue(layout[key], l[key]));
  if (goes("sections")) out.sections = layout.sections;
  if (goes("phone")) out.phone = layout.phone ?? null;
  if (goes("areas")) out.areas = layout.areas ?? null;
  for (const key of ["scale", "gap", "topGap"] as const) {
    if (goes(key)) out[key] = layout[key];
  }
  return out;
}
