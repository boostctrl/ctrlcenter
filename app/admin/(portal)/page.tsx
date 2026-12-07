import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/api-auth";
import { ADMIN_HOME, adminTitle, legacyAdminPath } from "@/lib/admin-nav";
import { overviewForRequest } from "@/lib/admin-overview-server";
import { listSecurityEvents } from "@/lib/security-events";
import { appVersion } from "@/lib/version";
import OverviewPage from "@/components/admin/pages/OverviewPage";

export const metadata: Metadata = { title: adminTitle("overview") };
export const dynamic = "force-dynamic";

// How many of the latest security events the Overview lists; the rest are on
// the Security page.
const RECENT = 6;

// /admin: the Overview (#591), where the admin opens. It also still answers
// the addresses the tabbed portal used (?tab=…&section=…) before each
// subject had a page of its own (#584): an old bookmark, a link in a sent
// alert or a saved help page lands on the page that took its place. The
// browser carries a #settings-card-… hash across the redirect.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const target = legacyAdminPath(one(params.tab), one(params.section));
  // Signing in returns to where the old address led.
  await requireAdminPage(target);
  if (target !== ADMIN_HOME) redirect(target);
  return <OverviewPage initial={await overviewForRequest()} events={await listSecurityEvents(RECENT)} version={appVersion()} />;
}
