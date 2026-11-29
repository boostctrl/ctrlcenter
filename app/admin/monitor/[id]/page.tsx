import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/api-auth";
import { integrationPath } from "@/lib/admin-nav";

export const dynamic = "force-dynamic";

// An integration's page moved with the Monitor (#584). Alerts already sent
// link to this address, so it keeps leading to the integration.
export default async function MonitorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const target = integrationPath((await params).id);
  await requireAdminPage(target);
  redirect(target);
}
