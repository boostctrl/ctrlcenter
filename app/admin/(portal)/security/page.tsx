import type { Metadata } from "next";
import { requireAdminViewer } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import SecurityPage from "@/components/admin/pages/SecurityPage";
import { securityPageData } from "@/lib/security-page";

export const metadata: Metadata = { title: adminTitle("security") };

// With all its cards from the first: the checklist, a thousand pixels, pushed
// what's under it down as it came (#1427), and so did the rest (#1527).
export default async function Page() {
  const admin = await requireAdminViewer(adminPage("security").href);
  return <SecurityPage data={await securityPageData(admin)} />;
}
