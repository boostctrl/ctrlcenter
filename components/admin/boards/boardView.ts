import { boardName, type Board, type WidgetInstance } from "@/lib/schema";
import { GRID_COLUMNS, defaultSpanFor, resolveLayout, type LayoutWidget, type WidgetType } from "@/lib/layout";
import { WIDGET_DEFS } from "@/lib/widgets/defs";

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

// The widths offered, as shares of the board's 24 columns.
export const WIDTHS = [
  { span: 8, label: "A third" },
  { span: 12, label: "Half" },
  { span: 16, label: "Two thirds" },
  { span: GRID_COLUMNS, label: "Full" },
] as const;

export function widthLabel(span: number): string {
  return WIDTHS.find((w) => w.span === span)?.label ?? `${span} of ${GRID_COLUMNS} columns`;
}

const defOf = (type: WidgetType) => WIDGET_DEFS.find((d) => d.id === type);
export const typeLabel = (type: WidgetType): string => defOf(type)?.label ?? type;

// The other boards that show a widget, by name.
export function shownElsewhere(id: string, boards: readonly Board[], except: string): string[] {
  return boards
    .filter((b) => b.id !== except && b.layout.sections.some((r) => r.widget === id && !r.hidden))
    .map((b) => boardName(b));
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// One line for a widget's row: what kind it is (when its name doesn't already
// say), and how it sits on the board. One the board doesn't show says where
// it is shown instead, or what it is.
export function rowLine(w: LayoutWidget, label: string, elsewhere: readonly string[] = []): string {
  const kind = label === typeLabel(w.type) ? null : typeLabel(w.type);
  const parts = w.hidden
    ? [kind, elsewhere.length > 0 ? `on ${elsewhere.join(", ")}` : (defOf(w.type)?.blurb ?? "not on this board")]
    : [kind, `${widthLabel(w.span).toLowerCase()} width`, elsewhere.length > 0 ? `also on ${elsewhere.join(", ")}` : null];
  return sentence(parts.filter(Boolean).join(" · "));
}
