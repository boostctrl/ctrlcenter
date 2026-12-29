import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { monitoredApps } from "@/lib/schema";
import { askedRange } from "@/lib/status";
import StatusDetailPage from "@/components/site-pages/StatusDetailPage";
import SiteBar from "@/components/site-bar/SiteBar";

// Per-service status detail (#150), at /status/<id>: see StatusDetailPage.
//
// Visibility is existence: readPublicConfig pre-filters private apps for
// guests, so an unknown id and a private one 404 identically — the page can't
// be used to probe which private apps exist (#133/#147).
export const dynamic = "force-dynamic";

// `?range=` opens it on that range (#1256), as a status card's row does.
type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string | string[] }> };

export async function generateMetadata({ params }: Pick<Params, "params">): Promise<Metadata> {
  const { id } = await params;
  const { config } = await readPublicConfig();
  const app = config.apps.find((a) => a.id === id);
  return { title: app ? `${app.name} status` : "Status" };
}

export default async function StatusDetailRoute({ params, searchParams }: Params) {
  const { id } = await params;
  const range = askedRange((await searchParams).range);
  // `isAdmin` only unlocks the incident-note editor UI (#176) — presentation-
  // only trust, same as the home-page layout editor; the note API re-checks
  // the session on every write.
  const pub = await readPublicConfig();
  const app = monitoredApps(pub.config.apps).find((a) => a.id === id);
  if (!app) notFound();
  return <StatusDetailPage pub={pub} app={app} range={range} bar={<SiteBar site={pub} current="status" here={`/status/${id}`} />} />;
}
