import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import GeneralPage from "@/components/admin/pages/GeneralPage";

export const metadata: Metadata = { title: adminTitle("general") };

export default async function Page() {
  await requireAdminPage(adminPage("general").href);
  return <GeneralPage />;
}
