import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSiteConfig, readConfigInternal } from "@/lib/config";
import { requireAdminPage } from "@/lib/api-auth";
import { integrationPath } from "@/lib/admin-nav";
import { getServiceDetail, liteIntegrationTarget } from "@/lib/monitor-detail";
import { integrationLabels } from "@/lib/services/ids";
import MonitorDetail from "@/components/monitor/MonitorDetail";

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
  await requireAdminPage(integrationPath(id));
  const site = await getSiteConfig();
  // A lite integration (#755) has no page: its address leads to the
  // service.
  const lite = liteIntegrationTarget(id, site.integrations, (await readConfigInternal()).apps);
  if (lite) redirect(lite);
  // An unknown id 404s the same way an unconfigured integration does.
  const result = await getServiceDetail(id, site.integrations, site.twoFactorEnabled);
  if (!result) notFound();
  return <MonitorDetail initial={result} />;
}
