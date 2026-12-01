import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { navPages } from "@/lib/nav";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import AccountPanels from "@/components/account/AccountPanels";
import { providerName } from "@/lib/oidc";
import { usesEnvPassword } from "@/lib/accounts";

export const metadata: Metadata = { title: "Your account" };
export const dynamic = "force-dynamic";

// Every signed-in account's own page (#423): the name, the password, the
// second factor, the passkeys, the sessions and the tokens of the account
// that is signed in. It is the only home for anyone's own sign-in, admins
// included (#578). A visitor is sent to sign in and comes back here.
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // The one page an account held for two-factor setup may open (#449, #618).
  const [{ config, viewer }, query] = await Promise.all([readPublicConfig(undefined, { held: true }), searchParams]);
  if (!viewer) redirect("/login?next=/account");
  const { account } = viewer;
  const nav = navPages(config, viewer);
  // The sign-in provider, when it's on, and this account's connection (#555).
  const label = await providerName();
  const provider = label
    ? { label, connected: account.provider ? { name: account.provider.name, linkedAt: account.provider.linkedAt } : null }
    : null;
  return (
    <>
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 pt-12 pb-24 sm:px-10 lg:pt-16">
        <div>
          <PageNav current={null} {...nav} />
          <h1 className="mt-3 text-3xl font-bold">Your account</h1>
          <p className="mt-1 text-sm text-ink-60">
            Signed in as <strong className="text-ink-90">{account.name || account.id}</strong>
            {account.name ? (
              <>
                {" "}
                <span className="font-mono text-ink-45">({account.id})</span>
              </>
            ) : null}
            , {account.role === "admin" ? "an admin" : "a member"}.
            Everything here is yours alone
            {viewer.isAdmin ? (
              <>
                ; the{" "}
                <a href="/admin/people" className="underline underline-offset-2 hover:text-ink-90">
                  admin
                </a>{" "}
                manages everyone else.
              </>
            ) : (
              "."
            )}
          </p>
        </div>
        <AccountPanels
          id={account.id}
          name={account.name}
          passkeyCount={account.passkeys.length}
          envPassword={usesEnvPassword(account)}
          welcome={query.welcome === "1"}
          twoFactorEnabled={account.totp.enabled}
          twoFactorRequired={account.requireTwoFactor}
          mustChangePassword={query.change === "1" || account.mustChangePassword}
          isAdmin={viewer.isAdmin}
          provider={provider}
        />
      </main>
      {config.settings.settingsButton && <FloatingNav {...nav} />}
    </>
  );
}
