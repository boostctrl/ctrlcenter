import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest, viewerOf } from "@/lib/api-auth";
import { sessionSettingsSchema } from "@/lib/schema";
import { sessionLines } from "@/lib/security-page";
import { getIdleHours, setIdleHours } from "@/lib/sessions";
import { requireRecentAuth } from "@/lib/reauth";

// Admin-only (gated by the /api/sessions proxy prefix and re-checked here).
// The active admin sessions (#365): GET lists them, newest activity first,
// with the caller's own marked, plus the idle timeout; PATCH sets the idle
// timeout. Ending sessions is the [id] and others routes.
export async function GET(request: NextRequest) {
  const viewer = await viewerOf(request);
  if (!viewer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // An admin sees every session; a member only its own (#423). `?own=1` is
  // the account page's: an admin's own too, as it says (#574).
  const all = viewer.isAdmin && request.nextUrl.searchParams.get("own") !== "1";
  return NextResponse.json(await sessionLines(viewer, !all));
}

export async function PATCH(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const parsed = sessionSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }
  // Lengthening the timeout extends how long a stolen session would live:
  // that takes a recent confirmation (#382). Shortening it never does.
  if (parsed.data.idleHours > (await getIdleHours())) {
    const recent = await requireRecentAuth(request, "Keeping people signed in for longer");
    if (!recent.ok) return recent.response;
  }
  const idleHours = await setIdleHours(parsed.data.idleHours);
  return NextResponse.json({ idleHours });
}
