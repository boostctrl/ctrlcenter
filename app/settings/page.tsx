import { redirect } from "next/navigation";
import { youHref } from "@/lib/you";

// Your own settings moved to /you (#638); this address still leads there,
// to the look it used to open on.
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(youHref(await searchParams, "look"));
}
