import type { Metadata } from "next";
import { cookies } from "next/headers";
import { readPublicConfig } from "@/lib/api-auth";
import { resolveThemeGallery, resolveThemePacks } from "@/lib/theme";
import { siteOwnType } from "@/lib/theme-schedule";
import { OWN_PREFS_COOKIE, readOwnPrefsCookie } from "@/lib/own-prefs-cookie";
import { ownPrefsMark } from "@/lib/own-prefs-mark";
import { siteThemeTile } from "@/lib/site-theme";
import { providerName } from "@/lib/oidc";
import { usesEnvPassword } from "@/lib/accounts";
import { listTokens } from "@/lib/api-tokens";
import AccountPage, { type AccountView } from "@/components/account/AccountPage";
import SiteBar from "@/components/site-bar/SiteBar";
import { openingSection } from "@/lib/account-page";
import { nothingFor, visibleBoards } from "@/lib/nav";
import { boardApps, boardName, monitoredApps } from "@/lib/schema";
import { readMemberNotifications } from "@/lib/member-notifications";
import { chosenZone, emailOffered, emailView } from "@/lib/member-email";
import type { NotificationChoices } from "@/components/account/NotificationsSection";
import { WIDGET_LABELS } from "@/lib/layout";
import { hasSomeOf } from "@/lib/board-rows";
import { myBoardChoices, shownOn } from "@/lib/my-board";
import { namesOfShown } from "@/lib/widgets/names";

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
  // Held for two-factor, the boards show it what they'd show a visitor.
  // Nor is one with nothing on it for this account, which its menu leaves
  // out (#1403); the first is where / goes without a choice.
  const boards = account ? visibleBoards(config.boards, viewer).filter((b, i) => i === 0 || !nothingFor(b, config, pub.access)) : [];
  // Only what the boards show it is named here (#1202: a card set for others
  // was too), so each goes by what its card is headed: an integration's by
  // its integration ("Plex", not "Integration 2"), a calendar's "Upcoming"
  // (#1220).
  // One with nothing on it for them isn't named either: its title can be that
  // of a group they see nothing of.
  const forThem = (w: { id: string }) => hasSomeOf(config.widgets.find((x) => x.id === w.id)!, config.apps, config.bookmarks);
  const onShow = new Set(boards.flatMap((b) => shownOn(b, config, config.apps, pub.access).filter(forThem)).map((w) => w.id));
  const names = await namesOfShown(config.widgets.filter((w) => onShow.has(w.id)));
  const groups = new Map<string, string>();
  for (const b of boards) {
    for (const w of shownOn(b, config, config.apps, pub.access).filter(forThem)) {
      const i = config.widgets.find((x) => x.id === w.id);
      if (i?.type === "apps" && !groups.has(i.id)) groups.set(i.id, i.title.trim() || "Applications");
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

  // What this browser's own settings are kept under for it (#1394).
  const ownMark = account ? await ownPrefsMark(account.id) : "";

  return (
    <>
      <SiteBar site={pub} current="account" here="/account" column="max-w-6xl px-4 sm:px-8" />
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-24 sm:px-8 md:pt-7">
        <AccountPage
          account={account}
          ownHere={account !== null && readOwnPrefsCookie((await cookies()).get(OWN_PREFS_COOKIE)?.value, ownMark) !== null}
          ownMark={ownMark}
          section={openingSection(query)}
          // Not a check alone, which no board shows (#662, #775).
          apps={boardApps(config.apps).map((a) => ({ id: a.id, name: a.name, subtitle: a.subtitle, icon: a.icon }))}
          boards={boards.map((b) => ({
            id: b.id,
            name: boardName(b),
            // What it may hide there when it's the board its / opens (#716).
            cards: shownOn(b, config, config.apps, pub.access).filter(forThem)
              .filter((w) => w.type !== "apps")
              .map((w) => ({ id: w.id, name: names[w.id] ?? WIDGET_LABELS[w.type] })),
          }))}
          groups={[...groups].map(([id, name]) => ({ id, name }))}
          notifications={notifications}
          widgets={
            account
              ? myBoardChoices(config, viewer, config.apps, pub.access).filter(forThem).map((w) => ({ id: w.id, name: names[w.id] ?? w.id }))
              : []
          }
          theme={{
            packs: resolveThemePacks(config.themes),
            siteTheme: siteThemeTile(settings.theme, resolveThemePacks(config.themes)),
            // What this visitor may change (#335); an admin, everything.
            policy: isAdmin ? "all" : settings.visitorTheming,
            // The site's own fonts and type settings go with it (#1289): a
            // look set as the site theme stands in for them, and they're
            // kept beside it. Against the whole gallery, since the default
            // theme may be one hidden from visitors.
            promote: isAdmin
              ? { siteMode: settings.theme.mode, own: siteOwnType(settings.theme, resolveThemeGallery(config.themes).map((r) => r.pack)) }
              : undefined,
          }}
        />
      </main>
    </>
  );
}
