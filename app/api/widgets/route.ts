import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { z } from "zod";
import {
  InvalidWidgetsError,
  addWidget,
  duplicateWidget,
  readConfigInternal,
  replaceWidgets,
  restoreWidgets,
  widgetForAdmin,
} from "@/lib/config";
import { WIDGET_IDS } from "@/lib/widgets/defs";
import { widgetInstancesPatchSchema, widgetInstancesUpdateSchemaFor } from "@/lib/schema";
import { applyListPatch } from "@/lib/list-patch";
import { requireRecentAuth } from "@/lib/reauth";
import { widgetsChangeTarget } from "@/lib/reauth-targets";

// Admin-only: the widget instances (#297), as a list. A patch (#396: upsert /
// remove / order) is applied to the stored list, so an instance added
// meanwhile survives; a plain array replaces the list whole. The admin pages
// no longer save through it: since #588 a widget is stored one at a time
// (PUT /api/widgets/[id]) from its editor. It stays for scripts and restores.
export async function PUT(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const { auth, widgets: stored } = await readConfigInternal();
  let removed: string[] = [];
  let list: unknown = body;
  // Which of them were sent: a patch leaves the rest as stored.
  let sent: (id: string) => boolean = () => true;
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const patch = widgetInstancesPatchSchema.safeParse(body);
    if (!patch.success) {
      return NextResponse.json({ error: patch.error.issues[0]?.message ?? "Invalid widgets" }, { status: 400 });
    }
    removed = (patch.data.remove ?? []).filter((id) => stored.some((w) => w.id === id));
    list = applyListPatch(stored, patch.data);
    const upserted = new Set((patch.data.upsert ?? []).map((w) => (w as { id?: unknown }).id));
    sent = (id) => upserted.has(id);
  }
  // A list already past a cap on a kind (a 2.x file upgraded with more feed
  // cards than fit, #426) saves as long as it doesn't add another of that
  // kind, so the list can still be edited and trimmed down.
  const parsed = widgetInstancesUpdateSchemaFor(stored).safeParse(list);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid widgets" },
      { status: 400 }
    );
  }
  // Step-up (#378) when the save re-points an API widget's request or a
  // calendar's address or sign-in — where an env-held secret would go.
  // Compared as the form has them, so a password typed again asks as any does.
  if (widgetsChangeTarget(parsed.data.filter((w) => sent(w.id)), stored.map(widgetForAdmin))) {
    const recent = await requireRecentAuth(request, "Changing where a card reads from", auth);
    if (!recent.ok) return recent.response;
  }
  // A placeholder the form sent back stands for the stored credential (#382).
  return NextResponse.json((await replaceWidgets(restoreWidgets(parsed.data, stored), removed)).map(widgetForAdmin));
}

// Admin-only: add one widget of a type, with its defaults and a fresh id —
// the layout editor's palette (#303) — or a copy of one there is (#830,
// `copyOf`, its id). Answers with the new instance; placing
// it on a board is the editor's own layout save.
const addSchema = z.object({ type: z.enum(WIDGET_IDS as unknown as [string, ...string[]]), integration: z.string().min(1).max(64).optional() });
const copySchema = z.object({ copyOf: z.string().min(1).max(64) });

export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const copy = copySchema.safeParse(body);
  const parsed = addSchema.safeParse(body);
  if (!copy.success && !parsed.success) return NextResponse.json({ error: "Unknown widget type" }, { status: 400 });
  try {
    if (copy.success) {
      const made = await duplicateWidget(copy.data.copyOf);
      if (!made) return NextResponse.json({ error: "No such widget" }, { status: 404 });
      return NextResponse.json(widgetForAdmin(made), { status: 201 });
    }
    if (!parsed.success) return NextResponse.json({ error: "Unknown widget type" }, { status: 400 });
    return NextResponse.json(await addWidget(parsed.data.type as Parameters<typeof addWidget>[0], parsed.data.integration), { status: 201 });
  } catch (e) {
    if (e instanceof InvalidWidgetsError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
