import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { deleteBoard } from "@/lib/config";

// Admin-only: delete a board, and with `?cards=own` the cards that are on no
// other board (#827), which are worked out here as it's deleted. Answers with
// the ids of the cards that went. Without `cards`, a board's widgets stay.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const removed = await deleteBoard((await params).id, request.nextUrl.searchParams.get("cards") === "own");
  if (removed === "unknown") return NextResponse.json({ error: "No such board" }, { status: 404 });
  if (removed === "last") return NextResponse.json({ error: "A site has at least one board" }, { status: 400 });
  return NextResponse.json({ widgets: removed });
}
