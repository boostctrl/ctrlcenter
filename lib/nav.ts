import type { Board, InstanceOf, Settings, WidgetInstance } from "./schema";
import { boardName } from "./schema";
import { resolveLayout } from "./layout";
import { isMember, visibleTo, type Viewing } from "./visibility";
import { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME } from "./my-board-ids";

// What navigation is derived from (a SiteConfig, or the public config).
type NavSource = { settings: Settings; boards: readonly Board[]; widgets: readonly WidgetInstance[] };

// The boards a visitor can open (#298), in order: every board for an admin,
// the public ones for everyone, and the private ones that name a member
// (#423).
export function visibleBoards<B extends Pick<Board, "visibility" | "audience">>(
  boards: readonly B[],
  viewer: Viewing | null
): B[] {
  return visibleTo(boards, viewer);
}

// The board `/` opens for this visitor: their start board (#643), when
// they chose one they can still open, else the first they can.
export function homeBoard<B extends Pick<Board, "id" | "visibility" | "audience">>(
  boards: readonly B[],
  viewer: Viewing | null,
  start: string | null = null
): B | undefined {
  const visible = visibleBoards(boards, viewer);
  return (start ? visible.find((b) => b.id === start) : undefined) ?? visible[0];
}

// A board link as the navigation shows it. The visitor's home board (the
// first they can open, or the start board they chose) is at `/`, every
// other at /b/<id>, in the site's order.
// `icon` is "" for a board without one (#316). `only` marks My board
// (#643), which only its member sees.
export type NavBoard = { id: string; name: string; href: string; icon: string; only?: boolean };
export function navBoards(boards: readonly Board[], viewer: Viewing | null, start: string | null = null): NavBoard[] {
  const home = homeBoard(boards, viewer, start);
  return visibleBoards(boards, viewer).map((b) => ({
    id: b.id,
    name: boardName(b),
    href: b === home ? "/" : `/b/${encodeURIComponent(b.id)}`,
    icon: b.icon ?? "",
  }));
}

// Which board a request for `/` (boardId null) or `/b/<boardId>` shows, for
// this viewer. A private board answers exactly like a missing one (not
// found), so its existence doesn't leak; a signed-out visitor who can open
// no board at all is sent to sign in, and a signed-in one who can open none
// is told nothing is shared with them (#423); the viewer's home board has
// one address, `/`: the first board they can open, or the start board
// they chose (#643), which leaves the first at /b/<id> for them.
export type BoardPick<B> =
  | { kind: "board"; board: B }
  | { kind: "notFound" }
  | { kind: "signIn" }
  | { kind: "nothing" }
  | { kind: "home" };
export function pickBoard<B extends Pick<Board, "id" | "visibility" | "audience">>(
  boards: readonly B[],
  boardId: string | null,
  viewer: Viewing | null,
  start: string | null = null
): BoardPick<B> {
  const visible = visibleBoards(boards, viewer);
  const home = homeBoard(boards, viewer, start);
  if (!home) return viewer ? { kind: "nothing" } : { kind: "signIn" };
  if (boardId === null) return { kind: "board", board: home };
  const board = visible.find((b) => b.id === boardId);
  if (!board) return { kind: "notFound" };
  return board === home ? { kind: "home" } : { kind: "board", board };
}

// The calendar widgets on show with a feed to fetch (#297): any number of
// them, and together they make up the /calendar page. A calendar counts when
// it's shown on a board this visitor can open, so one placed only on a
// private board stays off the page for everyone else.
export function activeCalendars(source: NavSource, viewer: Viewing | null): InstanceOf<"calendar">[] {
  const shown = new Set(
    visibleBoards(source.boards, viewer).flatMap((b) =>
      resolveLayout(b.layout.sections, source.widgets)
        .filter((w) => !w.hidden)
        .map((w) => w.id)
    )
  );
  return source.widgets.filter(
    (w): w is InstanceOf<"calendar"> =>
      w.type === "calendar" && shown.has(w.id) && w.url.trim() !== ""
  );
}

// What the navigation (the site bar's menu, #640, and the phone's bottom
// bar, #641) offers: the boards this visitor can open, and whether the
// feature pages are on. Help and You always appear. One helper for both, so
// they can't drift.
export type NavPages = {
  boards: NavBoard[];
  weather: boolean;
  status: boolean;
  calendar: boolean;
  // A signed-in member (#423), who gets a Sign out in the menu: an admin
  // signs out from the portal.
  member: boolean;
  // Nobody signed in (#450): the menu offers Sign in.
  visitor: boolean;
  // A signed-in admin: the only one offered the admin portal and the
  // Monitor, which anyone else would only be bounced from.
  admin: boolean;
};
// A member with My board (#643) finds it after the site's boards.
export function navPages(source: NavSource, viewer: Viewing | null, start: string | null = null, mine = false): NavPages {
  return {
    boards: [
      ...navBoards(source.boards, viewer, start),
      ...(mine ? [{ id: MY_BOARD_ID, name: MY_BOARD_NAME, href: MY_BOARD_HREF, icon: "", only: true }] : []),
    ],
    weather: source.settings.weather.enabled,
    status: source.settings.statusChecks,
    calendar: activeCalendars(source, viewer).length > 0,
    member: isMember(viewer),
    visitor: viewer === null,
    admin: viewer?.isAdmin === true,
  };
}

// The id a settings Card carries (components/admin/ui.tsx), derived from its
// title. It is where the admin's "Jump to a setting" lands (#591,
// lib/admin-search.ts), and what a link from before the rework still names
// with `#<id>`: the browser scrolls to it on arrival.
export function settingsCardId(title: string): string {
  return (
    "settings-card-" +
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
  );
}

// The id of a row of the Security checklist, by the row's id: where the
// Overview's item for it lands (#960), as the copy of the config it names
// was some 1,100px down a phone's page from the checklist's top.
export function checklistRowId(rowId: string): string {
  return (
    "checklist-row-" +
    rowId
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
  );
}

// An address's #part the admin's frame lands on once the page is up: a
// settings card, or a checklist row, which the page reads in after it.
export const landsOn = (hash: string): boolean => hash.startsWith("settings-card-") || hash.startsWith("checklist-row-");
