import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getSiteConfig, readConfigInternal } from "@/lib/config";
import { requireAdminViewer } from "@/lib/api-auth";
import { mayRunActions } from "@/lib/accounts";
import { integrationPath } from "@/lib/admin-nav";
import { getServiceDetail } from "@/lib/monitor-detail";
import { integrationLabels } from "@/lib/services/ids";
import MonitorDetail from "@/components/monitor/MonitorDetail";
import IntegrationOff, { IntegrationPending } from "@/components/monitor/IntegrationOff";
import { isServiceConfigured } from "@/lib/services/registry";
import { TORRENT_SORT_COOKIE, torrentSortFrom } from "@/lib/torrent-sort";
import type { AppItem, Integration } from "@/lib/schema";

// One integration's own page (#208, by id since #300): the full lists, extra
// fields, and actions its tile sheds. Gated as the Integrations page is, and
// its data plane (/api/monitor/[id]) the same two ways. Server-rendered from
// getServiceDetail, then kept fresh by polling that route.
type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const label = integrationLabels((await getSiteConfig()).integrations)[id];
  return { title: label ? `${label} — Integrations` : "Integrations — Admin" };
}

export default async function Page({ params }: Params) {
  const { id } = await params;
  const viewer = await requireAdminViewer(integrationPath(id));
  const site = await getSiteConfig();
  const { apps } = await readConfigInternal();
  // One turned off, or without an address, says so (#1138), where it
  // answered "Page not found"; an unknown id still does.
  const integration = site.integrations.find((i) => i.id === id);
  if (!integration) notFound();
  const label = integrationLabels(site.integrations)[id];
  if (!isServiceConfigured(integration)) {
    return <IntegrationOff id={id} label={label} service={integration.type} off={!integration.enabled} />;
  }
  // Its header at once, and the rest as the service answers (#1138).
  return (
    <Suspense fallback={<IntegrationPending label={label} service={integration.type} />}>
      <Detail id={id} integrations={site.integrations} apps={apps} actions={mayRunActions(viewer.account, viewer.session)} />
    </Suspense>
  );
}

async function Detail({ id, integrations, apps, actions }: { id: string; integrations: Integration[]; apps: AppItem[]; actions: boolean }) {
  const result = await getServiceDetail(id, integrations, actions, apps);
  if (!result) notFound();
  // In the order this browser last had them in, from the first paint (#1475).
  const torrentSort = result.service === "qbittorrent" ? torrentSortFrom((await cookies()).get(TORRENT_SORT_COOKIE)?.value) : undefined;
  return <MonitorDetail initial={result} torrentSort={torrentSort} />;
}
