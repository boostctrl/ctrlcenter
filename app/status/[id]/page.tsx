import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import StatusDetail from "@/components/StatusDetail";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import { navPages } from "@/lib/nav";
import { monitoredApps } from "@/lib/schema";
import SiteBar from "@/components/site-bar/SiteBar";

// Per-service status detail (#150): a large uptime graph, latency analytics,
// the windowed percentages for every range, the outage log, and the check's
// read-only configuration. Deep-linkable; the /status rows link here.
//
// Visibility is existence: readPublicConfig pre-filters private apps for
// guests, so an unknown id and a private one 404 identically — the page can't
// be used to probe which private apps exist (#133/#147).
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const { config } = await readPublicConfig();
  const app = config.apps.find((a) => a.id === id);
  return { title: app ? `${app.name} status` : "Status" };
}

export default async function StatusDetailRoute({ params }: Params) {
  const { id } = await params;
  // `isAdmin` only unlocks the incident-note editor UI (#176) — presentation-
  // only trust, same as the home-page layout editor; the note API re-checks
  // the session on every write.
  const pub = await readPublicConfig();
  const { config, isAdmin, viewer } = pub;
  const { settings } = config;
  const app = monitoredApps(config.apps).find((a) => a.id === id);
  if (!app) notFound();

  return (
    <>
      <SiteBar site={pub} current="status" here={`/status/${id}`} />
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div>
          {/* The strip's emphasized (unlinked) Status entry would strand a
              detail page without a way back up, so here — one level below a
              listed page — it stays a link and nothing is current. */}
          <PageNav current={null} {...navPages(config, viewer)} />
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
                  Admin → Checks
                </Link>
                .
              </>
            )}
          </p>
        )}
      </main>
      {settings.settingsButton && (
        <FloatingNav {...navPages(config, viewer)} />
      )}
    </>
  );
}
