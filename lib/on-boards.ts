// Whether an app or a bookmark is on a board at all (#1521): one added to a
// group no card shows was on none, and nothing said so. An import asks the
// same of the home page (homeShowsGroup, lib/config/import.ts).
import { appMatches } from "./groups";
import { onABoard, type Audience, type Board, type InstanceOf, type WidgetInstance } from "./schema";
import { adminsOnly } from "./visibility";

export type ItemKind = "apps" | "bookmarks";
type Site = { boards: readonly Board[]; widgets: readonly WidgetInstance[] };
type ItemCard = InstanceOf<ItemKind>;
// What says which cards show an item: an app or a bookmark, or a draft of one.
export type Placed = { group: string; private: boolean; audience?: Audience; tags?: string[]; onBoards?: boolean; url?: string };

// The cards of one kind on show, and whether admins alone get each: by its own
// Who sees it (#1235), or its board's.
function cardsOn(kind: ItemKind, { boards, widgets }: Site): { w: ItemCard; admins: boolean }[] {
  const byId = new Map(widgets.map((w) => [w.id, w]));
  return boards.flatMap((board) =>
    board.layout.sections.flatMap((row) => {
      const w = row.hidden ? undefined : byId.get(row.widget);
      if (w?.type !== "apps" && w?.type !== "bookmarks") return [];
      return w.type === kind ? [{ w, admins: adminsOnly(board) || w.visibility === "admin" }] : [];
    })
  );
}

const takes = (w: ItemCard, item: Placed): boolean =>
  w.type === "apps" ? appMatches({ ...item, tags: item.tags ?? [] }, w.filter) : !w.filter.group || w.filter.group === item.group;

// Whether these boards show a group's apps, whatever each is set to: a card for
// every group or for that one. "" is the apps in no group.
export const showsGroup = (group: string, site: Site): boolean => cardsOn("apps", site).some(({ w }) => takes(w, { group, private: false }));

// Why no card on any board shows an item to the people it's for, or null when
// one does:
// - `cards`: no board has a card of its kind;
// - `group`: none shows its group, or what's in no group;
// - `filters`: one for its group leaves it out, by a tag or as a private app;
// - `admins`: only admins get those that show it, and it's for others too.
// A card or a board for some of them counts as showing it. So does any, with
// every board the admins' alone: there's none for it to be on for the others.
// An app off the boards by choice, or with nothing to open, is null as well.
export type OffBoards = "cards" | "group" | "filters" | "admins";
export function offBoards(kind: ItemKind, item: Placed, site: Site): OffBoards | null {
  if (site.boards.length === 0 || (kind === "apps" && !onABoard(item))) return null;
  const cards = cardsOn(kind, site);
  const showing = cards.filter(({ w }) => takes(w, item));
  if (showing.length > 0) {
    const forOthers = !adminsOnly(item) && !site.boards.every(adminsOnly);
    return forOthers && showing.every((c) => c.admins) ? "admins" : null;
  }
  if (cards.length === 0) return "cards";
  const forItsGroup = ({ w }: { w: ItemCard }) => (w.filter.group ? w.filter.group === item.group : w.type === "apps" && !w.filter.tag);
  return cards.some(forItsGroup) ? "filters" : "group";
}

// The same in words, as an import has them: "on no board: no card shows the
// group Media". `group` is its name, "" for none.
export function offBoardsWords(why: OffBoards, kind: ItemKind, group: string): string {
  switch (why) {
    case "cards":
      return `on no board: none has ${kind === "apps" ? "an Applications" : "a Bookmarks"} card`;
    case "group":
      return `on no board: no card shows ${group ? `the group ${group}` : `${kind} in no group`}`;
    case "filters":
      return "on no board: the cards for it leave it out, by their Tag or Private apps setting";
    case "admins":
      return "only admins get the card that shows it";
  }
}
