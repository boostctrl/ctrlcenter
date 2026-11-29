import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import TokensPage from "@/components/admin/pages/TokensPage";

export const metadata: Metadata = { title: adminTitle("tokens") };

export default async function Page() {
  await requireAdminPage(adminPage("tokens").href);
  return <TokensPage />;
}
