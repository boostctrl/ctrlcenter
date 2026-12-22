import type { Metadata } from "next";
import { readPublicConfig } from "@/lib/api-auth";
import { resolveThemePacks } from "@/lib/theme";
import { providerName } from "@/lib/oidc";
import { sessionNeedsTwoFactor, usesEnvPassword } from "@/lib/accounts";
import { listTokens } from "@/lib/api-tokens";
import AccountPage, { type AccountView } from "@/components/account/AccountPage";
import SiteBar from "@/components/site-bar/SiteBar";
import { openingSection } from "@/lib/account-page";
import { visibleBoards } from "@/lib/nav";
import { resolveLayout } from "@/lib/layout";
import { boardName, monitoredApps } from "@/lib/schema";
import { readMemberNotifications } from "@/lib/member-notifications";
import { chosenZone, emailOffered, emailView } from "@/lib/member-email";
import type { NotificationChoices } from "@/components/account/NotificationsSection";
import { WIDGET_LABELS } from "@/lib/layout";
import { myBoardChoices } from "@/lib/my-board";
import { instanceLabels } from "@/lib/widgets/labels";
import { integrationLabels } from "@/lib/services/ids";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { viewer } = await readPublicConfig(undefined, { held: true });
  return { title: viewer ? "My account" : "Settings" };
}

// My account (#638), at /account since #698: for a signed-in account its
// profile, look, preferences, dashboard, sign-in, sessions and tokens, kept
// with the account (#637); for a visitor, as Settings, the look,
// preferences and favorites this browser keeps. /you and /settings lead
// here. It is the one page an account held for two-factor setup may open
// (#449), and opens on Sign-in for it, as it does for a link about signing
// in that names no section.
export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [pub, query] = await Promise.all([readPublicConfig(undefined, { held: true }), searchParams]);
  const { config, isAdmin, viewer } = pub;
  const settings = config.settings;
  const one = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : undefined);

  let account: AccountView | null = null;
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
      tokens: (await listTokens(a.id)).length,
      envPassword: usesEnvPassword(a),
      mustChangePassword: one("change") === "1" || a.mustChangePassword,
      welcome: one("welcome") === "1",
      welcomePending: a.welcome,
      provider: label ? { label, connected: a.provider ? { name: a.provider.name, linkedAt: a.provider.linkedAt } : null } : null,
    };
  }

  // An account's boards, for its start board, the groups of apps on them,
  // to name what it hid, and the widgets My board may hold (#643): only
  // what it can open. A group the admin hid for everyone isn't one it can
  // show again, so it isn't named or counted (#660).
  const labels = instanceLabels(config.widgets);
  // My board's choices are only cards this account sees, so an integration's
  // tile there is named for its integration, as its tile is ("Plex", not
  // "Integration 2"; #1220). The cards it may hide keep the plain names: a
  // tile set for others is among them.
  const shownLabels = instanceLabels(config.widgets, integrationLabels(config.integrations));
  const boards = account ? visibleBoards(config.boards, viewer) : [];
  const groups = new Map<string, string>();
  for (const b of boards) {
    for (const w of resolveLayout(b.layout.sections, config.widgets)) {
      const i = config.widgets.find((x) => x.id === w.id);
      if (i?.type === "apps" && !w.hidden && !groups.has(i.id)) groups.set(i.id, i.title.trim() || "Applications");
    }
  }

  // What its bell tells it about (#635), while an admin has members'
  // notifications on: the apps it can see that have a status check.
  let notifications: NotificationChoices | null = null;
  if (account && settings.alerts.members.enabled) {
    const [n, own] = await Promise.all([readMemberNotifications(account.id), chosenZone(account.id)]);
    const apps = monitoredApps(config.apps).map((a) => ({ id: a.id, name: a.name }));
    const shown = new Set(apps.map((a) => a.id));
    notifications = {
      apps,
      following: n.apps.filter((a) => shown.has(a)),
      announcements: n.announcements,
      checks: settings.statusChecks,
      // Email, the second way (#635), while an admin offers it.
      emailOffered: await emailOffered(),
      email: emailView(n.email),
      quiet: n.quiet,
      // Quiet hours go by the zone they chose, else the site's.
      zone: own ?? (settings.timezone || "UTC"),
      ownZone: own !== undefined,
    };
  }

  return (
    <>
      <SiteBar site={pub} current="account" here="/account" />
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-24 sm:px-8 md:pt-7">
        <AccountPage
          account={account}
          section={openingSection(query)}
          apps={config.apps.map((a) => ({ id: a.id, name: a.name, subtitle: a.subtitle, icon: a.icon }))}
          boards={boards.map((b) => ({
            id: b.id,
            name: boardName(b),
            // What it may hide there when it's the board its / opens (#716).
            cards: resolveLayout(b.layout.sections, config.widgets)
              .filter((w) => w.type !== "apps" && !w.hidden)
              .map((w) => ({ id: w.id, name: labels[w.id] ?? WIDGET_LABELS[w.type] })),
          }))}
          groups={[...groups].map(([id, name]) => ({ id, name }))}
          notifications={notifications}
          widgets={
            account
              ? // Held for two-factor, the boards show them what they'd show a visitor.
                myBoardChoices(config, viewer, config.apps, isAdmin ? "admin" : viewer && !sessionNeedsTwoFactor(viewer.account, viewer.session) ? "member" : "visitor").map(
                  (w) => ({ id: w.id, name: shownLabels[w.id] ?? w.id })
                )
              : []
          }
          theme={{
            packs: resolveThemePacks(config.themes),
            // What this visitor may change (#335); an admin, everything.
            policy: isAdmin ? "all" : settings.visitorTheming,
            promote: isAdmin ? { siteMode: settings.theme.mode } : undefined,
          }}
        />
      </main>
    </>
  );
}
