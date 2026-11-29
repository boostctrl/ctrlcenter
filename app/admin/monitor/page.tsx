import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/api-auth";
import { INTEGRATIONS_PATH } from "@/lib/admin-nav";

export const dynamic = "force-dynamic";

// The Monitor page is part of Integrations now (#584); its old address still
// leads there.
export default async function MonitorPage() {
  await requireAdminPage(INTEGRATIONS_PATH);
  redirect(INTEGRATIONS_PATH);
}
