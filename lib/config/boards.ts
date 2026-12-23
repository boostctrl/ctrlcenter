// Boards (#298): the admin edits the list (names, order, visibility) as a
// whole; the layout editor saves one board's arrangement.
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { BoardTemplateId } from "../board-templates";
import { onlyOn } from "../board-widgets";
import { planBoard } from "../board-template-plan";
import {
  MAX_BOARDS,
  WIDGET_TOTAL_CAP,
  newBoardId,
  widgetInstancesUpdateSchemaFor,
  type Board,
  type BoardsUpdate,
  type WidgetInstance,
  type boardLayoutUpdateSchema,
} from "../schema";
import { audienceEmpty } from "../schema/audience";
import { mutate } from "./store";

// Replace the board list. A board sent without a layout keeps the one stored
// under its id, and a new board starts empty. Its icon likewise: left out, the
// stored one stays (the editor's board menu doesn't send icons); "" removes it.
// Its theme (#337) the same way, and its audience (#423): left out it
// stays, null or empty clears it. Its kiosk view (#649) too: left out it
// stays, and only ambient is stored.
export async function replaceBoards(input: BoardsUpdate): Promise<Board[]> {
  return mutate((config) => {
    const stored = new Map(config.boards.map((b) => [b.id, b]));
    config.boards = input.map(({ layout, icon, theme, audience, kiosk, ...meta }) => {
      const kept = icon === undefined ? stored.get(meta.id)?.icon : icon;
      const keptTheme = theme === undefined ? stored.get(meta.id)?.theme : theme;
      const keptAudience = audience === undefined ? stored.get(meta.id)?.audience : (audience ?? undefined);
      const keptKiosk = kiosk === undefined ? stored.get(meta.id)?.kiosk : kiosk;
      return {
        ...meta,
        ...(kept ? { icon: kept } : {}),
        ...(keptTheme ? { theme: keptTheme } : {}),
        ...(audienceEmpty(keptAudience) ? {} : { audience: keptAudience }),
        ...(keptKiosk === "ambient" ? { kiosk: keptKiosk } : {}),
        layout: layout
          ? { sections: layout.sections }
          : (stored.get(meta.id)?.layout ?? { sections: [] }),
      };
    });
    return config.boards;
  });
}

export class CantAddBoardError extends Error {}

// Add a board at the end of the list, with the cards its template puts on it
// (#827), all in one save: a board without its cards, or cards on no board,
// is never stored. Nothing already there changes.
export async function addBoard(name: string, template: BoardTemplateId): Promise<{ board: Board; widgets: WidgetInstance[] }> {
  return mutate((config) => {
    if (config.boards.length >= MAX_BOARDS) throw new CantAddBoardError(`A site can have ${MAX_BOARDS} boards, and all of them are in use.`);
    const taken = new Set(config.widgets.map((w) => w.id));
    const { visibility, widgets, sections } = planBoard(template, config, (type) => {
      let id = "";
      do id = `${type}-${randomUUID().slice(0, 8)}`;
      while (taken.has(id));
      taken.add(id);
      return id;
    });
    const room = Math.max(0, WIDGET_TOTAL_CAP.max - config.widgets.length);
    if (widgets.length > room)
      throw new CantAddBoardError(
        `This template adds ${widgets.length} widgets, and there's room for ${room}: a site can have ${WIDGET_TOTAL_CAP.max} in all. Remove some on Admin → Boards & widgets, or start with an empty board.`
      );
    if (widgets.length > 0) {
      const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse([...config.widgets, ...widgets]);
      if (!parsed.success) throw new CantAddBoardError(parsed.error.issues[0]?.message ?? "Can't add those widgets");
    }
    const board: Board = {
      id: newBoardId(name, config.boards.map((b) => b.id)),
      name: name.trim(),
      visibility,
      layout: { sections },
    };
    config.widgets = [...config.widgets, ...widgets];
    config.boards = [...config.boards, board];
    return { board, widgets };
  });
}

// Delete a board, and when asked the cards it shows that no other board does
// (#827), in one save: nothing's lost if it fails, and a card shown elsewhere
// meanwhile stays. The ids of the cards deleted, or why it can't be.
export async function deleteBoard(id: string, withCards: boolean): Promise<string[] | "unknown" | "last"> {
  return mutate((config) => {
    const board = config.boards.find((b) => b.id === id);
    if (!board) return "unknown" as const;
    if (config.boards.length === 1) return "last" as const;
    const there = new Set(config.widgets.map((w) => w.id));
    const own = new Set(withCards ? onlyOn(board, config.boards).filter((w) => there.has(w)) : []);
    config.widgets = config.widgets.filter((w) => !own.has(w.id));
    config.boards = config.boards
      .filter((b) => b.id !== id)
      .map((b) => ({ ...b, layout: { ...b.layout, sections: b.layout.sections.filter((r) => !own.has(r.widget)) } }));
    return [...own];
  });
}

export class UnknownBoardError extends Error {}

// Save one board's arrangement, plus the page-level values the editor tunes
// alongside it (scale and spacing are site-wide, in settings.layout).
export async function updateBoardLayout(
  id: string,
  { sections, ...page }: z.infer<typeof boardLayoutUpdateSchema>
): Promise<void> {
  await mutate((config) => {
    const board = config.boards.find((b) => b.id === id);
    if (!board) throw new UnknownBoardError(id);
    board.layout = { sections };
    config.settings.layout = { ...config.settings.layout, ...page };
  });
}
