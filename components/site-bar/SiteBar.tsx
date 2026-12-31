import type { readPublicConfig } from "@/lib/api-auth";
import { navPages } from "@/lib/nav";
import { dashboardOf } from "@/lib/account-prefs";
import { groupName } from "@/lib/groups";
import { boardApps, boardName, type StatusAnnouncement } from "@/lib/schema";
import { readMemberNotifications, unreadCount } from "@/lib/member-notifications";
import { readConfigInternal } from "@/lib/config";
import { ownTargets } from "@/lib/admin-search";
import { accountGroups } from "@/lib/account-groups";
import { boardNote } from "@/lib/board-notes";
import { paletteTheme } from "@/lib/site-theme";
import { resolveThemeGallery } from "@/lib/theme";
import { inlineText } from "@/lib/markdown";
import { visibleAnnouncements } from "@/lib/status-announcements";
import { DASHBOARD_PLACE, PREFERENCES_PLACE, SESSIONS_PLACE, SIGN_IN_PLACE, STATUS_PLACE, lookPlace } from "@/lib/site-search";
import { PAGE_COLUMN } from "../kit/SitePage";
import WallScreen from "../WallScreen";
import { visibleBoards } from "@/lib/nav";
import SiteBarClient, { type MenuPlace } from "./SiteBarClient";

// The admin's integrations and alert channels, by id, type and name only,
// and the groups' names.
async function ownOf() {
  const config = await readConfigInternal();
  const { integrations, settings, themes, groups, apps, bookmarks } = config;
  return ownTargets({
    integrations: integrations.map(({ id, type, name }) => ({ id, type, name })),
    channels: settings.alerts.channels.map(({ id, type, name }) => ({ id, type, name })),
    groups,
    apps,
    bookmarks,
    accountGroups: accountGroups(config),
    theme: paletteTheme(settings.theme, resolveThemeGallery(themes).map((r) => r.pack)),
  });
}

// Status's announcements for the search: on now or to come, with a title to
// be listed by. A long one by how it starts, as every page carries them.
async function noticesOf(all: StatusAnnouncement[]) {
  return visibleAnnouncements(all, Date.now())
    .filter(({ announcement: a }) => a.title.trim() !== "")
    .map(({ announcement: a }) => ({ id: a.id, title: a.title, body: inlineText(a.body.trim()).slice(0, 300) }));
}

type Public = Awaited<ReturnType<typeof readPublicConfig>>;

// Where the page is: a board by its id, or one of the pages.
export type SiteBarCurrent = `board:${string}` | "status" | "weather" | "calendar" | "media" | "reading" | "help" | "account" | "notifications" | "admin" | null;

const initials = (name: string) => {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : (words[0]?.[1] ?? ""))).toUpperCase();
};

// The site bar (#640), from what the page already read: the apps,
// bookmarks, boards and pages this viewer can open (readPublicConfig has
// left out anything they can't), the search settings, and who they are.
// A member's start board (#643) is their Home, at `/`, and My board is
// listed after the site's, marked as theirs alone.
export default async function SiteBar({
  site,
  current,
  here,
  onBoard = false,
}: {
  site: Public;
  current: SiteBarCurrent;
  // This page's address, for Sign in to come back to.
  here: string;
  onBoard?: boolean;
}) {
  const { config, viewer, access, isAdmin } = site;
  const dashboard = await dashboardOf(viewer);
  const nav = navPages(config, viewer, access, dashboard?.start ?? null, Boolean(dashboard?.mine));
  const settings = config.settings;
  // An admin's menu says which boards are empty, and which only admins see (#1343).
  const others = [site.signedInAccess, site.visitorAccess];
  const noteOf = new Map(isAdmin ? config.boards.map((b) => [b.id, boardNote(b, { ...config, others })] as const) : []);
  const boards: MenuPlace[] = nav.boards.map((b) => ({
    id: b.id,
    name: b.name,
    href: b.href,
    icon: b.icon || undefined,
    glyph: "board",
    current: current === `board:${b.id}`,
    ...(b.only ? { note: "Only you" } : isAdmin ? noteOf.get(b.id) : undefined),
  }));
  const pages: MenuPlace[] = [
    nav.status && { id: "status", name: "Status", href: "/status", glyph: "status" as const },
    nav.weather && { id: "weather", name: "Weather", href: "/weather", glyph: "weather" as const },
    nav.calendar && { id: "calendar", name: "Calendar", href: "/calendar", glyph: "calendar" as const },
    nav.media && { id: "media", name: "Media", href: "/media", glyph: "media" as const },
    nav.reading && { id: "reading", name: "Reading", href: "/reading", glyph: "reading" as const },
    { id: "help", name: "Help", href: "/help", glyph: "help" as const },
  ]
    .filter((p): p is Exclude<typeof p, false> => Boolean(p))
    .map((p) => ({ ...p, current: current === p.id }));
  const account = viewer && !viewer.token ? viewer.account : null;
  const name = account ? account.name || account.id : "";
  // What this person may change of the look (#335); an admin, everything.
  const theming = isAdmin ? "all" : settings.visitorTheming;
  // The bell (#635): only while an admin has members' notifications on.
  const unread = account && settings.alerts.members.enabled ? unreadCount(await readMemberNotifications(account.id)) : null;
  // The way back to a wall screen (#819), on the pages its board links to as
  // well (#1199), above their heading, and on those they lead to: Help, the
  // settings, a page that's gone (#1256), where a tablet stayed for good. A
  // board has its own.
  const wallBoards = !onBoard && !viewer ? visibleBoards(config.boards, null).map((b) => ({ id: b.id, name: boardName(b), offered: [] })) : null;
  return (
    <>
    <SiteBarClient
      index={{
        // A check alone (#662) isn't an app to open.
        apps: boardApps(config.apps).map((a) => ({ id: a.id, name: a.name, subtitle: a.subtitle, url: a.url, icon: a.icon, tags: a.tags })),
        bookmarks: config.bookmarks.map((b) => ({ id: b.id, name: b.name, url: b.url, icon: b.icon, group: groupName(config.groups, b.group) })),
        boards: boards.map(({ id, name, href, icon }) => ({ id, name, href, icon })),
        pages: [...pages.map(({ id, name, href }) => (id === STATUS_PLACE.id ? STATUS_PLACE : { id, name, href })), { id: "account", name: account ? "My account" : "Settings", href: "/account" }, ...(account ? [DASHBOARD_PLACE] : []), ...(account && !isAdmin ? [SIGN_IN_PLACE, SESSIONS_PLACE] : []), PREFERENCES_PLACE, ...(theming === "none" ? [] : [lookPlace(theming === "all")])],
        // For whoever can open Status, where they are.
        notices: nav.status && current !== null ? await noticesOf(settings.statusAnnouncements) : [],
        search: { engine: settings.search.engine, customUrl: settings.search.customUrl, bangs: settings.search.bangs },
        // An admin's search runs the integrations' actions (#546). Which
        // have them on, the page can't see (the integrations are the
        // admin's alone): the palette's route answers none at once.
        actions: isAdmin,
        // And finds the admin's pages and settings (#669), first in the
        // admin itself.
        // Its own integrations and channels among them (#784), by name.
        // Not on a page that is no page (`current` null): the root
        // not-found's bar travels in every page's payload, a kiosk's too,
        // which is a visitor's view whoever is signed in.
        ...(isAdmin ? { admin: { first: current === "admin", ...(current === null ? {} : { own: await ownOf() }) } } : {}),
      }}
      searchField={settings.search.field}
      backdrop={settings.siteBar.backdrop}
      searchAlign={settings.siteBar.searchAlign}
      boards={boards}
      pages={pages}
      you={account ? { name, initials: initials(name) } : null}
      admin={isAdmin}
      onBoard={onBoard}
      here={here}
      current={current}
      unread={unread}
    />
    {wallBoards && (
      <div className={`${PAGE_COLUMN} pt-6 empty:hidden`}>
        <WallScreen boards={wallBoards} signedOut />
      </div>
    )}
    </>
  );
}
