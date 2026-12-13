import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import StatusDetail from "@/components/StatusDetail";

// Per-service status detail (#150): a large uptime graph, latency analytics,
// the windowed percentages for every range, the outage log, and the check's
// read-only configuration. Deep-linkable; the /status rows link here.
// `app` is a monitored app the viewer can see; `bar` the site bar, or View
// as's (#948) with `pub` read as the member.
export default function StatusDetailPage({ pub, app, bar }: { pub: PublicConfig; app: PublicConfig["config"]["apps"][number]; bar: ReactNode }) {
  // `isAdmin` only unlocks the incident-note editor UI (#176) — presentation-
  // only trust, same as the home-page layout editor; the note API re-checks
  // the session on every write.
  const { config, isAdmin } = pub;
  const { settings } = config;

  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          {/* The strip's emphasized (unlinked) Status entry would strand a
              detail page without a way back up, so here — one level below a
              listed page — it stays a link and nothing is current. */}
          <h1 className="mt-3 text-3xl font-bold">{app.name}</h1>
        </div>

        {settings.statusChecks ? (
          <StatusDetail
            app={{
              id: app.id,
              name: app.name,
              icon: app.icon,
              subtitle: app.subtitle,
              url: app.url,
            }}
            check={{
              type: app.checkType,
              expectStatus: app.expectStatus,
              port: app.port ?? null,
            }}
            defaultRange={settings.statusDefaultRange}
            isAdmin={isAdmin}
          />
        ) : (
          // Turning checks on is an admin's to do; a visitor is told only
          // that they're off (#632).
          <p className="text-ink-60">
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
