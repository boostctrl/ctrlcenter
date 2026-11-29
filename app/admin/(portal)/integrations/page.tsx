import type { Metadata } from "next";
import { getSiteConfig } from "@/lib/config";
import { requireAdminPage } from "@/lib/api-auth";
import { adminTitle, INTEGRATIONS_PATH } from "@/lib/admin-nav";
import { getMonitorSnapshot } from "@/lib/monitor";
import IntegrationsPage from "@/components/admin/pages/IntegrationsPage";

export const metadata: Metadata = { title: adminTitle("integrations") };

// The configured integrations, live (#190, #191, #207), each card opening
// how it is connected (#586). Admin-only twice over, as every admin page is: the proxy's
// session gate covers /admin, and the page re-checks the session itself so a
// proxy bypass can't serve it. Its data plane (/api/monitor) is gated the
// same two ways: integration snapshots never reach an anonymous request, even
// by direct URL.
// ?edit=<id> names the integration whose editor is open (#586), read here as
// on the Apps page.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(INTEGRATIONS_PATH);
  const site = await getSiteConfig();
  const snapshot = await getMonitorSnapshot(site.integrations, site.twoFactorEnabled);
  const { edit } = await searchParams;
  return <IntegrationsPage snapshot={snapshot} edit={typeof edit === "string" ? edit : undefined} />;
}
