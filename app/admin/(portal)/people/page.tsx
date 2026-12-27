import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import PeoplePage from "@/components/admin/pages/PeoplePage";

export const metadata: Metadata = { title: adminTitle("people") };

// ?edit=<id> names the account whose editor is open (#590), and ?section=
// the section it opens on (the Overview links to Sign-in, #591), read here
// as on the Apps page.
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do. ?view= opens on the groups or the permissions (#1183).
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("people").href);
  const { edit, section, add, view } = await searchParams;
  return (
    <PeoplePage
      edit={typeof edit === "string" ? edit : undefined}
      section={typeof section === "string" ? section : undefined}
      add={typeof add === "string" ? add : undefined}
      view={view === "groups" || view === "permissions" ? view : undefined}
    />
  );
}
