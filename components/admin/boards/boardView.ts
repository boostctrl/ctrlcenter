export { onlyOn, shownElsewhere } from "@/lib/board-widgets";
import { type AppItem, type Board, type BookmarkItem, type WidgetInstance } from "@/lib/schema";
import { LIST_SPAN } from "@/lib/widgets/list-span";
import { GRID_COLUMNS, WIDTH_PRESETS, defaultSpanFor, resolveLayout, type LayoutWidget, type WidgetType } from "@/lib/layout";
import { NO_MEDIA_CARDS, isMediaCard, type MediaCardAudiences } from "@/lib/media-access";
import { fewer, reachOf, type Reach, type ResolvedSets } from "@/lib/permissions";
import { sameValue } from "@/lib/same-value";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { cardRange } from "@/lib/status";
import { appMatches } from "@/lib/groups";
import { adminsFirst, adminsOnly, isTile, type Openers } from "@/lib/visibility";
import type { PublicInstance } from "@/lib/widgets/public";

// A board as the Boards & widgets page lists it (#588): its widgets in page
// order, then the ones it doesn't show. Plain functions over the stored
// layout, tested without a browser.

type Row = Board["layout"]["sections"][number];

// The board's widgets: the ones it shows, in the order the page lays them
// out; then the ones placed but hidden; then the ones it has never placed.
export function boardRows(board: Board, widgets: readonly WidgetInstance[]): LayoutWidget[] {
  const all = resolveLayout(board.layout.sections, widgets, board.layout.areas);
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

// Show or hide a placed widget's heading on a board. Kept only where it's
// hidden, as the layout editor keeps it.
export function withHeading(rows: Row[], id: string, shown: boolean): Row[] {
  return rows.map((r) => {
    if (r.widget !== id) return r;
    const row = { ...r };
    delete row.hideLabel;
    return shown ? row : { ...row, hideLabel: true };
  });
}

// Where a shown widget goes when it's moved to `to` among the shown ones. A
// section (#829) stays whole: a widget in one stays within it, and any other
// goes to the far side of one it would land in. What a section holds is set
// on the board.
export function landing(shown: readonly { area?: string }[], from: number, to: number): number {
  const firstOf = (area: string) => shown.findIndex((w) => w.area === area);
  const lastOf = (area: string) => shown.findLastIndex((w) => w.area === area);
  const { area } = shown[from];
  if (area) return Math.max(firstOf(area), Math.min(to, lastOf(area)));
  const over = shown[to]?.area;
  if (!over) return to;
  return to > from ? lastOf(over) : firstOf(over);
}

// Move a shown widget among the shown ones: `to` is its new place in page
// order. Hidden rows keep their places after them. One shown on the board that
// this page doesn't have yet, made elsewhere since, stays after the row it
// follows.
export function withPlace(rows: Row[], shown: readonly { id: string; area?: string }[], id: string, wanted: number): Row[] {
  const order = shown.map((w) => w.id);
  const from = order.indexOf(id);
  if (from < 0 || wanted < 0 || wanted >= order.length) return rows;
  const to = landing(shown, from, wanted);
  if (from === to) return rows;
  order.splice(from, 1);
  order.splice(to, 0, id);
  return inOrder(rows, order, new Set([id]));
}

// The rows with the shown ones in this order, `moved` those that went anywhere.
export function inOrder(rows: Row[], order: readonly string[], moved: ReadonlySet<string>): Row[] {
  const byId = new Map(rows.map((r) => [r.widget, r]));
  const known = new Set(order);
  const next = order.flatMap((w) => byId.get(w) ?? []);
  rows.forEach((r, i) => {
    if (r.hidden || known.has(r.widget)) return;
    const before = rows.slice(0, i).findLast((p) => !p.hidden && !moved.has(p.widget));
    next.splice(before ? next.indexOf(before) + 1 : 0, 0, r);
  });
  return [...next, ...rows.filter((r) => r.hidden && !known.has(r.widget))];
}

// The widths offered, as the board's own editor has them.
export const WIDTHS = WIDTH_PRESETS;

export function widthLabel(span: number): string {
  return WIDTHS.find((w) => w.span === span)?.label ?? `${span} of ${GRID_COLUMNS} columns`;
}

const defOf = (type: WidgetType) => WIDGET_DEFS.find((d) => d.id === type);
export const typeLabel = (type: WidgetType): string => defOf(type)?.label ?? type;

// The question before a board is deleted: its name in quotes, since one can
// start with "The", or end with "board" (#1294).
export const deleteBoardTitle = (name: string) => `Delete the board “${name}”?`;

// The choice to delete its own cards with it, in words, and what goes then.
export const CARDS_GO_TOO = "Its arrangement goes, and so do its cards that are on no other board.";
export const alsoTheirCards = (count: number) => (count === 1 ? "Also delete its one card that's on no other board" : `Also delete its ${count} cards that are on no other board`);

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Who a card is for, as its Who sees it says (#1165's try-out: "Plex 2" and
// "Plex 3" read the same until each was opened), admins only included: with
// nothing said of one, it read as everyone's (#1491). Of a kind that starts as
// everyone's (#1235), nothing is said while it still is.
const setTo = (w: { type: string; visibility?: string }) => (w.visibility === "public" && !adminsFirst(w.type) ? undefined : w.visibility) as For | undefined;
const FOR = { admin: "for admins", admins: "for admins", groups: "for some groups", members: "for members", public: "for everyone", nobody: "for nobody yet" } as const;
type For = keyof typeof FOR;
const level = (r: Reach): For => (r === "everyone" ? "public" : r);
// A card of the Media page's is for the page's audience (#1202), `media`, and
// of those its own. `sets`: who has what a tile or a card takes to see.
export function visibilityOf(w: WidgetInstance | undefined, media: MediaCardAudiences = NO_MEDIA_CARDS, sets: ResolvedSets | null = null): For | undefined {
  if (w && isTile(w) && sets && w.visibility !== "admin")
    return level(fewer(w.visibility === "public" ? "everyone" : "members", reachOf(sets, "counts")));
  if (!w || !isMediaCard(w.type) || w.visibility === "admin") return w && setTo(w);
  const audience = media[w.type];
  if (audience === "off" || audience === "unfed") return "nobody";
  return level(fewer(w.visibility === "members" ? "members" : "everyone", sets ? reachOf(sets, "mediaPage") : audience));
}

// Where a visitor lands instead of a home board that isn't open to everyone:
// with none that is, at the sign-in page (#1250).
export const visitorsHome = (boards: readonly Pick<Board, "visibility">[]): string =>
  boards.some((b) => b.visibility === "public")
    ? "Visitors who aren't signed in get the first board open to everyone instead."
    : "No board is open to everyone, so visitors who aren't signed in get the sign-in page.";

// The same for one widget, or nothing where it isn't set, for the layout
// editor's tray (#1182). `reach`: by what a tile or a card takes to see too,
// which an editor has from the server (reaches).
export const forWhom = (w: { type: string; visibility?: string } | undefined, reach: For | undefined = w && setTo(w)): string | null => (reach ? FOR[reach] : null);

// Who gets each card that isn't everyone's, by its id, for a board's editor.
export type Reaches = Readonly<Record<string, For>>;
export function reaches(widgets: readonly WidgetInstance[], media: MediaCardAudiences, sets: ResolvedSets): Reaches {
  return Object.fromEntries(widgets.flatMap((w) => [visibilityOf(w, media, sets)].flatMap((to) => (to ? [[w.id, to] as const] : []))));
}

// Who a card is for, where that's fewer than can open its board (#1235).
export const fewerThanOpen = (to: For | undefined, { level }: Openers): string | null =>
  !to || to === "public" || level === "admins" || (to === "members" && level !== "everyone") ? null : FOR[to];

// What of a card isn't for those its board is open to, for its tag in the
// layout editor (#1250): visitors on a public one, members on one of theirs.
// Who a card is for, where that's fewer than they are, in the words of Boards
// & widgets; or which of the apps or bookmarks it lists (#1481: it said how
// many), one by its name on the tag, and all of them, `all`, in its settings.
// Nothing where they get all of it, nor on a board only admins open. On one for
// admins and those they've named, who a card is for alone: which apps each of
// them gets is under What they see. Nor of Favorites, whose pins are each
// person's own. `checked`: the ids of the apps a status card is about.
type Kept = Pick<AppItem, "private" | "audience" | "name">;
type KeptBack = { tag: string; all: string };
const NAMED_MOST = 8;
export function keptBack(
  w: (PublicInstance & { id?: string }) | undefined,
  { apps, bookmarks, checked = [], reach }: { apps: readonly (Kept & Pick<AppItem, "id" | "group" | "tags" | "onBoards" | "url">)[]; bookmarks: readonly (Kept & Pick<BookmarkItem, "group">)[]; checked?: readonly string[]; reach?: Reaches },
  who: Openers
): KeptBack | null {
  const { level } = who;
  if (!w || level === "admins") return null;
  const whole = (words: string) => ({ tag: words, all: words });
  // An admin's page has it as stored.
  const fewerGet = fewerThanOpen(reach ? reach[w.id ?? ""] : setTo(w as { type: string; visibility?: string }), who);
  if (fewerGet) return whole(fewerGet);
  if (level === "some") return null;
  const members = level === "members";
  const words = members ? "not for members" : "not for visitors";
  const kept = (items: readonly Kept[]) => {
    const names = items.filter((i) => i.private && !(members && i.audience?.members)).map((i) => i.name);
    if (names.length === 0) return null;
    if (names.length === items.length) return whole(items.every((i) => adminsOnly(i)) ? FOR.admins : words);
    const more = names.length > NAMED_MOST ? ` and ${names.length - NAMED_MOST} more` : "";
    return { tag: `${names.length === 1 ? names[0] : names.length} ${words}`, all: `${words}: ${names.slice(0, NAMED_MOST).join(", ")}${more}` };
  };
  if (w.type === "apps") return kept(apps.filter((a) => appMatches(a, w.filter)));
  if (w.type === "bookmarks") return kept(bookmarks.filter((b) => !w.filter.group || b.group === w.filter.group));
  // As a line it only names the ones that are down.
  if (w.type === "status" && w.view === "list") return kept(apps.filter((a) => checked.includes(a.id)));
  return null;
}

// What a weather card has with the weather now (#1226), which tells two of
// them apart: "next 12 hours, and 5 days where wide", as a wide one has room
// for both.
export function weatherAhead(w: WidgetInstance | undefined): string | null {
  if (w?.type !== "weather" || w.show === "now") return null;
  const [hours, days] = [`next ${w.hours} hours`, `${w.days} days`];
  return w.show === "hours" ? `${hours}, and ${days} where wide` : `${days}, and the ${hours} where wide`;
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

// Whether an integration's card is set to be a list (#1232) and too narrow
// on this board to be one, so it's its tile here.
export const listTooNarrow = (w: WidgetInstance | undefined, row: LayoutWidget): boolean => w?.type === "integration" && w.view === "list" && !row.hidden && row.span < LIST_SPAN;
// And what its row says of it.
export const listShows = (w: WidgetInstance | undefined, row: LayoutWidget): string | null =>
  w?.type === "integration" && w.view === "list" ? (listTooNarrow(w, row) ? "too narrow for its list" : "list") : null;

// One line for a widget's row: what kind it is (when its name doesn't already
// say), what's in it (`has`), who it's for, and how it sits on the
// board: phones too when they leave it out (#828), and its section (#829). One the board doesn't show
// says where it is shown instead, or what it is. `blank`: with nothing in it
// yet the board leaves it out, whatever Shown says (#1491).
export function rowLine(w: LayoutWidget, label: string, elsewhere: readonly string[] = [], visibility?: For, has: string | null = null, offPhones = false, section?: string, blank = false): string {
  const type = typeLabel(w.type);
  const kind = label === type || label.startsWith(`${type}, `) ? null : type;
  const who = visibility ? FOR[visibility] : null;
  const parts = w.hidden
    ? [kind, has, who, elsewhere.length > 0 ? `on ${elsewhere.join(", ")}` : (defOf(w.type)?.blurb ?? "not on this board")]
    : [kind, has, blank ? "nothing to show yet" : null, who, `${widthLabel(w.span).toLowerCase()} width`, section ? `in ${section}` : null, offPhones ? "not on phones" : null, elsewhere.length > 0 ? `also on ${elsewhere.join(", ")}` : null];
  return sentence(parts.filter(Boolean).join(" · "));
}

// The boards as a save of this page's left them stored, to show here: what
// was changed elsewhere meanwhile, and what was changed here as it was typed,
// a space at a name's end included. `was` is what this page had before, and
// `sent` what it saved (#1374: both changes were stored, and the page went on
// showing its own).
export function boardsNow(was: readonly Board[], sent: readonly Board[], stored: readonly Board[]): Board[] {
  return stored.map((now) => {
    const mine = sent.find((b) => b.id === now.id);
    if (!mine) return now;
    const had = was.find((b) => b.id === now.id);
    const here = Object.fromEntries((["name", "icon", "theme", "visibility", "audience", "kiosk"] as const).filter((k) => !sameValue(mine[k], had?.[k])).map((k) => [k, mine[k]]));
    return { ...now, ...here };
  });
}
