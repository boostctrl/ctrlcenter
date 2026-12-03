import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { navPages } from "@/lib/nav";
import { resolveThemePacks } from "@/lib/theme";
import { providerName } from "@/lib/oidc";
import { usesEnvPassword } from "@/lib/accounts";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import YouPage, { type YouAccount } from "@/components/you/YouPage";
import SiteBar from "@/components/site-bar/SiteBar";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { viewer } = await readPublicConfig(undefined, { held: true });
  return { title: viewer ? "You" : "Settings" };
}

// Your own settings, in one place (#638): for a signed-in account its
// profile, look, preferences, dashboard, sign-in, sessions and tokens, kept
// with the account (#637); for a visitor, as Settings, the look,
// preferences and favorites this browser keeps. /settings and /account lead
// here. It is the one page an account held for two-factor setup may open
// (#449), and opens on Sign-in for it.
export default async function You({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [pub, query] = await Promise.all([readPublicConfig(undefined, { held: true }), searchParams]);
  const { config, isAdmin, viewer } = pub;
  const nav = navPages(config, viewer);
  const settings = config.settings;
  const one = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : undefined);

  let account: YouAccount | null = null;
  if (viewer && !viewer.token) {
    const a = viewer.account;
    // The sign-in provider, when it's on, and this account's connection (#555).
    const label = await providerName();
    account = {
      id: a.id,
      name: a.name,
      role: a.role,
      groups: a.groups,
      isAdmin: viewer.isAdmin,
      twoFactorEnabled: a.totp.enabled,
      twoFactorRequired: a.requireTwoFactor,
      passkeyCount: a.passkeys.length,
      envPassword: usesEnvPassword(a),
      mustChangePassword: one("change") === "1" || a.mustChangePassword,
      welcome: one("welcome") === "1",
      provider: label ? { label, connected: a.provider ? { name: a.provider.name, linkedAt: a.provider.linkedAt } : null } : null,
    };
  }

  return (
    <>
      <SiteBar site={pub} current="you" here="/you" />
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-24 sm:px-8 md:pt-7">
        <PageNav current="you" {...nav} />
        <YouPage
          account={account}
          section={one("section")}
          apps={config.apps.map((a) => ({ id: a.id, name: a.name, subtitle: a.subtitle, icon: a.icon }))}
          theme={{
            packs: resolveThemePacks(config.themes),
            // What this visitor may change (#335); an admin, everything.
            policy: isAdmin ? "all" : settings.visitorTheming,
            promote: isAdmin ? { siteMode: settings.theme.mode } : undefined,
          }}
        />
      </main>
      {settings.settingsButton && <FloatingNav {...nav} />}
    </>
  );
}
