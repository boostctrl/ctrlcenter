import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { bulkUpdateApps, deleteApps } from "@/lib/config";
import { appsBulkSchema, bulkDeleteSchema } from "@/lib/schema";

const invalid = (issues: { message: string }[]) =>
  NextResponse.json({ error: issues[0]?.message ?? "Invalid request" }, { status: 400 });

// Admin-only: move several apps to a group, tag them (#299), change who
// sees them (#594), and/or put them on boards or take them off (#662) at
// once. Answers with the apps and the groups (the
// named group may be new).
export async function PATCH(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = appsBulkSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  return NextResponse.json(await bulkUpdateApps(parsed.data));
}

// Admin-only: delete several apps at once (#594). Answers with each deleted
// app and the index it had, for an Undo through /api/apps/restore.
export async function DELETE(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = bulkDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error.issues);
  return NextResponse.json({ removed: await deleteApps(parsed.data.ids) });
}
