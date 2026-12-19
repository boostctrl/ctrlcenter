import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getSiteConfig, readConfigInternal } from "@/lib/config";
import { requireAdminViewer } from "@/lib/api-auth";
import { mayRunActions } from "@/lib/accounts";
import { integrationPath } from "@/lib/admin-nav";
import { getServiceDetail, liteIntegrationTarget } from "@/lib/monitor-detail";
import { integrationLabels } from "@/lib/services/ids";
import MonitorDetail from "@/components/monitor/MonitorDetail";
import IntegrationOff, { IntegrationPending } from "@/components/monitor/IntegrationOff";
import { isServiceConfigured } from "@/lib/services/registry";
import type { Integration } from "@/lib/schema";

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
  // A lite integration (#755) has no page: its address leads to the
  // service.
  const lite = liteIntegrationTarget(id, site.integrations, (await readConfigInternal()).apps);
  if (lite) redirect(lite);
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
      <Detail id={id} integrations={site.integrations} actions={mayRunActions(viewer.account, viewer.session)} />
    </Suspense>
  );
}

async function Detail({ id, integrations, actions }: { id: string; integrations: Integration[]; actions: boolean }) {
  const result = await getServiceDetail(id, integrations, actions);
  if (!result) notFound();
  return <MonitorDetail initial={result} />;
}
