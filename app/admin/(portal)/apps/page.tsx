import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import AppsPage from "@/components/admin/pages/AppsPage";

export const metadata: Metadata = { title: adminTitle("apps") };

// ?edit=<id> names the app whose editor is open (#585), and ?section= the
// section it opens on (the Checks page links to Monitoring, #589). Read here
// and handed down, not through useSearchParams, which would put the page
// behind a Suspense boundary (#132).
// ?add= opens a new one's editor (#735), as Jump to a setting's Add
// results do.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(adminPage("apps").href);
  const { edit, section, add } = await searchParams;
  return (
    <AppsPage
      edit={typeof edit === "string" ? edit : undefined}
      section={typeof section === "string" ? section : undefined}
      add={typeof add === "string" ? add : undefined}
    />
  );
}
