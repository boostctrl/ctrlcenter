import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AlertsPage from "@/components/admin/pages/AlertsPage";

export const metadata: Metadata = { title: adminTitle("alerts") };

export default async function Page() {
  await requireAdminPage(adminPage("alerts").href);
  return <AlertsPage />;
}
