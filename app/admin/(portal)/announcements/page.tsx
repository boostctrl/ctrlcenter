import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AnnouncementsPage from "@/components/admin/pages/AnnouncementsPage";

export const metadata: Metadata = { title: adminTitle("announcements") };

// ?edit=<id> names the item whose editor is open (#589), read here as on the
// Apps page.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("announcements").href);
  const { edit } = await searchParams;
  return <AnnouncementsPage edit={typeof edit === "string" ? edit : undefined} />;
}
