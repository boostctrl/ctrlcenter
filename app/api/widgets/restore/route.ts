import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/api-auth";
import { InvalidWidgetsError, putBackWidgets, widgetForAdmin } from "@/lib/config";

// Undo for removing widgets (#1527): those removed under one name (`undo`, on
// DELETE /api/widgets/[id]) back as they were. Answers with every widget and
// every board as they are then.
const bodySchema = z.object({ undo: z.string().min(1).max(64) });

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const now = await putBackWidgets(parsed.data.undo);
    if (!now) return NextResponse.json({ error: "They were removed too long ago, or CtrlCenter has restarted since" }, { status: 404 });
    return NextResponse.json({ widgets: now.widgets.map(widgetForAdmin), boards: now.boards });
  } catch (e) {
    if (e instanceof InvalidWidgetsError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
