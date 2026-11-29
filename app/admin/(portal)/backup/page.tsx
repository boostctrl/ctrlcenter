import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import BackupPage from "@/components/admin/pages/BackupPage";

export const metadata: Metadata = { title: adminTitle("backup") };

export default async function Page() {
  await requireAdminPage(adminPage("backup").href);
  return <BackupPage />;
}
