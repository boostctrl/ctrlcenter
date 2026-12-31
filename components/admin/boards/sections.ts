import { flowOf, inArea, movedToArea, settledAreas, NEW_AREA_TITLE, type Area } from "@/lib/areas";
import { type Board } from "@/lib/schema";
import { inOrder } from "./boardView";

// A board's sections (#829) as Boards & widgets changes them (#1313), over the
// stored layout: what the board's own editor does with them, less its undo.

type Layout = Board["layout"];
const kept = (prev: Layout, next: Partial<Layout>): Layout => settledAreas(prev, { ...prev, ...next }, (r: Layout["sections"][number]) => r.widget);

type Shown = { id: string; area?: string };
// Where a shown widget is, or could be: how many of the others are before it,
// and the section it's in there.
export type Place = { at: number; area: string | null };
const placeNow = (shown: readonly Shown[], from: number): Place => ({ at: from, area: shown[from].area ?? null });
const otherThan = (a: Place, b: Place): Place | null => (a.at === b.at && a.area === b.area ? null : a);

// What a dragged row is held over: a half of another row, the top of a
// section's title, or what's after them all.
export type Over = { row: number; half: "top" | "bottom" } | { title: string } | "end";
// Where it lands then, or null where that's where it is. It goes by the rule of
// the board's own editor (#829): into the section it's held over, and out of
// the one it was in.
export function placeOver(shown: readonly Shown[], from: number, over: Over): Place | null {
  const before = (row: number) => (row > from ? row - 1 : row);
  if (over === "end") return otherThan({ at: shown.length - 1, area: null }, placeNow(shown, from));
  if ("title" in over) return otherThan({ at: before(shown.findIndex((w) => w.area === over.title)), area: null }, placeNow(shown, from));
  if (over.row === from) return null;
  return otherThan({ at: before(over.row) + (over.half === "bottom" ? 1 : 0), area: shown[over.row].area ?? null }, placeNow(shown, from));
}

// The next place up or down for a row's menu, through every one it could be
// dragged to: into a section, along it and out again. The only one its section
// shows comes out where it is, either way, and the section goes with it.
export function placeBeside(shown: readonly Shown[], from: number, dir: 1 | -1): Place | null {
  const its = shown[from].area;
  if (its && shown.every((w, i) => i === from || w.area !== its)) return { at: from, area: null };
  let at = 0;
  const places = flowOf(shown.toSpliced(from, 1), (w) => w).flatMap(({ area, cards }): Place[] => {
    const start = at;
    at += cards.length;
    return [{ at: start, area: null }, ...(area === null ? [] : Array.from({ length: cards.length + 1 }, (_, n) => ({ at: start + n, area })))];
  });
  places.push({ at, area: null });
  const now = places.findIndex((p) => !otherThan(p, placeNow(shown, from)));
  return now < 0 ? null : (places[now + dir] ?? null);
}

// The top or the end, of its section for one in one.
export function placeAtEnd(shown: readonly Shown[], from: number, end: "top" | "end"): Place | null {
  const { area } = shown[from];
  const [first, last] = area ? [shown.findIndex((w) => w.area === area), shown.findLastIndex((w) => w.area === area)] : [0, shown.length - 1];
  return otherThan({ at: end === "top" ? first : last, area: area ?? null }, placeNow(shown, from));
}

export function withPlaced(layout: Layout, shown: readonly Shown[], id: string, { at, area }: Place): Layout {
  const order = shown.map((w) => w.id).filter((w) => w !== id);
  order.splice(at, 0, id);
  return kept(layout, { sections: inOrder(layout.sections.map((r) => (r.widget === id ? inArea(r, area) : r)), order, new Set([id])) });
}

// The sections the board shows: those with a widget it does.
export const sectionsShown = ({ areas, sections }: Layout): Area[] => (areas ?? []).filter((a) => sections.some((r) => r.area === a.id && !r.hidden));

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

// A section that's gone, as `was` had it, back with its widgets, after what
// they came after there. One with only what the board doesn't show left in it
// is still stored.
export function withSectionBack(layout: Layout, was: Layout, area: string): Layout {
  const at = was.areas?.findIndex((a) => a.id === area) ?? -1;
  if (at < 0) return layout;
  const areas = layout.areas ?? [];
  const its = new Set(was.sections.filter((r) => r.area === area).map((r) => r.widget));
  const rest = layout.sections.filter((r) => !its.has(r.widget));
  const first = was.sections.findIndex((r) => its.has(r.widget));
  const before = was.sections.slice(0, first).findLast((r) => rest.some((x) => x.widget === r.widget));
  const back = was.sections.flatMap((r) => (its.has(r.widget) ? layout.sections.filter((x) => x.widget === r.widget) : []));
  return kept(layout, {
    areas: areas.some((a) => a.id === area) ? areas : areas.toSpliced(at, 0, was.areas![at]),
    sections: rest.toSpliced(before ? rest.findIndex((r) => r.widget === before.widget) + 1 : 0, 0, ...back.map((r) => inArea(r, area))),
  });
}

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
