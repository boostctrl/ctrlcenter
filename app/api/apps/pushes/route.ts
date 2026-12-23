import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { pushReadings } from "@/lib/push";

// Admin-only: when each push check was last pinged and when the next ping is
// due (#1192), by the app's id. Apart from /api/status, which anyone who sees
// the app reads. An app nothing has pinged since CtrlCenter started isn't in
// it: its state says so.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { apps, settings } = await readConfigInternal();
  return NextResponse.json(pushReadings(apps, settings.statusInterval), { headers: { "Cache-Control": "no-store" } });
}
