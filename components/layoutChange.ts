import { GRID_COLUMNS, type LayoutWidget } from "@/lib/layout";
import type { EditableLayout } from "./useLayoutEditor";

// What an Undo or Redo in the layout editor did, in words for a screen
// reader (#1209): the layout it left set beside the one it made. A move,
// a resize, a card shown or hidden, or a spacing; else, plainly, "the last
// change". Positions count the cards on the live page, as moves are said.
// `onPage` says which cards the live page shows (not hidden, and not empty
// for want of content), as the editor's own counts go.
export function describeChange(
  before: EditableLayout,
  after: EditableLayout,
  labelFor: (w: LayoutWidget) => string,
  onPage: (w: LayoutWidget) => boolean = (w) => !w.hidden,
  // The cards selected, which one step past a single card reads as its move.
  group: readonly string[] = []
): string {
  if (after.scale !== before.scale) return `scale ${after.scale}%`;
  if (after.gap !== before.gap) return `card gap ${after.gap}px`;
  if (after.topGap !== before.topGap) return `top gap ${after.topGap}px`;
  const was = new Map(before.sections.map((w) => [w.id, w]));
  const live = after.sections.filter(onPage);
  const liveBefore = before.sections.filter(onPage).map((w) => w.id);
  // The same thing done to several at once (#830).
  const several = (of: (old: LayoutWidget, w: LayoutWidget) => boolean) => after.sections.filter((w) => was.has(w.id) && of(was.get(w.id)!, w));
  const flipped = several((old, w) => old.hidden !== w.hidden);
  if (flipped.length > 1 && flipped.every((w) => w.hidden === flipped[0].hidden)) return `${flipped.length} cards ${flipped[0].hidden ? "hidden" : "shown"}`;
  const wider = several((old, w) => old.span !== w.span);
  if (wider.length > 1) return `${wider.length} cards' width`;
  const taller = several((old, w) => old.height !== w.height);
  if (taller.length > 1) return `${taller.length} cards' height`;
  for (const w of after.sections) {
    const old = was.get(w.id);
    if (!old) return `${labelFor(w)} added`;
    if (old.hidden !== w.hidden) return w.hidden ? `${labelFor(w)} hidden` : `${labelFor(w)} shown`;
    if (old.span !== w.span) return `${labelFor(w)} width ${w.span} of ${GRID_COLUMNS} columns`;
    if (old.height !== w.height) return w.height === undefined ? `${labelFor(w)} height automatic` : `${labelFor(w)} height ${w.height} pixels`;
  }
  const now = after.sections.map((w) => w.id);
  for (const w of before.sections) if (!now.includes(w.id)) return `${labelFor(w)} removed`;
  const moved = live.flatMap((w, i) => (liveBefore.includes(w.id) && liveBefore.indexOf(w.id) !== i ? [{ w, i, d: Math.abs(liveBefore.indexOf(w.id) - i) }] : []));
  if (group.length > 1 && group.every((id) => moved.some((m) => m.w.id === id))) return `${group.length} cards' places`;
  // Two that changed places can't say which was moved; otherwise the one
  // that went furthest is.
  if (moved.length === 2 && moved[0].d === moved[1].d) return `${labelFor(moved[0].w)} and ${labelFor(moved[1].w)} swapped`;
  if (moved.length > 0) {
    const { w, i } = moved.reduce((best, m) => (m.d > best.d ? m : best));
    // One card's move leaves the others in their order; several moved
    // together (#830) don't.
    const others = (ids: string[]) => ids.filter((id) => id !== w.id).join("\n");
    if (liveBefore.length === live.length && others(liveBefore) !== others(live.map((x) => x.id))) return "several cards' places";
    return `${labelFor(w)} at position ${i + 1} of ${live.length}`;
  }
  return "the last change";
}
