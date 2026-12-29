import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AppsPage from "@/components/admin/pages/AppsPage";

export const metadata: Metadata = { title: adminTitle("apps") };

// ?edit=<id> names the app whose editor is open (#585), and ?section= the
// section it opens on (the Checks page links to Monitoring, #589). Read here
// and handed down, for the page to be drawn with it from the first.
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do (?add=check on how it's checked, #1359), and ?filter= starts its filter (the security checklist's
// signed-out visitors, #1101).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("apps").href);
  const { edit, section, add, filter } = await searchParams;
  return (
    <AppsPage
      edit={typeof edit === "string" ? edit : undefined}
      section={typeof section === "string" ? section : undefined}
      add={typeof add === "string" ? add : undefined}
      filter={typeof filter === "string" ? filter : undefined}
    />
  );
}
