import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/api-auth";
import { BOARD_TEMPLATE_IDS } from "@/lib/board-templates";
import { BoardChangedError, CantAddBoardError, addBoard, readConfigInternal, replaceBoards, widgetForAdmin } from "@/lib/config";
import { CARD_AUDIENCES, MAX_BOARD_NAME, boardsPatchSchema, boardsUpdateSchema } from "@/lib/schema";
import { applyListPatch } from "@/lib/list-patch";

// Admin-only: the board list (#298) — names, order and visibility. Settings →
// Layout and the editor's board menu send what they changed since their last
// save (#396: upsert / remove / order, applied to the stored list, so a
// rename in one tab can't delete a board another tab created or send its
// visibility back as it was at page load); a plain array replaces the list
// whole. A board sent without a layout keeps its stored arrangement, and one
// the patch doesn't name keeps its icon and theme too. A layout sent with the
// one it was changed from has what was changed elsewhere since too (#1314).
export async function PUT(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  let list: unknown = body;
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const patch = boardsPatchSchema.safeParse(body);
    if (!patch.success) {
      return NextResponse.json({ error: patch.error.issues[0]?.message ?? "Invalid boards" }, { status: 400 });
    }
    // The stored boards as update items that change nothing: icon, theme and
    // layout left out, which replaceBoards reads as "keep".
    const { boards } = await readConfigInternal();
    list = applyListPatch(
      boards.map(({ id, name, visibility }) => ({ id, name, visibility })),
      patch.data
    );
  }
  const parsed = boardsUpdateSchema.safeParse(list);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid boards" },
      { status: 400 }
    );
  }
  try {
    return NextResponse.json(await replaceBoards(parsed.data));
  } catch (e) {
    if (e instanceof BoardChangedError) {
      return NextResponse.json(
        { error: `${e.name} was changed elsewhere since you opened this page. Reload to see it as it is now, then make your change again.` },
        { status: 409 }
      );
    }
    throw e;
  }
}

// Admin-only: add one board, empty or from a template (#827). Answers with
// the board and the widgets made for it.
const addSchema = z.object({
  name: z.string().trim().min(1, "Give the board a name").max(MAX_BOARD_NAME),
  template: z.enum(BOARD_TEMPLATE_IDS).default("empty"),
  // Who sees the services' tiles on it (#1294).
  tiles: z.enum(CARD_AUDIENCES).default("admin"),
});

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = addSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid board" }, { status: 400 });
  }
  try {
    const { board, widgets } = await addBoard(parsed.data.name, parsed.data.template, parsed.data.tiles);
    return NextResponse.json({ board, widgets: widgets.map(widgetForAdmin) }, { status: 201 });
  } catch (e) {
    if (e instanceof CantAddBoardError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
