import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { deliveryLogs } from "@/lib/delivery-log";

// Each alert channel's recent deliveries (#567), for the Alerts page: what
// it was sent, what became of each, and what it skipped and why. Only the
// channels configured now are answered for. Admin-only twice over: the proxy
// gates /api/alerts, and the route checks the session itself.
export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  if (!(await isAdminRequest(request, config.auth))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const channels = await deliveryLogs(config.settings.alerts.channels.map((c) => c.id));
  return NextResponse.json({ channels }, { headers: { "Cache-Control": "no-store" } });
}
