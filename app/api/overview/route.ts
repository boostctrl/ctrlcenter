import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/api-auth";
import { readConfigInternal } from "@/lib/config";
import { gatherOverview } from "@/lib/admin-overview-server";

// What needs the admin across the site (#591): the Overview page's content
// and the counts beside the sidebar's items, polled by the admin's frame so
// a problem shows from whichever page is open. It reads what the poller, the
// integrations' snapshot and the security checklist already hold; nothing is
// probed for it. Admin-only twice over: the proxy gates /api/overview, and
// the route re-checks the session itself.
export async function GET(request: NextRequest) {
  // One config read for the check and the facts alike (it is polled).
  const config = await readConfigInternal();
  if (!(await isAdminRequest(request, config.auth))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await gatherOverview(config), { headers: { "Cache-Control": "no-store" } });
}
