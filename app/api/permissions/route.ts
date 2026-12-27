import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { NotFoundError, readConfigInternal, updatePermissions } from "@/lib/config";
import { requireRecentAuth } from "@/lib/reauth";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

// What people see (#1183): Everyone's permission set, Members' and a
// group's. Each set sent replaces the one there, and what isn't sent stays.
// They come with GET /api/accounts. It changes who sees what for everyone at
// once, so it takes a recent confirmation, as renaming a group does.
export async function PUT(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer?.isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const recent = await requireRecentAuth(request, config.auth);
  if (!recent.ok) return recent.response;
  const parsed = permissionsUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { everyone, members, groups = {} } = parsed.data;
  const whose = [everyone && "everyone", members && "members", ...Object.keys(groups).map((g) => `the group ${g}`)].filter(Boolean);
  if (whose.length === 0) return NextResponse.json({ error: "Send a set to change" }, { status: 400 });
  try {
    const permissions = await updatePermissions(parsed.data);
    await recordSecurityEvent("permissions.changed", eventMeta(request, viewer.account.id), whose.join(", "));
    return NextResponse.json({ permissions });
  } catch (e) {
    if (e instanceof NotFoundError) return NextResponse.json({ error: "No such group" }, { status: 404 });
    throw e;
  }
}
