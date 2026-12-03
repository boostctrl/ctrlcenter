// My board (#643): one board a signed-in member makes for themselves, which
// nobody else sees. It holds the site's greeting and their favorites, then
// the site's widgets they chose, from the boards they can open, in their
// order; its arrangement is kept with their account (lib/prefs.ts,
// DashboardPrefs.mine), never in config.yaml. Pure.
import { resolveLayout, toSections, type LayoutSectionRow, type LayoutWidget } from "./layout";
import { rowsFor } from "./board-rows";
import type { Board, Config } from "./schema";
import { visibleTo, type Viewing } from "./visibility";

// Its address, name and id, for the client too (lib/my-board-ids.ts).
export { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME } from "./my-board-ids";

// What leads My board, and so isn't offered for it: the greeting (its
// heading, which names it) and the favorites (which it starts from).
const LEADS = new Set<LayoutWidget["type"]>(["greeting", "favorites"]);

// The widgets My board may hold: each one on show, for this person, on a
// board they can open, as it is placed on the first of them (its width and
// the rest), in the site's order.
export function myBoardChoices(
  source: { boards: readonly Board[]; widgets: Config["widgets"] },
  viewer: Viewing | null,
  apps: readonly { private: boolean }[],
  isAdmin: boolean
): LayoutWidget[] {
  const seen = new Map<string, LayoutWidget>();
  for (const board of visibleTo(source.boards, viewer)) {
    for (const w of rowsFor(resolveLayout(board.layout.sections, source.widgets), source.widgets, apps, isAdmin)) {
      if (!w.hidden && !LEADS.has(w.type) && !seen.has(w.id)) seen.set(w.id, w);
    }
  }
  return [...seen.values()];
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
