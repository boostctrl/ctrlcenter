import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { pushReadings } from "@/lib/push";
import { checkQuestion } from "@/lib/status";
import { lastRead, loadHistory } from "@/lib/status-history";

// Admin-only: when each push check was last pinged and when the next ping is
// due (#1192), by the app's id. Apart from /api/status, which anyone who sees
// the app reads. One nothing has pinged yet says by when it's to be.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await loadHistory();
  const { apps, settings } = await readConfigInternal();
  const isDown = (id: string) => lastRead(id, checkQuestion({ url: "", checkType: "push" }))?.up === false;
  return NextResponse.json(pushReadings(apps, settings.statusInterval, isDown), { headers: { "Cache-Control": "no-store" } });
}
