import type { NextRequest } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { configMtime } from "@/lib/config";
import { checkMinutes, monitoredApps } from "@/lib/schema";
import { getAppDetail, loadHistory } from "@/lib/status-history";
import { buildStatusFeed } from "@/lib/status-feed";
import { publicOrigin, siteOrigin } from "@/lib/public-origin";

// The status page as an Atom feed (#295): each visible app's outages, with
// their incident notes, plus the status announcements. Same visibility as the
// page: a feed reader has no session, so it sees the public apps only, and
// with status checks off just the announcements.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { config, viewer } = await readPublicConfig(request);
  const { settings } = config;
  const outages = [];
  if (settings.statusChecks) {
    await loadHistory();
    for (const app of monitoredApps(config.apps)) {
      const minutes = checkMinutes(app, settings.statusInterval);
      for (const outage of getAppDetail(app.id, "UTC", minutes).outages) {
        outages.push({ app: { id: app.id, name: app.name }, outage });
      }
    }
  }
  // A feed reader opens its links anywhere, so they're the address the site
  // is reached at, not the one the server listens on (#1399).
  const { origin, given } = siteOrigin(settings.siteUrl, publicOrigin(request));
  const body = buildStatusFeed({
    title: settings.title || "CtrlCenter",
    origin,
    now: Date.now(),
    outages,
    announcements: settings.statusAnnouncements,
    announcementsUpdated: await configMtime(),
    timeFormat: settings.timeFormat,
  });
  return new Response(body, {
    headers: {
      "content-type": "application/atom+xml; charset=utf-8",
      // A signed-in reader's lists the private apps they may see, a member's
      // as an admin's: never let a shared cache keep it. Nor one whose links
      // follow the request's own headers, which could be forged to send
      // everyone the cache serves somewhere else.
      "cache-control": viewer ? "private, no-store" : given ? "public, max-age=300" : "private, max-age=300",
    },
  });
}
