import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import ThemesPage from "@/components/admin/pages/ThemesPage";

export const metadata: Metadata = { title: adminTitle("themes") };

// ?edit=<key> names the theme whose editor is open (#587), read here as on
// the Apps page.
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("themes").href);
  const { edit, add } = await searchParams;
  return <ThemesPage edit={typeof edit === "string" ? edit : undefined} add={typeof add === "string" ? add : undefined} />;
}
