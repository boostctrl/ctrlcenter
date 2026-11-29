import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import BookmarksPage from "@/components/admin/pages/BookmarksPage";

export const metadata: Metadata = { title: adminTitle("bookmarks") };

export default async function Page() {
  await requireAdminPage(adminPage("bookmarks").href);
  return <BookmarksPage />;
}
