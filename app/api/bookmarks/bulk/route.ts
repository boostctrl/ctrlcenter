import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { bulkUpdateBookmarks, deleteBookmarks } from "@/lib/config";
import { bookmarksBulkSchema, bulkDeleteSchema } from "@/lib/schema";

const invalid = (issues: { message: string }[]) =>
  NextResponse.json({ error: issues[0]?.message ?? "Invalid request" }, { status: 400 });

// Admin-only: move several bookmarks to a group and/or change who sees them
// at once (#594). Answers with the bookmarks and the groups (the named group
// may be new).
export async function PATCH(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bookmarksBulkSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  return NextResponse.json(await bulkUpdateBookmarks(parsed.data));
}

// Admin-only: delete several bookmarks at once (#594). Answers with each
// deleted bookmark and the index it had, for an Undo through
// /api/bookmarks/restore.
export async function DELETE(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bulkDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  return NextResponse.json({ removed: await deleteBookmarks(parsed.data.ids) });
}
