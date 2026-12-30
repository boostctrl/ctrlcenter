import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal, unknownGroup } from "@/lib/config";
import { endPreview, holdPreview, previewOf } from "@/lib/permissions-preview";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";

// Changes to what people see that aren't saved yet (#1404), for the admin
// making them to look at the site with (View as). What PATCH
// /api/permissions takes, kept for this session alone and for a while
// (lib/permissions-preview.ts): it changes nothing for anyone, so it asks for
// no confirmation. GET hands it back to the same session, for the page to have
// its ticks as they were, and DELETE ends it, once they're put back.
export async function POST(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = permissionsUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const unknown = unknownGroup(config, parsed.data);
  if (unknown !== null) return NextResponse.json({ error: unknown }, { status: 404 });
  holdPreview(viewer.session.id, parsed.data);
  return NextResponse.json({ ok: true });
}

export async function GET(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ change: previewOf(viewer.session.id) }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  endPreview(viewer.session.id);
  return NextResponse.json({ ok: true });
}
