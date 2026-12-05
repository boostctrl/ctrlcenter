import { redirect } from "next/navigation";
import { accountHref } from "@/lib/account-page";

// Your own settings moved to My account (#638, #698); this address still
// leads there, to the look it used to open on.
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(accountHref(await searchParams, "look"));
}
