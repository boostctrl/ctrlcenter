// What an admin's menu says of a board, beside its name (#1343): that only
// admins see it, for now or by who it's set for, or that its cards have
// nothing in them, which everyone else found out by opening it.
import { hasSomeOf } from "./board-rows";
import { resolveLayout } from "./layout";
import { waitsForCards } from "./nav";
import { boardApps, type AppItem, type Board, type BookmarkItem, type WidgetInstance } from "./schema";
import { adminsOnly } from "./visibility";

// `unlessPinned`: its Favorites card is all it has, so it's empty for whoever
// has none pinned, which only their browser knows.
export type BoardNote = { note: string; unlessPinned?: boolean };

type Source = { boards: readonly Board[]; widgets: readonly WidgetInstance[]; apps: readonly AppItem[]; bookmarks: readonly Pick<BookmarkItem, "group">[] };

export function boardNote(board: Board, { boards, widgets, apps, bookmarks }: Source): BoardNote | undefined {
  if (adminsOnly(board) || waitsForCards(board, boards, widgets)) return { note: "Only admins" };
  const byId = new Map(widgets.map((w) => [w.id, w]));
  const cards = resolveLayout(board.layout.sections, widgets)
    .filter((w) => !w.hidden)
    .map((w) => byId.get(w.id)!);
  const onBoards = boardApps([...apps]);
  // By what the card is set to: one whose calendar or feed has nothing on
  // today isn't an empty card.
  const empty = (w: WidgetInstance) => w.type === "favorites" || (w.type === "notes" && w.content.trim() === "") || !hasSomeOf(w, w.type === "status" ? apps : onBoards, bookmarks);
  if (!cards.every(empty)) return undefined;
  return { note: "Empty", ...(onBoards.length > 0 && cards.some((w) => w.type === "favorites") ? { unlessPinned: true } : {}) };
}
