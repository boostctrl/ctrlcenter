import { NextResponse, type NextRequest } from "next/server";
import { readConfigInternal } from "@/lib/config";
import { refusedToken, viewerOf } from "@/lib/api-auth";
import { getMonitorSnapshot } from "@/lib/monitor";
import { visibleTo } from "@/lib/visibility";
import { currentStatuses } from "@/lib/status-current";
import { maintenanceApps } from "@/lib/status-announcements";
import { loadHistory } from "@/lib/status-history";
import { currentOutageStart } from "@/lib/status-history/store";
import { statusTrouble } from "@/lib/status-trouble";
import { forHousehold, forVisitor, isOutage, type StatusResponse } from "@/lib/status";
import { checkMinutes, monitoredApps } from "@/lib/schema";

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
  // Visibility is applied per response.
  const viewer = await viewerOf(request, auth);
  const refused = refusedToken(request, viewer);
  if (refused) return refused;
  const now = Date.now();
  // The apps in a maintenance window that have no result to say it with (#1527).
  // Told as `planned` is of one that has (forVisitor): not to a visitor.
  const plannedBut = (answered: (id: string) => boolean) => {
    const held = viewer ? maintenanceApps(settings.statusAnnouncements, now) : new Set<string>();
    const planned = visibleTo(config.apps, viewer).flatMap((a) => (held.has(a.id) && !answered(a.id) ? [a.id] : []));
    return planned.length > 0 ? { planned } : {};
  };
  if (!settings.statusChecks) {
    const empty: StatusResponse = { checkedAt: now, results: [], ...plannedBut(() => false) };
    return NextResponse.json(empty, { headers: NO_SHARED_CACHE });
  }

  const ids = new Set(visibleTo(apps, viewer).map((a) => a.id));
  // Every app's result, visibility aside: a probe filled by an anonymous
  // caller still serves a later admin request in full.
  const current = await currentStatuses(apps, settings, now);
  // The response's "checked at" is its oldest result the caller sees.
  let checkedAt = now;
  for (const [id, at] of current.checkedAt) if (ids.has(id)) checkedAt = Math.min(checkedAt, at);
  if (current.probedAt !== null) checkedAt = Math.min(checkedAt, current.probedAt);
  // When the first of them is due again (#1395). A push check is read as it
  // stands each time, so it's never waited for.
  const due = apps.flatMap((a) => {
    const at = current.checkedAt.get(a.id);
    return at !== undefined && ids.has(a.id) && a.checkType !== "push" ? [at + checkMinutes(a, settings.statusInterval) * 60_000] : [];
  });

  // The poller's marks, read from disk where it hasn't run yet.
  if ([...current.results.values()].some((r) => ids.has(r.id) && isOutage(r))) await loadHistory().catch(() => undefined);
  // What's wrong with the integrations, for an admin at a browser (#916). A
  // token has its own routes for those.
  const trouble = viewer?.isAdmin && !viewer.token ? statusTrouble(await getMonitorSnapshot(config.integrations, false, { known: true }), now) : null;
  const body: StatusResponse = {
    checkedAt,
    ...(due.length > 0 ? { nextCheckAt: Math.min(...due) } : {}),
    results: apps.flatMap((a) => {
      const r = current.results.get(a.id);
      if (!r || !ids.has(a.id)) return [];
      // Since when, for one that's down: what the history read gives the
      // same callers already (#819).
      const since = isOutage(r) ? currentOutageStart(a.id) : null;
      const at = a.checkType === "push" ? null : (current.checkedAt.get(a.id) ?? current.probedAt);
      const full = { ...r, ...(at !== null ? { checkedAt: at } : {}), ...(since !== null ? { downSince: since } : {}) };
      // The code and the reason are an admin's; anyone else gets words (#1183).
      return [viewer?.isAdmin ? full : viewer ? forHousehold(full) : forVisitor(full)];
    }),
    ...plannedBut((id) => current.results.has(id)),
    ...(trouble ? { integrations: trouble } : {}),
  };
  return NextResponse.json(body, { headers: NO_SHARED_CACHE });
}
