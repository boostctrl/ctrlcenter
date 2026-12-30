// Boards (#298, 3.0): several dashboards, each with its own arrangement and
// visibility. The first board is the home page at `/`; the others live at
// `/b/<id>`. Widget instances are shared: a board's rows place instances from
// the top-level `widgets` list by id, so one notes card can sit on two boards.
import { audienceInputSchema, audienceSchema } from "./audience";
import { z } from "zod";
import { listPatchOf } from "./input";
import { writtenAs } from "./shared";
import { DEFAULT_SECTIONS } from "../layout";
import { slugId } from "../slug";
import { areasInputSchema, boardLayoutSchema, hadLayoutsSchema, layoutRowInputSchema, phoneRowInputSchema, MAX_BOARD_ROWS } from "./layout";

// Board ids are the URL slug (/b/<id>), so the same rules as instance ids.
export const BOARD_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const boardId = z.string().min(1).max(64).regex(BOARD_ID_PATTERN);

export const MAX_BOARDS = 20;
export const MAX_BOARD_NAME = 60;
// An icon: what an app's icon takes — a dashboard-icons slug, an image URL,
// or an uploaded icon's address (#316).
export const MAX_ICON_LENGTH = 2048;

// Who can open a board: everyone, or only the signed-in admin. A private
// board is a 404 for everyone else, and never appears in their navigation.
// An enum rather than a flag so 3.1 can add group rules (#284).
export const BOARD_VISIBILITIES = ["public", "private"] as const;
export const boardVisibilitySchema = z.enum(BOARD_VISIBILITIES);
export type BoardVisibility = z.infer<typeof boardVisibilitySchema>;

// How a board looks opened as a kiosk (#649): as laid out, its own
// arrangement with no page chrome (#548), or ambient, a view built from its
// parts to read from across a room, laid out by what there is (#847,
// components/Ambient). Stored only when ambient; absent is as laid out.
export const KIOSK_VIEWS = ["layout", "ambient"] as const;
export const kioskViewSchema = z.enum(KIOSK_VIEWS);
export type KioskView = z.infer<typeof kioskViewSchema>;

// Stored visibility fails closed (#388): a value it doesn't know keeps the
// board but hides it, so a typo in hand-edited YAML can't publish a private
// board. Case is ignored, and `admin` (the word widget visibility uses) means
// private. Only a board with no visibility at all is public.
const storedVisibility = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const word = v.trim().toLowerCase();
  return word === "admin" ? "private" : word;
}, boardVisibilitySchema.catch("private")).register(writtenAs, { as: boardVisibilitySchema });

export const boardSchema = z.object({
  id: boardId,
  name: z.string().max(MAX_BOARD_NAME).catch("").default(""),
  visibility: storedVisibility.default("public"),
  // Who else may open a private board (#423); absent means admins only.
  audience: audienceSchema.optional().catch(undefined),
  // Shown before its name in the navigation (#316). Optional, so a board
  // without one stores nothing.
  icon: z.string().trim().min(1).max(MAX_ICON_LENGTH).optional().catch(undefined),
  // A gallery pack pinned as this board's theme (#337), by its gallery key
  // (#395; a name, for a pin saved before keys were stored); absent = the
  // site theme. Resolved by lib/board-theme.ts.
  theme: z.string().trim().min(1).max(40).optional().catch(undefined),
  // How it opens as a kiosk (#649); absent, or a word it doesn't know, is
  // as laid out.
  kiosk: kioskViewSchema.optional().catch(undefined),
  layout: boardLayoutSchema.default(boardLayoutSchema.parse({})),
});
export type Board = z.infer<typeof boardSchema>;

// A fresh config's single board: the stock arrangement, public.
export const HOME_BOARD_ID = "home";
export const DEFAULT_BOARDS: Board[] = [
  boardSchema.parse({
    id: HOME_BOARD_ID,
    name: "Home",
    layout: { sections: DEFAULT_SECTIONS },
  }),
];

// Stored leniently: a board that won't parse is dropped, a repeated id keeps
// its first board, and a list left empty falls back to the stock board, so
// there is always a home page.
export const boardsSchema = z
  .array(z.unknown())
  .catch([])
  .default(DEFAULT_BOARDS)
  .transform((rows): Board[] => {
    const seen = new Set<string>();
    const out: Board[] = [];
    for (const row of rows) {
      const parsed = boardSchema.safeParse(row);
      if (!parsed.success || seen.has(parsed.data.id)) continue;
      seen.add(parsed.data.id);
      out.push(parsed.data);
    }
    return out.length > 0 ? out.slice(0, MAX_BOARDS) : DEFAULT_BOARDS;
  })
  .register(writtenAs, { as: z.array(boardSchema).max(MAX_BOARDS) });

// The board's display name: its own, else its id.
export const boardName = (board: Pick<Board, "id" | "name">): string =>
  board.name.trim() || board.id;

// A new board's id (its URL, /b/<id>): the name made URL-safe, kept unique.
export const newBoardId = (name: string, taken: readonly string[]): string =>
  slugId(name, taken, "board");

// Admin input (PUT /api/boards): the whole list, in order. A board sent
// without `layout` keeps its stored rows (a new one starts empty), so this
// form can't overwrite an arrangement the editor saved meanwhile. With one,
// its phone's own arrangement (#828) and its sections (#829) stay, unless
// they're sent too. `icon`
// works the same way: left out, the stored one stays; "" clears it. So does
// `theme` (#337), and `kiosk` (#649), where "layout" clears it.
export const boardsUpdateSchema = z
  .array(
    z.object({
      id: boardId,
      name: z.string().max(MAX_BOARD_NAME),
      visibility: boardVisibilitySchema,
      // Left out, the stored audience stays; null clears it (#423).
      audience: audienceInputSchema.nullable().optional(),
      icon: z.string().trim().max(MAX_ICON_LENGTH).optional(),
      theme: z.string().trim().max(40).optional(),
      kiosk: kioskViewSchema.optional(),
      layout: z
        .object({
          sections: z.array(layoutRowInputSchema).max(MAX_BOARD_ROWS),
          phone: z.array(phoneRowInputSchema).max(MAX_BOARD_ROWS).nullable().optional(),
          areas: areasInputSchema.optional(),
          was: hadLayoutsSchema,
        })
        .optional(),
    })
  )
  .min(1)
  .max(MAX_BOARDS)
  .superRefine((list, ctx) => {
    const ids = new Set<string>();
    list.forEach((b, i) => {
      if (ids.has(b.id)) ctx.addIssue({ code: "custom", message: "Duplicate board id", path: [i, "id"] });
      ids.add(b.id);
    });
  });
export type BoardsUpdate = z.infer<typeof boardsUpdateSchema>;

// One board as the list PUT takes it.
export const boardUpdateItemSchema = boardsUpdateSchema.element;
// The patch form (#396): the boards this form touched, ids to drop, and the
// order when it changed. Applied to the stored list, then held to the whole
// list's rules (at least one board, at most MAX_BOARDS).
export const boardsPatchSchema = listPatchOf(boardUpdateItemSchema);
