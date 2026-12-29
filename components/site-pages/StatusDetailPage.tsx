import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import StatusDetail from "@/components/StatusDetail";
import { SiteLink } from "@/components/SiteHref";
import { checkAddresses } from "@/lib/check-address";
import type { StatusRangeKey } from "@/lib/status";

// Per-service status detail (#150): a large uptime graph, latency analytics,
// the windowed percentages for every range, the outage log, and the check's
// read-only configuration. Deep-linkable; the /status rows link here.
// `app` is a monitored app the viewer can see; `bar` the site bar, or View
// as's (#948) with `pub` read as the member; `range` the one its address asks
// for, over the site's own.
export default async function StatusDetailPage({ pub, app, range, bar }: { pub: PublicConfig; app: PublicConfig["config"]["apps"][number]; range?: StatusRangeKey | null; bar: ReactNode }) {
  // `isAdmin` only unlocks the incident-note editor UI (#176) — presentation-
  // only trust, same as the home-page layout editor; the note API re-checks
  // the session on every write.
  const { config, isAdmin } = pub;
  const { settings } = config;
  const address = (await checkAddresses(isAdmin))(app);

  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          {/* The strip's emphasized (unlinked) Status entry would strand a
              detail page without a way back up, so here — one level below a
              listed page — it stays a link and nothing is current. And a way
              back on the page itself (#917): the bar's entry isn't on every
              screen, and View as has no bar. */}
          <SiteLink href="/status" className="on-page -ml-0.5 inline-flex min-h-11 items-center gap-1.5 pr-2 text-sm text-ink-60 hover:text-ink-90 md:min-h-0">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            Status
          </SiteLink>
          <h1 className="on-page-plain mt-1 text-3xl font-bold">{app.name}</h1>
        </div>

        {settings.statusChecks ? (
          <StatusDetail
            app={{
              id: app.id,
              name: app.name,
              icon: app.icon,
              subtitle: app.subtitle,
              // For the admin's alone, as the list's (#982, #1190).
              url: address,
            }}
            check={{
              type: app.checkType,
              // For the admin's Check configuration alone (#902).
              url: address ?? "",
              expectStatus: isAdmin ? app.expectStatus : "",
              port: isAdmin ? (app.port ?? null) : null,
              dnsName: isAdmin ? (app.dnsName ?? "") : "",
            }}
            defaultRange={range ?? settings.statusDefaultRange}
            isAdmin={isAdmin}
            style={settings.statusStyle.page}
          />
        ) : (
          // Turning checks on is an admin's to do; a visitor is told only
          // that they're off (#632).
          <p className="on-page text-ink-60">
            Status checks aren&apos;t turned on.
            {isAdmin && (
              <>
                {" "}
                Turn them on in{" "}
                <Link href="/admin/checks" className="underline hover:text-ink-80">
                  Admin → Monitors
                </Link>
                .
              </>
            )}
          </p>
        )}
      </main>
    </>
  );
}
