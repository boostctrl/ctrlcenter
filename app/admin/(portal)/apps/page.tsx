import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AppsPage from "@/components/admin/pages/AppsPage";

export const metadata: Metadata = { title: adminTitle("apps") };

export default async function Page() {
  await requireAdminPage(adminPage("apps").href);
  return <AppsPage />;
}
