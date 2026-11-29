import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import BoardsPage from "@/components/admin/pages/BoardsPage";

export const metadata: Metadata = { title: adminTitle("boards") };

export default async function Page() {
  await requireAdminPage(adminPage("boards").href);
  return <BoardsPage />;
}
