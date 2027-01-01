import { NextResponse, type NextRequest } from "next/server";
import { readConfigInternal } from "@/lib/config";
import { refusedToken, viewerOf } from "@/lib/api-auth";
import { visibleTo } from "@/lib/visibility";
import { checkMinutes, monitoredApps } from "@/lib/schema";
import { loadHistory, getHistory } from "@/lib/status-history";
import { isValidTimeZone } from "@/lib/datetime";
import { checkQuestion, type StatusHistory } from "@/lib/status";

// Public read of the recorded uptime history (per-app uptime % + daily timeline)
// the /status page charts. The data is produced by the background poller; here we
// just read the in-memory store (loading from disk if the poller hasn't yet). The
// optional `tz` query param buckets the daily timeline by the visitor's calendar
// day (validated; falls back to UTC).
export const dynamic = "force-dynamic";

// Session-dependent since private apps are filtered per caller, and Next sends
// no Cache-Control of its own — keep shared caches from serving an admin's
// body to guests (same as /api/status).
const NO_SHARED_CACHE = { "cache-control": "private, no-store" };

export async function GET(request: NextRequest) {
  const { settings, apps, auth } = await readConfigInternal();
  const viewer = await viewerOf(request, auth);
  const refused = refusedToken(request, viewer);
  if (refused) return refused;
  if (!settings.statusChecks) {
    const empty: StatusHistory = { generatedAt: Date.now(), apps: [] };
    return NextResponse.json(empty, { headers: NO_SHARED_CACHE });
  }
  await loadHistory();
  const tz = request.nextUrl.searchParams.get("tz") ?? "";
  const timeZone = isValidTimeZone(tz) ? tz : "UTC";
  // Each app's poll cadence caps how long its 1h reading holds in the
  // timeline (its own interval, else the global one, #292). History
  // is recorded for every app; only the caller's visible ids are read out.
  const visible = visibleTo(monitoredApps(apps), viewer);
  const byId = new Map(visible.map((a) => [a.id, a]));
  return NextResponse.json(
    getHistory(
      visible.map((a) => a.id),
      timeZone,
      (id) => checkMinutes(byId.get(id) ?? {}, settings.statusInterval),
      (id) => checkQuestion(byId.get(id)!)
    ),
    { headers: NO_SHARED_CACHE }
  );
}
