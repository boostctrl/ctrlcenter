import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { restoreBookmark, restoreBookmarks } from "@/lib/config";
import { bookmarkRestoreSchema, bookmarksRestoreSchema } from "@/lib/schema";

// Undo for a delete (#307): restores the row with its original id and
// position. Takes one row ({ item, index }) or, after a bulk delete (#594),
// several ({ items: [{ item, index }, …] }).
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const many = bookmarksRestoreSchema.safeParse(body);
  if (many.success) return NextResponse.json(await restoreBookmarks(many.data.items));
  const parsed = bookmarkRestoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  return NextResponse.json(await restoreBookmark(parsed.data.item, parsed.data.index));
}
