import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import BoardsPage from "@/components/admin/pages/BoardsPage";

export const metadata: Metadata = { title: adminTitle("boards") };

// ?edit=<id> names the widget whose editor is open (#588), read here as on
// the Apps page; ?board=<id> the board the page starts on.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("boards").href);
  const { edit, board } = await searchParams;
  return <BoardsPage edit={typeof edit === "string" ? edit : undefined} board={typeof board === "string" ? board : undefined} />;
}
