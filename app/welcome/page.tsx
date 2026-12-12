import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { resolveThemePacks } from "@/lib/theme";
import { usesEnvPassword } from "@/lib/accounts";
import WelcomeFlow from "@/components/welcome/WelcomeFlow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Welcome" };

// A new account's first steps (#644), after its first sign-in: for an
// account whose welcome is still to come, else on to the dashboard. A
// second factor an admin requires is set up before this (the proxy holds
// the account to its own page until then, #449).
export default async function Welcome() {
  const { config, isAdmin, viewer } = await readPublicConfig();
  if (!viewer || viewer.token) redirect("/login?next=/welcome");
  const account = viewer.account;
  if (!account.welcome) redirect("/");
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-8">
      <WelcomeFlow
        name={account.name || account.id}
        choosePassword={account.mustChangePassword && !usesEnvPassword(account)}
        apps={config.apps.map((a) => ({ id: a.id, name: a.name, icon: a.icon }))}
        theme={{
          packs: resolveThemePacks(config.themes),
          policy: isAdmin ? "all" : config.settings.visitorTheming,
        }}
      />
    </main>
  );
}
