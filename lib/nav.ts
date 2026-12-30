import type { Board, InstanceOf, Settings, WidgetInstance } from "./schema";
import { boardName, feedUrls } from "./schema";
import { resolveLayout } from "./layout";
import type { Access } from "./permissions";
import { cardShownTo, isMember, tileShownTo, visibleTo, whoOf, type Viewing } from "./visibility";
import { onlyForOthers } from "./board-rows";
import { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME } from "./my-board-ids";
import { canSeeMedia, type MediaCardAudiences } from "./media-access";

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

// Whether a board has a card on show, for whoever its cards are.
export function hasCards(board: Pick<Board, "layout">, widgets: readonly WidgetInstance[]): boolean {
  return resolveLayout(board.layout.sections, widgets).some((w) => !w.hidden);
}

// The site's boards as someone who can't edit them gets them (#1193): one
// with nothing on it yet isn't there, in a menu or at its address, until it
// has a card on show, one of theirs (#1235): a board of other people's cards
// isn't there either, which would say there are some. When that leaves them none, the first they could open
// stays, so `/` is a board that says it's empty rather than a sign-in that
// leads back to it. A board that isn't theirs is left for visibleBoards.
export function boardsWithCards<B extends Pick<Board, "visibility" | "audience" | "layout">>(
  boards: readonly B[],
  widgets: readonly WidgetInstance[],
  viewer: Viewing | null
): B[] {
  const visible = visibleBoards(boards, viewer);
  const theirs = widgets.filter((w) => cardShownTo(w, whoOf(viewer)));
  const empty = new Set(visible.filter((b) => !hasCards(b, theirs)));
  if (empty.size === visible.length) empty.delete(visible[0]);
  return boards.filter((b) => !empty.has(b));
}

// Whether a board is only the admins' to see until it has a card on show, as
// Boards & widgets and the board itself say (#1343). Not the first a visitor
// could open while none of theirs has any, which stays theirs.
type Placed = Pick<Board, "id" | "visibility" | "audience" | "layout">;
export function waitsForCards(board: Placed, boards: readonly Placed[], widgets: readonly WidgetInstance[]): boolean {
  return !hasCards(board, widgets) && boards.length > 1 && (board.visibility === "private" || !boardsWithCards(boards, widgets, null).some((b) => b.id === board.id));
}

// The site's board `/` opens for this visitor: their start board (#643), when
// they chose one they can still open, else the first they can. None where
// they chose their own (My board, #1219), which leaves every one of the
// site's at its own address.
export function homeBoard<B extends Pick<Board, "id" | "visibility" | "audience">>(
  boards: readonly B[],
  viewer: Viewing | null,
  start: string | null = null
): B | undefined {
  if (start === MY_BOARD_ID) return undefined;
  const visible = visibleBoards(boards, viewer);
  return (start ? visible.find((b) => b.id === start) : undefined) ?? visible[0];
}

// Whether every card on a board is for someone other than this viewer
// (#1172), so it would open on nothing for them.
type CardSource = NavSource & { mediaCards?: MediaCardAudiences };
export function nothingFor(board: Pick<Board, "layout">, source: CardSource, access: Access): boolean {
  return onlyForOthers(resolveLayout(board.layout.sections, source.widgets), source.widgets, access, source.mediaCards);
}

// The start board as it counts for its member (#1403): not one with nothing
// left on it for them, which would greet them with that while the boards
// menu leaves it out. The choice stays stored, for when it has something.
// My board (#1219) is theirs, whatever is on it.
export function startWorthOpening(source: CardSource, access: Access, start: string | null): string | null {
  if (start === MY_BOARD_ID) return start;
  const board = start === null ? undefined : source.boards.find((b) => b.id === start);
  return board && !nothingFor(board, source, access) ? start : null;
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
  if (visible.length === 0) return viewer ? { kind: "nothing" } : { kind: "signIn" };
  const home = homeBoard(boards, viewer, start);
  if (boardId === null) return { kind: "board", board: home ?? visible[0] };
  const board = visible.find((b) => b.id === boardId);
  if (!board) return { kind: "notFound" };
  return board === home ? { kind: "home" } : { kind: "board", board };
}

// Where `/?edit=1` leads an admin who starts on My board (#1219), which has no
// layout editor: to the site's first board, at the address it has for them.
export const editorInstead = (boards: readonly Pick<Board, "id">[], start: string | null): string | null =>
  start === MY_BOARD_ID && boards.length > 0 ? `/b/${encodeURIComponent(boards[0].id)}?edit=1` : null;

// The widgets shown on a board this visitor can open, by id: a card placed
// only on a private board is nobody else's, nor is one that's for others by
// its own Who sees it (#1235), wherever it is.
function shownWidgets(source: NavSource, viewer: Viewing | null): Set<string> {
  const theirs = source.widgets.filter((w) => cardShownTo(w, whoOf(viewer)));
  return new Set(
    visibleBoards(source.boards, viewer).flatMap((b) =>
      resolveLayout(b.layout.sections, theirs)
        .filter((w) => !w.hidden)
        .map((w) => w.id)
    )
  );
}

// The calendar widgets on show with a feed to fetch (#297): any number of
// them, and together they make up the /calendar page. A calendar counts when
// it's shown on a board this visitor can open, so one placed only on a
// private board stays off the page for everyone else.
export function activeCalendars(source: NavSource, viewer: Viewing | null): InstanceOf<"calendar">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter(
    (w): w is InstanceOf<"calendar"> =>
      w.type === "calendar" && shown.has(w.id) && w.url.trim() !== ""
  );
}

// The feed widgets on show with an address to read (#841), the way
// activeCalendars finds the calendars: each counts when it's shown on a
// board this visitor can open, so one placed only on a private board stays
// off the reading page, and its pictures, for everyone else.
export function activeFeeds(source: NavSource, viewer: Viewing | null): InstanceOf<"feed">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter((w): w is InstanceOf<"feed"> => w.type === "feed" && shown.has(w.id) && feedUrls(w).length > 0);
}

// The feed cards of those on the Reading page (#1147): all but the ones an
// admin kept off it. Its menu entry, its stories and its pictures' route
// go by this.
export function readingFeeds(source: NavSource, viewer: Viewing | null): InstanceOf<"feed">[] {
  return activeFeeds(source, viewer).filter((w) => w.reading !== "hidden");
}

// The countdown widgets this visitor is shown, by the same rule: their
// dates are on the calendar page too (#839).
export function activeCountdowns(source: NavSource, viewer: Viewing | null): InstanceOf<"countdown">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter((w): w is InstanceOf<"countdown"> => w.type === "countdown" && shown.has(w.id));
}

// The to-do list cards this visitor is shown, by the same rule: whose lists
// they may change, once signed in (#1438).
export function activeTodos(source: NavSource, viewer: Viewing | null): InstanceOf<"todo">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter((w): w is InstanceOf<"todo"> => w.type === "todo" && shown.has(w.id));
}

// The embed cards this visitor is shown, by the same rule: whose frames
// they're served (#1439).
export function activeEmbeds(source: NavSource, viewer: Viewing | null): InstanceOf<"embed">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter((w): w is InstanceOf<"embed"> => w.type === "embed" && shown.has(w.id));
}

// The integration tiles this visitor is shown, by the same rule: which
// integrations a Needs a look card may tell them of (#1230).
export function activeTiles(source: NavSource, viewer: Viewing | null, access: Access): InstanceOf<"integration">[] {
  const shown = shownWidgets(source, viewer);
  return source.widgets.filter((w): w is InstanceOf<"integration"> => w.type === "integration" && shown.has(w.id) && tileShownTo(w, access));
}

// What the navigation (the site bar's menu, #640, and the phone's bottom
// bar, #641) offers: the boards this visitor can open, and whether the
// feature pages are on. The calendar, Help and You always appear. One helper
// for both, so they can't drift.
export type NavPages = {
  boards: NavBoard[];
  weather: boolean;
  status: boolean;
  calendar: boolean;
  // The Media page (#840), the calendar and the reading page go by the
  // viewer's permission set (#1183).
  media: boolean;
  // The reading page (#841): once a feed is on a board they can open.
  reading: boolean;
  // A signed-in member (#423), who gets a Sign out in the menu: an admin
  // signs out from the portal.
  member: boolean;
  // Nobody signed in (#450): the menu offers Sign in.
  visitor: boolean;
  // A signed-in admin: the only one offered the admin portal and the
  // Monitor, which anyone else would only be bounced from.
  admin: boolean;
};
// A member with My board (#643) finds it after the site's boards, at `/` when
// it's the one they start on (#1219).
// `mediaCards`: who the Media page's cards are for (#1202), which the public
// config carries.
export function navPages(source: CardSource, viewer: Viewing | null, access: Access, start: string | null = null, mine = false): NavPages {
  const empty = new Set(source.boards.filter((b) => nothingFor(b, source, access)).map((b) => b.id));
  return {
    boards: [
      // Less a board with nothing on it for them; never their home, which
      // `/` opens.
      ...navBoards(source.boards, viewer, startWorthOpening(source, access, start)).filter((n) => n.href === "/" || !empty.has(n.id)),
      ...(mine ? [{ id: MY_BOARD_ID, name: MY_BOARD_NAME, href: start === MY_BOARD_ID ? "/" : MY_BOARD_HREF, icon: "", only: true }] : []),
    ],
    weather: source.settings.weather.enabled,
    status: source.settings.statusChecks,
    // With no calendar on any board the page still has each date's sun, moon
    // and weather, and the site's own dates (#839).
    calendar: access.can.has("calendarPage"),
    media: canSeeMedia(source.settings.media, access),
    reading: access.can.has("readingPage") && readingFeeds(source, viewer).length > 0,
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

// A group's bookmarks on the Bookmarks page, and a group of accounts on
// Accounts & groups, which each lands on by its ?at= (#1536).
export const bookmarkGroupId = (id: string): string => `bookmark-group-${id}`;
export const accountGroupId = (id: string): string => `account-group-${id}`;

// An address's #part the admin's frame lands on once the page is up: a
// settings card, a checklist row, which the page reads in after it, or
// Apps' own list, under the services found, which it reads in too (#1101).
export const landsOn = (hash: string): boolean => hash.startsWith("settings-card-") || hash.startsWith("checklist-row-") || hash === "your-apps";
