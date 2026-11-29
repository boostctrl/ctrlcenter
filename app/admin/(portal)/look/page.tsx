import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import LookPage from "@/components/admin/pages/LookPage";

export const metadata: Metadata = { title: adminTitle("look") };

export default async function Page() {
  await requireAdminPage(adminPage("look").href);
  return <LookPage />;
}
