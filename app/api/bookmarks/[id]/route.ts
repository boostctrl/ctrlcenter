import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { updateBookmark, deleteBookmark } from "@/lib/config";
import { itemMutationErrorResponse } from "@/lib/api-errors";
import { bookmarkUpdateSchema } from "@/lib/schema";

// Change some of its fields. With `was`, the item as the sender had it, only
// those it changed are (#1529): one changed elsewhere since stays, and one
// changed in both places is a 409, with what's stored. One that has been
// deleted since is a 404, or with `restoreAt` is added again there.
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const parsed = bookmarkUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const { was, restoreAt, ...change } = parsed.data;
    const bookmark = await updateBookmark(id, change, { was, restoreAt });
    return NextResponse.json(bookmark);
  } catch (error) {
    return itemMutationErrorResponse(error);
  }
}

// Answers with what was deleted, as it was stored, for an Undo.
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  return NextResponse.json({ ok: true, removed: await deleteBookmark(id) });
}
