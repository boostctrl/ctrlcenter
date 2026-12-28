import { NextRequest, NextResponse } from "next/server";
import { viewerOf } from "@/lib/api-auth";
import { readConfigInternal, updateAccount } from "@/lib/config";
import { accountSelfUpdateSchema } from "@/lib/schema";
import { eventMeta, recordSecurityEvent } from "@/lib/security-events";

// Whom this browser is signed in as, and as what (#1403): a page that's
// refused asks, to tell a session that ended from an account that's no
// longer an admin's.
export async function GET(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer || viewer.token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ id: viewer.account.id, role: viewer.account.role }, { headers: { "Cache-Control": "private, no-store" } });
}

// The signed-in account's own display name (#581): the one thing about an
// account that is its own to change here. Its sign-in name is fixed, and
// its role, groups and requirements are an admin's to set
// (PATCH /api/accounts/[id]). Not for an API token, which reads and never
// changes an account.
export async function PATCH(request: NextRequest) {
  const config = await readConfigInternal();
  const viewer = await viewerOf(request, config.auth);
  if (!viewer || viewer.token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = accountSelfUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  }
  const { name } = parsed.data;
  if (name === viewer.account.name) return NextResponse.json({ ok: true, name });
  await updateAccount(viewer.account.id, { name });
  await recordSecurityEvent("account.changed", eventMeta(request, viewer.account.id), viewer.account.id);
  return NextResponse.json({ ok: true, name });
}
