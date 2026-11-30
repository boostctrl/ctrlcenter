import { NextResponse, type NextRequest } from "next/server";
import { readConfigInternal } from "@/lib/config";
import { viewerOf } from "@/lib/api-auth";
import { visibleTo } from "@/lib/visibility";
import { currentStatuses } from "@/lib/status-current";
import type { StatusResponse } from "@/lib/status";
import { monitoredApps } from "@/lib/schema";

// Public endpoint (not behind the admin proxy) the dashboard polls to render
// online/offline dots. It only ever pings the admin-configured app URLs, never
// arbitrary user input, so there's no SSRF surface beyond the links already
// shown on the page.
export const dynamic = "force-dynamic";

// Each app's latest check from the background poller, with a briefly cached
// probe for what that can't answer (lib/status-current.ts, #278).

// The response now varies with the caller's session (private apps are filtered
// out for guests), and Next sends no Cache-Control of its own here — a shared
// cache in front of the app could legally store an admin's body and serve it
// to anonymous visitors. Forbid that explicitly on every response.
const NO_SHARED_CACHE = { "cache-control": "private, no-store" };

export async function GET(request: NextRequest) {
  const config = await readConfigInternal();
  const { settings, auth } = config;
  const apps = monitoredApps(config.apps);
  if (!settings.statusChecks) {
    const empty: StatusResponse = { checkedAt: Date.now(), results: [] };
    return NextResponse.json(empty, { headers: NO_SHARED_CACHE });
  }

  // Visibility is applied per response.
  const ids = new Set(
    visibleTo(apps, await viewerOf(request, auth)).map(
      (a) => a.id
    )
  );
  const now = Date.now();
  // Every app's result, visibility aside: a probe filled by an anonymous
  // caller still serves a later admin request in full.
  const current = await currentStatuses(apps, settings, now);
  // The response's "checked at" is its oldest result the caller sees.
  let checkedAt = now;
  for (const [id, at] of current.checkedAt) if (ids.has(id)) checkedAt = Math.min(checkedAt, at);
  if (current.probedAt !== null) checkedAt = Math.min(checkedAt, current.probedAt);

  const body: StatusResponse = {
    checkedAt,
    results: apps.flatMap((a) => {
      const r = current.results.get(a.id);
      return r && ids.has(a.id) ? [r] : [];
    }),
  };
  return NextResponse.json(body, { headers: NO_SHARED_CACHE });
}
