import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import SecurityPage from "@/components/admin/pages/SecurityPage";
import { readConfigInternal } from "@/lib/config";
import { collectSecurityFacts, securityChecklist } from "@/lib/security-checklist";

export const metadata: Metadata = { title: adminTitle("security") };

// With the checklist from the first: it's a thousand pixels, and pushed all
// that's under it down as it came (#1427).
export default async function Page() {
  await requireAdminPage(adminPage("security").href);
  return <SecurityPage checklist={securityChecklist(await collectSecurityFacts(await readConfigInternal()))} />;
}
