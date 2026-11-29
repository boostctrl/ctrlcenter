import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/api-auth";
import { adminPage, adminTitle } from "@/lib/admin-nav";
import SignInPage from "@/components/admin/pages/SignInPage";

export const metadata: Metadata = { title: adminTitle("sign-in") };

export default async function Page() {
  await requireAdminPage(adminPage("sign-in").href);
  return <SignInPage />;
}
