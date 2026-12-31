import { GRID_COLUMNS, phoneWidgets, type LayoutWidget } from "@/lib/layout";
import { flowOf } from "@/lib/areas";
import { sameValue } from "@/lib/same-value";
import type { EditableLayout } from "./useLayoutEditor";

// What an Undo or Redo in the layout editor did, in words for a screen
// reader (#1209): the layout it left set beside the one it made. A move,
// a resize, a card shown or hidden, or a spacing; else, plainly, "the last
// change". It's what the layout now is, which it was before, and is said as
// that, in a sentence of its own with "again" (#1325): "Undid: Media hidden",
// after Show, read as the opposite of what had been done, and "Undid:
// Bookmarks out of Films" as what had been undone. Positions
// count the cards on the live page, as moves are said. `onPage` says which
// cards the live page shows (not hidden, and not empty for want of content),
// as the editor's own counts go.
export function describeChange(
  before: EditableLayout,
  after: EditableLayout,
  labelFor: (w: LayoutWidget) => string,
  onPage: (w: LayoutWidget) => boolean = (w) => !w.hidden,
  // The cards selected, which one step past a single card reads as its move.
  group: readonly string[] = [],
  // By Redo: what it did wasn't back (#1250).
  redone = false
): string {
  const swapped = `have swapped ${redone ? "again" : "back"}`;
  if (after.scale !== before.scale) return `the scale is ${after.scale}% again`;
  if (after.gap !== before.gap) return `the card gap is ${after.gap}px again`;
  if (after.topGap !== before.topGap) return `the top gap is ${after.topGap}px again`;
  // A phone's own arrangement alone (#828): the same, of the cards it has.
  if (!sameValue(after.phone, before.phone) && sameValue(after.sections, before.sections)) {
    const onPhone = (l: EditableLayout): EditableLayout => ({ ...l, sections: phoneWidgets(l.sections, l.phone), phone: undefined });
    if (!after.phone) return "phones follow the wide screen again";
    // A whole arrangement back after Reset phone layout, not the one card
    // that comes first.
    const [was, now] = [onPhone(before).sections, onPhone(after).sections];
    const flips = now.filter((w) => was.find((x) => x.id === w.id)?.hidden !== w.hidden).length;
    const sorted = was.every((w, i) => w.id === now[i]?.id);
    if (!before.phone && flips + (sorted ? 0 : 1) > 1) return "phones have their own arrangement again";
    return `on phones, ${describeChange(onPhone(before), onPhone(after), labelFor, onPage, group, redone)}`;
  }
  // A section (#829) made, gone, named or folded; then a card in or out of
  // one.
  const had = new Map(before.areas?.map((a) => [a.id, a]));
  const has = new Map(after.areas?.map((a) => [a.id, a]));
  const was = new Map(before.sections.map((w) => [w.id, w]));
  const back = (after.areas ?? []).filter((a) => !had.has(a.id));
  const gone = (before.areas ?? []).filter((a) => !has.has(a.id));
  if (back.length + gone.length > 0) {
    const titles = (back.length > 0 ? back : gone).map((a) => a.title);
    const one = titles.length === 1;
    // Reset's and Revert's go with the rest of what they changed.
    const more = (back.length > 0 && gone.length > 0) || after.sections.some((w) => ["span", "height", "hidden"].some((k) => was.get(w.id)?.[k as "span"] !== w[k as "span"]));
    return `${titles.join(" and ")} ${back.length > 0 ? (one ? "is a section again" : "are sections again") : one ? "is no longer a section" : "are no longer sections"}${more ? ", and more changed with it" : ""}`;
  }
  for (const [id, a] of has) {
    if (a.title !== had.get(id)!.title) return `the section is named ${a.title} again`;
    if (!a.collapsed !== !had.get(id)!.collapsed) return `${a.title} starts ${a.collapsed ? "closed" : "open"} again`;
  }
  const live = after.sections.filter(onPage);
  const liveBefore = before.sections.filter(onPage).map((w) => w.id);
  // The same thing done to several at once (#830).
  const several = (of: (old: LayoutWidget, w: LayoutWidget) => boolean) => after.sections.filter((w) => was.has(w.id) && of(was.get(w.id)!, w));
  const other = several((old, w) => old.area !== w.area);
  if (other.length > 0) {
    const who = other.length > 1 ? `${other.length} cards` : labelFor(other[0]);
    const to = has.get(other[0].area ?? "");
    const are = other.length > 1 ? "are" : "is";
    return to ? `${who} ${are} in ${to.title} again` : `${who} ${are} out of ${had.get(was.get(other[0].id)?.area ?? "")?.title ?? "a section"} again`;
  }
  const flipped = several((old, w) => old.hidden !== w.hidden);
  // "Now", as a card added and taken back had never been hidden before.
  const flip = (hidden: boolean, one = true) => (hidden ? `${one ? "is" : "are"} hidden now` : "shown again");
  if (flipped.length > 0 && flipped.every((w) => w.hidden === flipped[0].hidden)) {
    // A whole section, hidden or shown as one.
    const area = has.get(flipped[0].area ?? "");
    const all = after.sections.filter((w) => w.area === flipped[0].area);
    if (area && all.length === flipped.length) return `${area.title} ${flip(flipped[0].hidden)}, with its ${all.length === 1 ? "card" : `${all.length} cards`}`;
    if (flipped.length > 1) return `${flipped.length} cards ${flip(flipped[0].hidden, false)}`;
  }
  const wider = several((old, w) => old.span !== w.span);
  if (wider.length > 1) return `${wider.length} cards are as wide as they were`;
  const taller = several((old, w) => old.height !== w.height);
  if (taller.length > 1) return `${taller.length} cards are as tall as they were`;
  // Copies of several, made or taken back in one step (#1313).
  const came = after.sections.filter((w) => !was.has(w.id));
  if (came.length > 1) return `${came.length} cards are back`;
  for (const w of after.sections) {
    const old = was.get(w.id);
    if (!old) return `${labelFor(w)} is back`;
    if (old.hidden !== w.hidden) return `${labelFor(w)} ${flip(w.hidden)}`;
    if (old.span !== w.span) return `${labelFor(w)} is ${w.span} of ${GRID_COLUMNS} columns wide again`;
    if (old.height !== w.height) return w.height === undefined ? `${labelFor(w)} has its automatic height again` : `${labelFor(w)} is ${w.height} pixels tall again`;
  }
  const now = after.sections.map((w) => w.id);
  const went = before.sections.filter((w) => !now.includes(w.id));
  if (went.length > 0) return went.length > 1 ? `${went.length} cards are gone` : `${labelFor(went[0])} is gone`;
  const moved = live.flatMap((w, i) => (liveBefore.includes(w.id) && liveBefore.indexOf(w.id) !== i ? [{ w, i, d: Math.abs(liveBefore.indexOf(w.id) - i) }] : []));
  // A whole section's place, among what the board has beside it.
  const [placesWas, places] = [before.sections.filter(onPage), live].map((l) => flowOf(l, (w) => w).map((i) => i.area ?? `/${i.cards[0].id}`));
  const section = places.find((p, i) => has.has(p) && placesWas[i] !== p && sameValue(places.filter((x) => x !== p), placesWas.filter((x) => x !== p)));
  // One step past what's beside it could have been the other's.
  const off = places.filter((p, i) => placesWas[i] !== p);
  if (section && off.length === 2) return `${off.map((p) => has.get(p)?.title ?? labelFor(live.find((w) => `/${w.id}` === p)!)).join(" and ")} ${swapped}`;
  if (section) return `${has.get(section)!.title} is at position ${places.indexOf(section) + 1} of ${places.length} again`;
  if (group.length > 1 && group.every((id) => moved.some((m) => m.w.id === id))) return `${group.length} cards are where they were`;
  // Two that changed places can't say which was moved; otherwise the one
  // that went furthest is.
  if (moved.length === 2 && moved[0].d === moved[1].d) return `${labelFor(moved[0].w)} and ${labelFor(moved[1].w)} ${swapped}`;
  if (moved.length > 0) {
    const { w } = moved.reduce((best, m) => (m.d > best.d ? m : best));
    // One card's move leaves the others in their order; several moved
    // together (#830) don't.
    const others = (ids: string[]) => ids.filter((id) => id !== w.id).join("\n");
    if (liveBefore.length === live.length && others(liveBefore) !== others(live.map((x) => x.id))) return "several cards are where they were";
    // Where it is, as its move is said: in its section, or on the board.
    const [at, of] = w.area ? [live.filter((x) => x.area === w.area).indexOf(w), live.filter((x) => x.area === w.area).length] : [places.indexOf(`/${w.id}`), places.length];
    return `${labelFor(w)} is at position ${at + 1} of ${of}${w.area ? ` in ${has.get(w.area)?.title}` : ""} again`;
  }
  return "the last change";
}
