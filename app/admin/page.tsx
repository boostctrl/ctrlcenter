import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/api-auth";
import { legacyAdminPath } from "@/lib/admin-nav";

export const dynamic = "force-dynamic";

// /admin itself, and the addresses the tabbed portal used (?tab=…&section=…)
// before each subject had a page of its own (#584): an old bookmark, a link
// in a sent alert or a saved help page still lands on the right page. The
// browser carries a #settings-card-… hash across the redirect.
export default async function AdminIndex({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const target = legacyAdminPath(one(params.tab), one(params.section));
  // Signing in returns to where the old address led.
  await requireAdminPage(target);
  redirect(target);
}
