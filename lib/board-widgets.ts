// Which boards a widget is on, for the server and the page alike. Pure.
import { boardName, type Board } from "./schema";

// The other boards that show a widget, by name.
export function shownElsewhere(id: string, boards: readonly Board[], except: string): string[] {
  return boards
    .filter((b) => b.id !== except && b.layout.sections.some((r) => r.widget === id && !r.hidden))
    .map((b) => boardName(b));
}

// The cards a board shows that no other board does (#827): with it deleted,
// they'd be on none.
export function onlyOn(board: Board, boards: readonly Board[]): string[] {
  return board.layout.sections.filter((r) => !r.hidden && shownElsewhere(r.widget, boards, board.id).length === 0).map((r) => r.widget);
}
