import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { InvalidWidgetsError, readConfigInternal, removeWidget, saveWidget, widgetForEditing, restoreWidgets, widgetForAdmin } from "@/lib/config";
import { widgetInstanceUpdateSchema, type WidgetInstance } from "@/lib/schema";
import { requireRecentAuth } from "@/lib/reauth";
import { widgetsChangeTarget } from "@/lib/reauth-targets";

// Admin-only: one widget instance, edited in place from the layout editor
// (#303). GET answers with the instance as stored (secrets included) and what
// its editor offers to pick from; PUT saves it, or adds it when the id is
// new, leaving every other instance untouched; DELETE removes it and its rows
// on every board (#318), or, with `?onlyOn=<board>`, refuses when another
// board shows it (#1313), and with `&as=<widgetStamp>`, when it's been changed.
// `&undo=<name>` keeps it a while, for /api/widgets/restore (#1527).
const UNDO_NAME = /^[A-Za-z0-9-]{1,64}$/;
type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const context = await widgetForEditing((await params).id);
  if (!context) return NextResponse.json({ error: "No such widget" }, { status: 404 });
  // Credentials stay on the server (#382): placeholders in their place.
  return NextResponse.json({ ...context, widget: widgetForAdmin(context.widget) });
}

export async function PUT(request: NextRequest, { params }: Params) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const parsed = widgetInstanceUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid widget" }, { status: 400 });
  }
  if (parsed.data.id !== id) {
    return NextResponse.json({ error: "The widget id doesn't match the address" }, { status: 400 });
  }
  // Step-up (#378) when the save re-points an API widget's request or a
  // calendar's address or sign-in — where an env-held secret would go.
  // Compared as the form has them, so a password typed again asks as any does.
  const { auth, widgets: stored } = await readConfigInternal();
  if (widgetsChangeTarget([parsed.data as WidgetInstance], stored.map(widgetForAdmin))) {
    const recent = await requireRecentAuth(request, "Changing where a card reads from", auth);
    if (!recent.ok) return recent.response;
  }
  // A placeholder the form sent back stands for the stored credential (#382).
  const [incoming] = restoreWidgets([parsed.data as WidgetInstance], stored);
  try {
    return NextResponse.json(widgetForAdmin(await saveWidget(incoming)));
  } catch (e) {
    if (e instanceof InvalidWidgetsError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const asked = request.nextUrl.searchParams;
  const undo = asked.get("undo") ?? undefined;
  if (undo !== undefined && !UNDO_NAME.test(undo)) return NextResponse.json({ error: "Not a name for Undo" }, { status: 400 });
  const removed = await removeWidget((await params).id, { on: asked.get("onlyOn") ?? undefined, as: asked.get("as") ?? undefined, undo });
  if (removed === "changed") return NextResponse.json({ error: "It's been changed since" }, { status: 409 });
  if (removed === "elsewhere") return NextResponse.json({ error: "It's on another board too" }, { status: 409 });
  if (!removed) return NextResponse.json({ error: "No such widget" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
