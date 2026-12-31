import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { NotFoundError, readConfigInternal, updatePermissions } from "@/lib/config";
import { changeInWords } from "@/lib/permissions";
import { endPreview } from "@/lib/permissions-preview";
import { requireRecentAuth } from "@/lib/reauth";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

// What people see (#1183): what to give and take of Everyone's permission
// set, Members' and a group's, from the sets as they stand. They come with
// GET /api/accounts. It changes who sees what for everyone at once, so it
// takes a recent confirmation, as renaming a group does.
export async function PATCH(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const recent = await requireRecentAuth(request, "Changing what people may see and do", config.auth);
  if (!recent.ok) return recent.response;
  const parsed = permissionsUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const words = changeInWords(parsed.data);
  if (!words) return NextResponse.json({ error: "Send a set to change" }, { status: 400 });
  try {
    const permissions = await updatePermissions(parsed.data);
    // What this admin was looking at the site with (#1404) is how it is now.
    endPreview(viewer.session.id);
    await recordSecurityEvent("permissions.changed", eventMeta(request, viewer.account.id), words);
    return NextResponse.json({ permissions });
  } catch (e) {
    if (e instanceof NotFoundError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
