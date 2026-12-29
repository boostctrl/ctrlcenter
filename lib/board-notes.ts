// What an admin's menu says of a board, beside its name (#1343): that nothing
// is on it, or that only admins see it, by who it's set for or by its cards,
// which everyone else found out by opening it. And whether a wall screen has
// anything of one to show.
import { hasSomeOf, isBlank, setForOthers } from "./board-rows";
import { resolveLayout } from "./layout";
import { NO_MEDIA_CARDS, type MediaCardAudiences } from "./media-access";
import type { Access } from "./permissions";
import { boardApps, type AppItem, type Board, type BookmarkItem, type WidgetInstance } from "./schema";
import { adminsOnly } from "./visibility";

// `unlessPinned`: its Favorites card is all it has, so it's empty for whoever
// has none pinned, which only their browser knows. `pinned` is what it says to
// someone who has.
export type BoardNote = { note: string; unlessPinned?: boolean; pinned?: string };

// `others`: what everyone but an admin may see, signed in and not.
type Source = {
  widgets: readonly WidgetInstance[];
  apps: readonly AppItem[];
  bookmarks: readonly (Pick<BookmarkItem, "group"> & Parameters<typeof adminsOnly>[0])[];
  others: readonly Access[];
  mediaCards?: MediaCardAudiences;
};

export function boardNote(board: Board, { widgets, apps, bookmarks, others, mediaCards = NO_MEDIA_CARDS }: Source): BoardNote | undefined {
  const byId = new Map(widgets.map((w) => [w.id, w]));
  const cards = resolveLayout(board.layout.sections, widgets)
    .filter((w) => !w.hidden)
    .map((w) => byId.get(w.id)!);
  const full = cards.filter((w) => !isBlank(w, apps, bookmarks));
  // What nobody but an admin has any of: a card set for admins, or one whose
  // apps or bookmarks all are.
  const shared = { apps: apps.filter((a) => !adminsOnly(a)), bookmarks: bookmarks.filter((b) => !adminsOnly(b)) };
  const ours = (w: WidgetInstance) =>
    others.every((access) => setForOthers(w, access, mediaCards)) || !hasSomeOf(w, w.type === "status" ? shared.apps : boardApps(shared.apps), shared.bookmarks);
  const only = adminsOnly(board) || (full.length > 0 && full.every(ours)) ? "Only admins" : undefined;
  // Empty comes first: a new board is private, and that it's empty is what
  // there is to do about it.
  const pins = full.some((w) => w.type === "favorites") && boardApps([...apps]).length > 0;
  if (!full.some((w) => w.type !== "favorites")) return { note: "Empty", ...(pins ? { unlessPinned: true, ...(only ? { pinned: only } : {}) } : {}) };
  return only ? { note: only } : undefined;
}

// Whether a wall screen has nothing of a board to show: none of its cards that
// a visitor gets has anything in it. `items` are a visitor's.
type Items = { apps: readonly AppItem[]; bookmarks: readonly Pick<BookmarkItem, "group">[] };
export function nothingOnWall(rows: readonly { id: string; hidden?: boolean }[], widgets: readonly WidgetInstance[], items: Items, visitor: Access, media: MediaCardAudiences = NO_MEDIA_CARDS): boolean {
  const byId = new Map(widgets.map((w) => [w.id, w]));
  return rows.every((r) => {
    const w = byId.get(r.id);
    return r.hidden || !w || setForOthers(w, visitor, media) || isBlank(w, items.apps, items.bookmarks);
  });
}
