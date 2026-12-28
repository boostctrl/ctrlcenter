import { areasUsed, gathered, inKnownAreas, type Area } from "./areas";
import { phoneFor, resolveLayout, toSections, type LayoutSectionRow, type LayoutWidget, type PhoneRow, type WidgetType } from "./layout";
import { sameValue } from "./same-value";

// Two editors of one board (#1314): the second one's save put the board back
// as that editor had loaded it, and the first one's change was gone. A save
// now says what its editor had from the server, `was`, and what it changed is
// made to the board as it's stored by then. Pure, and shared with the browser.

// A board's arrangement as the editor has it: every card of the site, the
// board's own in order and the rest hidden after them, a phone's list (#828)
// where it has one, and the sections (#829).
export type Arrangement = { sections: LayoutWidget[]; phone?: PhoneRow[]; areas?: Area[] };

// The same as it's stored and sent.
type Stored = { sections: readonly Partial<LayoutSectionRow>[]; phone?: PhoneRow[] | null; areas?: Area[] | null };

// How many of them a save may name: the one its page had from the server, and
// what the last few saves that got no answer held.
export const MAX_HAD = 5;

// An arrangement over the cards there are: of two made over the same ones,
// each has them all, so one added or deleted elsewhere is no difference.
export function arrangementOf({ sections, phone, areas }: Stored, cards: readonly { id: string; type: WidgetType }[]): Arrangement {
  const rows = resolveLayout(sections, cards, areas ?? []);
  const used = areasUsed(areas, rows);
  const list = phoneFor(phone ?? undefined, new Set(cards.map((c) => c.id)));
  return { sections: inKnownAreas(rows, used), ...(list ? { phone: list } : {}), ...(used ? { areas: used } : {}) };
}

// One the editor holds, over the cards `now` is made over.
export const over = (l: Arrangement, now: Arrangement): Arrangement => arrangementOf({ ...l, sections: toSections(l.sections) }, now.sections);

// The one that changed, when only one did or both did alike; else null.
const changed = <T>(was: T, mine: T, now: T): { it: T } | null =>
  sameValue(mine, now) || sameValue(now, was) ? { it: mine } : sameValue(mine, was) ? { it: now } : null;

// Where a card is: its place in the list, and its section.
type Place = { id: string; area?: string };
const placesOf = (l: Arrangement): Place[] => l.sections.map(({ id, area }) => (area ? { id, area } : { id }));

// `ours`, with the cards `theirs` has newly put on the board each after the
// one it follows there. Null when they moved a card that's on both, put one in
// another section, or it can't be said where one goes. One they took off the
// board, or the order of those that were on neither, is no move: it's hidden
// wherever it is.
function withPut(was: Place[], ours: Place[], theirs: Place[], put: ReadonlySet<string>, onBoard: { was: ReadonlySet<string>; ours: ReadonlySet<string>; theirs: ReadonlySet<string> }): Place[] | null {
  const seen = (l: Place[]) => l.filter(({ id }) => !put.has(id) && onBoard.theirs.has(id) && (onBoard.was.has(id) || onBoard.ours.has(id)));
  if (!sameValue(seen(theirs), seen(was))) return null;
  const areaWas = new Map(was.map((p) => [p.id, p.area]));
  if (theirs.some(({ id, area }) => !put.has(id) && area !== areaWas.get(id))) return null;
  const out = ours.filter((p) => !put.has(p.id));
  for (const [i, place] of theirs.entries()) {
    if (!put.has(place.id)) continue;
    const before = theirs[i - 1];
    if (place.area && before?.area !== place.area) return null;
    out.splice(before ? out.findIndex((p) => p.id === before.id) + 1 : 0, 0, place);
  }
  return out;
}

// What each of two editors made of `was`, in one, or null when it can't be
// said for certain: both changed the same card, the same section or a phone's
// list, or both moved cards, as which of them went where isn't in the order.
// A card one of them put on the board had no place there to keep, so it goes
// in whatever the other moved.
export function mergeArrangements(was: Arrangement, mine: Arrangement, now: Arrangement): Arrangement | null {
  const phone = changed(was.phone, mine.phone, now.phone);
  if (!phone) return null;

  const areas: Area[] = [];
  const area = (l: Arrangement, id: string) => l.areas?.find((a) => a.id === id);
  for (const id of new Set([...(now.areas ?? []), ...(mine.areas ?? [])].map((a) => a.id))) {
    const one = changed(area(was, id), area(mine, id), area(now, id));
    if (!one) return null;
    if (one.it) areas.push(one.it);
  }

  const cards = new Map<string, LayoutWidget>();
  const [wasOf, mineOf] = [was, mine].map((l) => new Map(l.sections.map((w) => [w.id, w])));
  const itself = (w: LayoutWidget | undefined) => w && { ...w, area: undefined };
  for (const w of now.sections) {
    const one = changed(itself(wasOf.get(w.id)), itself(mineOf.get(w.id)), itself(w));
    if (!one?.it) return null;
    cards.set(w.id, one.it);
  }

  const shown = (l: Arrangement) => new Set(l.sections.filter((w) => !w.hidden).map((w) => w.id));
  const on = { was: shown(was), mine: shown(mine), now: shown(now) };
  const [before, ours, theirs] = [was, mine, now].map(placesOf);
  // One's order, with what the other put on the board.
  const orderOf = (one: "mine" | "now", other: "mine" | "now") => {
    const put = new Set([...cards.keys()].filter((id) => !on.was.has(id) && on[other].has(id) && !on[one].has(id)));
    const [a, b] = one === "mine" ? [ours, theirs] : [theirs, ours];
    return withPut(before, a, b, put, { was: on.was, ours: on[one], theirs: on[other] });
  };
  const places = changed(before, ours, theirs)?.it ?? orderOf("mine", "now") ?? orderOf("now", "mine");
  // One put in a section the other took apart.
  if (!places || places.some((p) => p.area && !areas.some((a) => a.id === p.area))) return null;

  const sections = gathered(
    places.map(({ id, area }) => {
      const { area: _own, ...card } = cards.get(id)!;
      void _own;
      return area ? { ...card, area } : card;
    })
  );
  const used = areasUsed(areas, sections);
  return { sections, ...(phone.it ? { phone: phone.it } : {}), ...(used ? { areas: used } : {}) };
}

// The arrangement someone chose to keep over the one stored since (`now`):
// the wide screen's as they have it if they changed it, and a phone's
// likewise, as the two are arranged apart (#828).
export function keepOver(was: Arrangement, mine: Arrangement, now: Arrangement): Arrangement {
  const [had, have] = [over(was, now), over(mine, now)];
  const { sections, areas } = sameValue([have.sections, have.areas], [had.sections, had.areas]) ? now : have;
  return { sections, areas, phone: sameValue(have.phone, had.phone) ? now.phone : have.phone };
}

// The site's scale and spacing, which the editor's toolbar sets beside the
// board's arrangement: each is one value, so of two changes to one it's asked
// which to keep, as with a card (#1374).
export const PAGE_KEYS = ["scale", "gap", "topGap"] as const;
export type PageLayout = Record<(typeof PAGE_KEYS)[number], number>;
export const pageOf = ({ scale, gap, topGap }: PageLayout): PageLayout => ({ scale, gap, topGap });

const eachOf = (pick: (key: (typeof PAGE_KEYS)[number]) => number): PageLayout => ({ scale: pick("scale"), gap: pick("gap"), topGap: pick("topGap") });
// `l`'s, with those stored since (`now`) for what it hasn't changed; or
// theirs, with `l`'s for what nobody else has.
export const pageKept = (was: PageLayout, l: PageLayout, now: PageLayout): PageLayout => eachOf((k) => (l[k] === was[k] ? now[k] : l[k]));
export const pageNewer = (was: PageLayout, l: PageLayout, now: PageLayout): PageLayout => eachOf((k) => (now[k] === was[k] ? l[k] : now[k]));
