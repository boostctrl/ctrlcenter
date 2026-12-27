// My board (#643): one board a signed-in member makes for themselves, which
// nobody else sees. It holds the site's greeting and their favorites, then
// the site's widgets they chose, from the boards they can open, in their
// order; its arrangement is kept with their account (lib/prefs.ts,
// DashboardPrefs.mine), never in config.yaml. Pure.
import { resolveLayout, toSections, type LayoutSectionRow, type LayoutWidget } from "./layout";
import { rowsFor } from "./board-rows";
import type { Access } from "./permissions";
import type { Board, Config } from "./schema";
import type { MediaCardAudiences } from "./media-access";
import { visibleTo, type Viewing } from "./visibility";

// Its address, name and id, for the client too (lib/my-board-ids.ts).
export { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME } from "./my-board-ids";

// What leads My board, and so isn't offered for it: the greeting (its
// heading, which names it) and the favorites (which it starts from).
const LEADS = new Set<LayoutWidget["type"]>(["greeting", "favorites"]);

type Source = { boards: readonly Board[]; widgets: Config["widgets"]; mediaCards?: MediaCardAudiences };

// The widgets My board may hold: each one on show, for this person, on a
// board they can open, as it is placed on the first of them (its width and
// the rest), in the site's order. `access`: what the boards would show them
// (#1165); an account still held for two-factor is a visitor there.
export function myBoardChoices(source: Source, viewer: Viewing | null, apps: readonly { private: boolean }[], access: Access): LayoutWidget[] {
  const seen = new Map<string, LayoutWidget>();
  for (const board of visibleTo(source.boards, viewer)) {
    for (const w of shownOn(board, source, apps, access)) {
      if (!LEADS.has(w.type) && !seen.has(w.id)) seen.set(w.id, w);
    }
  }
  return [...seen.values()];
}

// What a board has on show for this person: what they may hide there with
// Customize (#642, #716), and all My account may name of it.
export function shownOn(board: Pick<Board, "layout">, source: Omit<Source, "boards">, apps: readonly { private: boolean }[], access: Access): LayoutWidget[] {
  return rowsFor(resolveLayout(board.layout.sections, source.widgets, board.layout.areas), source.widgets, apps, access, source.mediaCards).filter((w) => !w.hidden);
}

// My board's rows: the site's greeting and favorites across the top, when
// it has them, then the chosen widgets still among the choices, in order.
export function myBoardSections(
  instances: Config["widgets"],
  chosen: readonly string[],
  choices: readonly LayoutWidget[]
): LayoutSectionRow[] {
  const rows: LayoutSectionRow[] = [];
  for (const type of ["greeting", "favorites"] as const) {
    const lead = instances.find((w) => w.type === type);
    if (lead) rows.push({ widget: lead.id, span: 24, hidden: false });
  }
  const byId = new Map(choices.map((w) => [w.id, w]));
  for (const id of chosen) {
    const w = byId.get(id);
    if (w) rows.push(...toSections([w]));
  }
  return rows;
}
