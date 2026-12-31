import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import StatusDetail from "@/components/StatusDetail";
import StatusBack from "@/components/StatusBack";
import SitePage, { PageHeader } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import { buttonClasses } from "@/lib/buttons";
import { checkAddresses } from "@/lib/check-address";
import { loadInside } from "@/lib/widgets/app-inside";
import DrawAgain from "@/components/DrawAgain";
import { LIVE_TILE_MS } from "@/components/useLiveTiles";

// Per-service status detail (#150): a large uptime graph, latency analytics,
// the windowed percentages for every range, the outage log, and the check's
// read-only configuration. Deep-linkable; the /status rows link here.
// `app` is a monitored app the viewer can see; `bar` the site bar, or View
// as's (#948) with `pub` read as the member.
export default async function StatusDetailPage({ pub, app, bar }: { pub: PublicConfig; app: PublicConfig["config"]["apps"][number]; bar: ReactNode }) {
  // `isAdmin` only unlocks the incident-note editor UI (#176) — presentation-
  // only trust, same as the home-page layout editor; the note API re-checks
  // the session on every write.
  const { config, isAdmin } = pub;
  const { settings } = config;
  const address = (await checkAddresses(isAdmin))(app);
  const { inside, live } = settings.statusChecks ? await loadInside([app.id], pub) : { inside: {}, live: false };

  return (
    <SitePage bar={bar}>
      {/* The menu's emphasized (unlinked) Status entry would strand a detail
          page without a way back up, so here, one level below a listed page,
          it stays a link and nothing is current. And a way back on the page
          itself (#917). */}
      <PageHeader title={app.name} above={<StatusBack />} />
      {live && <DrawAgain every={LIVE_TILE_MS} />}

      {settings.statusChecks ? (
        <StatusDetail
          app={{
            id: app.id,
            name: app.name,
            icon: app.icon,
            subtitle: app.subtitle,
            // For the admin's alone, as the list's (#982, #1190).
            url: address,
            inside: inside[app.id],
          }}
          check={{
            type: app.checkType,
            // For the admin's Check configuration alone (#902).
            url: address ?? "",
            expectStatus: isAdmin ? app.expectStatus : "",
            port: isAdmin ? (app.port ?? null) : null,
            dnsName: isAdmin ? (app.dnsName ?? "") : "",
          }}
          defaultRange={settings.statusDefaultRange}
          isAdmin={isAdmin}
          style={settings.statusStyle.page}
        />
      ) : (
        // Turning checks on is an admin's to do; a visitor is told only
        // that they're off (#632).
        <EmptyState
          title="Status checks aren't turned on"
          action={
            isAdmin && (
              <Link href="/admin/checks" className={buttonClasses("primary", "sm")}>
                Turn them on in Monitors
              </Link>
            )
          }
        />
      )}
    </SitePage>
  );
}
