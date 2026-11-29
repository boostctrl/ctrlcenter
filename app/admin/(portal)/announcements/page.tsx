import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AnnouncementsPage from "@/components/admin/pages/AnnouncementsPage";

export const metadata: Metadata = { title: adminTitle("announcements") };

export default async function Page() {
  await requireAdminPage(adminPage("announcements").href);
  return <AnnouncementsPage />;
}
