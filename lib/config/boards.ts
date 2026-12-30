// Boards (#298): the admin edits the list (names, order, visibility) as a
// whole; the layout editor saves one board's arrangement.
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { BoardTemplateId } from "../board-templates";
import { onlyOn } from "../board-widgets";
import { planBoard } from "../board-template-plan";
import { areasUsed, inKnownAreas } from "../areas";
import { toSections, withoutWidgets } from "../layout";
import { PAGE_KEYS, arrangementOf, mergeArrangements, pageOf, type Arrangement, type PageLayout } from "../layout-merge";
import { sameValue } from "../same-value";
import {
  MAX_BOARDS,
  WIDGET_TOTAL_CAP,
  boardName,
  newBoardId,
  widgetInstancesUpdateSchemaFor,
  type Board,
  type BoardsUpdate,
  type CardAudience,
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
// stays, and only ambient is stored. And the phone's arrangement (#828) and the
// sections (#829), in a layout sent without them.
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
          ? arranged(broughtUp(layout, stored.get(meta.id), config.widgets).sent, stored.get(meta.id)?.layout)
          : (stored.get(meta.id)?.layout ?? { sections: [] }),
      };
    });
    return config.boards;
  });
}

export class BoardChangedError extends Error {
  // The board as it's stored, which a save made to an older one can't go over,
  // and the site's scale and spacing.
  constructor(readonly name: string, readonly now: Arrangement, readonly page?: PageLayout) {
    super(`${name} was changed elsewhere`);
  }
}

type Sent = Pick<z.infer<typeof boardLayoutUpdateSchema>, "sections" | "phone" | "areas" | "was">;

// What a save sends with what was changed elsewhere since its page had the
// board (`was`) in it (#1314), and, where anything was, the board that makes.
// Only what's sent: a phone's list saved alone is no change to the rows
// (#828). Refused when it can't be said what the two make together.
function broughtUp(sent: Sent, stored: Board | undefined, cards: WidgetInstance[], page?: PageLayout): { sent: Sent; layout?: Arrangement } {
  if (!sent.was || !stored) return { sent };
  const now = arrangementOf(stored.layout, cards);
  const had = sent.was.map((l) => arrangementOf(l, cards));
  // One that's stored now is what it was made to, whatever came of the rest.
  const was = had.find((l) => sameValue(l, now)) ?? (had.length === 1 ? had[0] : null);
  const [{ sections, phone, areas }] = sent.was;
  const mine = arrangementOf(
    { sections: sent.sections ?? sections, phone: sent.phone === undefined ? phone : sent.phone, areas: sent.areas === undefined ? areas : sent.areas },
    cards
  );
  const layout = was && mergeArrangements(was, mine, now);
  if (!layout) throw new BoardChangedError(boardName(stored), now, page);
  if (sameValue(layout, mine)) return { sent };
  return {
    layout,
    sent: {
      ...(sent.sections && { sections: toSections(layout.sections) }),
      ...(sent.phone !== undefined && { phone: layout.phone ?? null }),
      ...(sent.areas !== undefined && { areas: layout.areas ?? null }),
    },
  };
}

// A board's arrangement as sent, over the one stored: what's left out stays,
// and null (or an empty one) takes a phone's list, or the sections, away. A
// section with no card left goes, and a card naming one that isn't there is
// in none. Sent without the rows, the sections were only named or set to start
// closed: one made meanwhile in another tab, which this one hasn't heard of,
// stays with its cards.
function arranged({ sections, phone, areas }: Sent, stored: Board["layout"] | undefined): Board["layout"] {
  const kept = phone === undefined ? stored?.phone : phone;
  const rows = sections ?? stored?.sections ?? [];
  const used = areasUsed(areas === undefined ? stored?.areas : areas && !sections ? [...areas, ...(stored?.areas ?? [])] : areas, rows);
  return {
    sections: inKnownAreas(rows, used),
    ...(kept && kept.length > 0 ? { phone: kept.map((r) => (r.hidden ? r : { widget: r.widget })) } : {}),
    ...(used ? { areas: used.map(({ id, title, collapsed }) => (collapsed ? { id, title, collapsed } : { id, title })) } : {}),
  };
}

export class CantAddBoardError extends Error {}

// Add a board at the end of the list, with the cards its template puts on it
// (#827), all in one save: a board without its cards, or cards on no board,
// is never stored. Nothing already there changes.
export async function addBoard(name: string, template: BoardTemplateId, tiles: CardAudience = "admin"): Promise<{ board: Board; widgets: WidgetInstance[] }> {
  return mutate((config) => {
    if (config.boards.length >= MAX_BOARDS) throw new CantAddBoardError(`A site can have ${MAX_BOARDS} boards, and all of them are in use.`);
    const taken = new Set(config.widgets.map((w) => w.id));
    const { visibility, widgets, sections, phone } = planBoard(template, config, (type) => {
      let id = "";
      do id = `${type}-${randomUUID().slice(0, 8)}`;
      while (taken.has(id));
      taken.add(id);
      return id;
    }, tiles);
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
      layout: { sections, ...(phone ? { phone } : {}) },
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
      .map((b) => ({ ...b, layout: withoutWidgets(b.layout, own) }));
    return [...own];
  });
}

export class UnknownBoardError extends Error {}

// Save one board's arrangement, plus the page-level values the editor tunes
// alongside it (scale and spacing are site-wide, in settings.layout). Answers
// with the board when a change made elsewhere is in it too (#1314), and with
// those values when another of them was changed elsewhere. One changed in both
// places is refused, as the board is (#1374): the later save's went in with
// nothing said.
export async function updateBoardLayout(
  id: string,
  { sections, phone, areas, was, pageWas, ...page }: z.infer<typeof boardLayoutUpdateSchema>
): Promise<{ layout?: Arrangement; page?: PageLayout }> {
  return mutate((config) => {
    const board = config.boards.find((b) => b.id === id);
    if (!board) throw new UnknownBoardError(id);
    const held = pageOf(config.settings.layout);
    const elsewhere = PAGE_KEYS.filter((k) => pageWas?.every((w) => w[k] !== undefined && w[k] !== held[k]));
    if (elsewhere.some((k) => page[k] !== undefined && page[k] !== held[k]))
      throw new BoardChangedError(boardName(board), arrangementOf(board.layout, config.widgets), held);
    const { sent, layout } = broughtUp({ sections, phone, areas, was }, board, config.widgets, held);
    board.layout = arranged(sent, board.layout);
    config.settings.layout = { ...config.settings.layout, ...page };
    return { layout, page: elsewhere.some((k) => page[k] === undefined) ? pageOf(config.settings.layout) : undefined };
  });
}
