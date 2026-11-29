import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import ChecksPage from "@/components/admin/pages/ChecksPage";

export const metadata: Metadata = { title: adminTitle("checks") };

export default async function Page() {
  await requireAdminPage(adminPage("checks").href);
  return <ChecksPage />;
}
