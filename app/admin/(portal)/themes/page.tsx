import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import ThemesPage from "@/components/admin/pages/ThemesPage";

export const metadata: Metadata = { title: adminTitle("themes") };

export default async function Page() {
  await requireAdminPage(adminPage("themes").href);
  return <ThemesPage />;
}
