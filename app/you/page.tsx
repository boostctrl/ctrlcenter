import { redirect } from "next/navigation";
import { accountHref } from "@/lib/account-page";

// My account was here from 3.5.0 (#638) until it moved to /account (#698).
// A bookmark, or a link in an older email, still leads there, to the same
// section.
export default async function OldAccountAddress({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(accountHref(await searchParams));
}
