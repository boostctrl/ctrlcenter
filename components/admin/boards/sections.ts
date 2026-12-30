import { flowOf, inArea, movedToArea, settledAreas, NEW_AREA_TITLE, type Area } from "@/lib/areas";
import { type Board } from "@/lib/schema";
import { inOrder } from "./boardView";

// A board's sections (#829) as Boards & widgets changes them (#1313), over the
// stored layout: what the board's own editor does with them, less its undo.

type Layout = Board["layout"];
const kept = (prev: Layout, next: Partial<Layout>): Layout => settledAreas(prev, { ...prev, ...next }, (r: Layout["sections"][number]) => r.widget);

// A widget into a section, or, for null, into none.
export const withSection = (layout: Layout, id: string, area: string | null): Layout =>
  kept(layout, { sections: movedToArea(layout.sections, (r) => r.widget === id, area) });

// A new section of one widget, where it is.
export const withNewSection = (layout: Layout, id: string, area: string): Layout =>
  kept(layout, {
    areas: [...(layout.areas ?? []), { id: area, title: NEW_AREA_TITLE }],
    sections: layout.sections.map((r) => (r.widget === id ? inArea(r, area) : r)),
  });

const edited = (layout: Layout, area: string, edit: (a: Area) => Area): Layout => ({ ...layout, areas: layout.areas?.map((a) => (a.id === area ? edit(a) : a)) });
export const withSectionTitle = (layout: Layout, area: string, title: string): Layout => edited(layout, area, (a) => ({ ...a, title }));
export const withSectionClosed = (layout: Layout, area: string, closed: boolean): Layout =>
  edited(layout, area, ({ id, title }) => (closed ? { id, title, collapsed: true } : { id, title }));

// The section gone, and its widgets where they were.
export const withoutSection = (layout: Layout, area: string): Layout =>
  kept(layout, { sections: layout.sections.map((r) => (r.area === area ? inArea(r, null) : r)) });

type Shown = { id: string; area?: string };
// What the shown widgets are with a section a place up or down, past a widget
// or another section whole; none at an end.
function moved(shown: readonly Shown[], area: string, dir: 1 | -1): Shown[] | null {
  const items = flowOf(shown, (w) => w);
  const at = items.findIndex((i) => i.area === area);
  if (at < 0 || !items[at + dir]) return null;
  [items[at], items[at + dir]] = [items[at + dir], items[at]];
  return items.flatMap((i) => i.cards);
}
export const canMoveSection = (shown: readonly Shown[], area: string, dir: 1 | -1): boolean => moved(shown, area, dir) !== null;
export function withSectionMoved(layout: Layout, shown: readonly Shown[], area: string, dir: 1 | -1): Layout {
  const next = moved(shown, area, dir);
  if (!next) return layout;
  const its = new Set(shown.filter((w) => w.area === area).map((w) => w.id));
  return kept(layout, { sections: inOrder(layout.sections, next.map((w) => w.id), its) });
}
