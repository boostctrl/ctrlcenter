// A board's own theme (#337): a gallery pack pinned on top of the site
// default, so an Infra board can be Circuit while the home board stays as
// it is. Pure, shared by the root layout (the first paint, from the request
// path), the board page (the live default while the board is open) and the
// admin editors.
import type { Viewing } from "./visibility";
import type { Board } from "./schema";
import { packByRef, type ThemePack } from "./theme";
import { pickBoard } from "./nav";
import { themeWithPack } from "./theme-schedule";

// The board a request path shows, if it is a board page: `/` is this
// visitor's home board (the first they can open, or their start board,
// #643), `/b/<id>` that board. Anything else (another page, a board they
// can't open) is null.
export function boardForPath<B extends Pick<Board, "id" | "visibility" | "audience">>(
  pathname: string | null | undefined,
  boards: readonly B[],
  viewer: Viewing | null,
  start: string | null = null
): B | null {
  if (!pathname) return null;
  let id: string | null;
  if (pathname === "/") id = null;
  else {
    const m = /^\/b\/([^/]+)\/?$/.exec(pathname);
    if (!m) return null;
    try {
      id = decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  const pick = pickBoard(boards, id, viewer, start);
  if (pick.kind === "board") return pick.board;
  // /b/<home id> redirects to /, so it shows the home board.
  if (pick.kind === "home") {
    const home = pickBoard(boards, null, viewer, start);
    return home.kind === "board" ? home.board : null;
  }
  return null;
}

// The site theme with the board's pinned pack applied, or the site theme
// itself when the board pins none (or names a pack that no longer exists).
// The pin is the pack's gallery key (#395), so a rename keeps it; a pin from
// before keys were stored is its name then.
export function boardDefaultTheme<
  T extends {
    mode: "system" | "light" | "dark";
    design: string;
    scene: string;
    font: string;
    accentFrom: string;
    accentTo: string;
  },
>(theme: T, board: Pick<Board, "theme"> | null, gallery: readonly ThemePack[]): T {
  if (!board?.theme) return theme;
  const pack = packByRef(gallery, board.theme);
  return pack ? themeWithPack(theme, pack) : theme;
}

// View as (#786): its address as the path to the board it shows, as
// boardForPath reads one with the member's visibility, or null for any
// other address. /admin/view-as/<account> is their home board, `/`.
export function viewAsPath(pathname: string | null | undefined): { account: string; path: string } | null {
  const m = pathname ? /^\/admin\/view-as\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname) : null;
  if (!m) return null;
  try {
    return { account: decodeURIComponent(m[1]), path: m[2] ? `/b/${m[2]}` : "/" };
  } catch {
    return null;
  }
}
