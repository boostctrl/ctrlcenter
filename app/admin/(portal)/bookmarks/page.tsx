import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import BookmarksPage from "@/components/admin/pages/BookmarksPage";

export const metadata: Metadata = { title: adminTitle("bookmarks") };

// ?edit=<id> names the bookmark whose editor is open (#585); see the Apps
// page for why it is read here.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("bookmarks").href);
  const { edit } = await searchParams;
  return <BookmarksPage edit={typeof edit === "string" ? edit : undefined} />;
}
