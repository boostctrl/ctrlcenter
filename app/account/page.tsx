import { redirect } from "next/navigation";
import { youHref } from "@/lib/you";

// The account page moved to /you (#638); this address still leads there, to
// Sign-in when it came about signing in (a password to change, an invite
// just taken, a provider connected or not), else to the profile.
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const aboutSignIn = ["change", "welcome", "provider", "providerError"].some((k) => k in query);
  redirect(youHref(query, aboutSignIn ? "sign-in" : "profile"));
}
