import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AnnouncementsPage from "@/components/admin/pages/AnnouncementsPage";

export const metadata: Metadata = { title: adminTitle("announcements") };

// ?edit=<id> names the item whose editor is open (#589), read here as on the
// Apps page.
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do; ?add=maintenance, a maintenance window's, and ?add=incident
// an incident's (#968).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("announcements").href);
  const { edit, add } = await searchParams;
  return <AnnouncementsPage edit={typeof edit === "string" ? edit : undefined} add={typeof add === "string" ? add : undefined} />;
}
