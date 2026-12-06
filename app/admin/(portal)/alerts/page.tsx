import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AlertsPage from "@/components/admin/pages/AlertsPage";

export const metadata: Metadata = { title: adminTitle("alerts") };

// ?edit=<id> names the item whose editor is open (#589), read here as on the
// Apps page.
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("alerts").href);
  const { edit, add } = await searchParams;
  return <AlertsPage edit={typeof edit === "string" ? edit : undefined} add={typeof add === "string" ? add : undefined} />;
}
