import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import WebhooksPage from "@/components/admin/pages/WebhooksPage";

export const metadata: Metadata = { title: adminTitle("webhooks") };

export default async function Page() {
  await requireAdminPage(adminPage("webhooks").href);
  return <WebhooksPage />;
}
