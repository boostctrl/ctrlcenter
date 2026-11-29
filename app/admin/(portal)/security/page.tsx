import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import SecurityPage from "@/components/admin/pages/SecurityPage";

export const metadata: Metadata = { title: adminTitle("security") };

export default async function Page() {
  await requireAdminPage(adminPage("security").href);
  return <SecurityPage />;
}
