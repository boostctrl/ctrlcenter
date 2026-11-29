import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import PeoplePage from "@/components/admin/pages/PeoplePage";

export const metadata: Metadata = { title: adminTitle("people") };

export default async function Page() {
  await requireAdminPage(adminPage("people").href);
  return <PeoplePage />;
}
