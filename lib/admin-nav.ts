// The admin's pages (#584): one sidebar, a page per subject. Before, the
// same ground was four layers deep on one page (the site strip, the header
// buttons, the tabs, the Settings rail), addressed by ?tab= and ?section=.
// This is the one list the sidebar, the page headings and the redirects from
// those old addresses are built from, so they can't drift apart.
//
// Plain module (no "use client"): the server pages read it for their titles.

export type AdminPageId =
  | "overview"
  | "apps"
  | "bookmarks"
  | "boards"
  | "checks"
  | "integrations"
  | "alerts"
  | "announcements"
  | "webhooks"
  | "themes"
  | "look"
  | "people"
  | "sign-in"
  | "tokens"
  | "general"
  | "security"
  | "backup";

export type AdminPage = {
  id: AdminPageId;
  label: string;
  href: string;
  // One line under the page's heading: what the page is for.
  blurb: string;
  // An SVG path (24×24, stroked) for the sidebar.
  icon: string;
};

export type AdminNavGroup = { title: string; pages: AdminPage[] };

// Where the admin opens (#591): what needs attention across the site. It
// stands above the groups in the sidebar, at /admin itself.
export const ADMIN_OVERVIEW: AdminPage = {
  id: "overview",
  label: "Overview",
  href: "/admin",
  blurb: "What needs you across the site, worst first.",
  icon: "M3 3h8v10H3z M13 3h8v6h-8z M13 11h8v10h-8z M3 15h8v6H3z",
};

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    title: "Content",
    pages: [
      {
        id: "apps",
        label: "Apps",
        href: "/admin/apps",
        blurb: "The services on your boards.",
        icon: "M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",
      },
      {
        id: "bookmarks",
        label: "Bookmarks",
        href: "/admin/bookmarks",
        blurb: "Links, sorted into groups.",
        icon: "M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
      },
      {
        id: "boards",
        label: "Boards & widgets",
        href: "/admin/boards",
        blurb: "Your boards, the widgets on them, and what each widget shows.",
        icon: "M3 4h18v6H3z M3 14h8v6H3z M15 14h6v6h-6z",
      },
    ],
  },
  {
    title: "Monitoring",
    pages: [
      {
        id: "checks",
        label: "Monitors",
        href: "/admin/checks",
        blurb: "Uptime checks on your apps.",
        icon: "M22 12h-4l-3 9L9 3l-3 9H2",
      },
      {
        id: "integrations",
        label: "Integrations",
        href: "/admin/integrations",
        blurb: "Your self-hosted services, live. Open one for its own page (a lighter one opens the service), or Configure it right here. Only admins see this page.",
        icon: "M12 22v-5 M9 8V2 M15 8V2 M18 8v5a6 6 0 0 1-12 0V8z",
      },
      {
        id: "alerts",
        label: "Alerts",
        href: "/admin/alerts",
        blurb: "Where alerts go when something goes down, recovers or crosses a threshold.",
        icon: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0",
      },
      {
        id: "announcements",
        label: "Announcements",
        href: "/admin/announcements",
        blurb: "Notices to visitors: a site-wide banner, or updates on the status page.",
        icon: "M3 11l18-5v12L3 14v-3z M11.6 16.8a3 3 0 1 1-5.8-1.6",
      },
      {
        id: "webhooks",
        label: "Inbound webhooks",
        href: "/admin/webhooks",
        blurb: "Events pushed in by Sonarr, Radarr and Seerr, sent on through your alert channels.",
        icon: "M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
      },
    ],
  },
  {
    title: "Appearance",
    pages: [
      {
        id: "themes",
        label: "Themes",
        href: "/admin/themes",
        blurb: "The themes visitors can pick, in this order.",
        icon: "M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-1.5a2 2 0 0 0-1.5 3.3A1.8 1.8 0 0 1 12 22z M7.5 10.5h.01 M12 7.5h.01 M16.5 10.5h.01",
      },
      {
        id: "look",
        label: "Site look",
        href: "/admin/look",
        blurb: "The default look visitors see before they choose their own.",
        icon: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z",
      },
    ],
  },
  {
    title: "People",
    pages: [
      {
        id: "people",
        label: "Accounts & groups",
        href: "/admin/people",
        blurb: "Who can sign in: admins who run this site, and members who see what is shared with them.",
        icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
      },
      {
        id: "sign-in",
        label: "Sign-in methods",
        href: "/admin/sign-in",
        blurb: "Other ways in beside a password: a sign-in provider, or your reverse proxy.",
        icon: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4 M10 17l5-5-5-5 M15 12H3",
      },
      {
        id: "tokens",
        label: "API tokens",
        href: "/admin/tokens",
        blurb: "Personal API tokens, which let a script or another tool act as an account.",
        icon: "M2.6 18.4A2 2 0 0 0 2 19.8V22h3v-2h2v-2h2l1.4-1.4a6.5 6.5 0 1 0-4-4z M16.5 7.5h.01",
      },
    ],
  },
  {
    title: "System",
    pages: [
      {
        id: "general",
        label: "General",
        href: "/admin/general",
        blurb: "The site's name, icon, address, time zone, clock and weeks, where apps open, and its calendar and Media pages.",
        icon: "M21 4h-7 M10 4H3 M21 12h-9 M8 12H3 M21 20h-5 M12 20H3 M14 2v4 M8 10v4 M16 18v4",
      },
      {
        id: "security",
        label: "Security",
        href: "/admin/security",
        blurb: "How this deployment holds up: the checklist, everyone's sessions, stored credentials and recent activity.",
        icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
      },
      {
        id: "backup",
        label: "Backup",
        href: "/admin/backup",
        blurb: "Export the whole configuration, or restore one.",
        icon: "M3 3h18v5H3z M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8 M10 12h4",
      },
    ],
  },
];

// Every page, in the sidebar's order.
export const ADMIN_PAGES: AdminPage[] = [ADMIN_OVERVIEW, ...ADMIN_NAV.flatMap((g) => g.pages)];
const PAGES = ADMIN_PAGES;

export function adminPage(id: AdminPageId): AdminPage {
  // Every id is in the list above; the type says so.
  return PAGES.find((p) => p.id === id) as AdminPage;
}

// A page's browser-tab title.
export const adminTitle = (id: AdminPageId) => `${adminPage(id).label} — Admin`;

// The page a path belongs to, for the sidebar's current item: its own
// address, or one beneath it (an integration's own page is Integrations).
// Every page is beneath the Overview's address, so that one matches exactly.
export function adminPageAt(pathname: string): AdminPage | null {
  return PAGES.find((p) => pathname === p.href || (p !== ADMIN_OVERVIEW && pathname.startsWith(`${p.href}/`))) ?? null;
}

// Where the admin opens: signing in, finishing the setup and an address it
// doesn't know all land on the Overview (#591).
export const ADMIN_HOME = ADMIN_OVERVIEW.href;

// An integration's own page, and the list. Alerts already sent carry the old
// /admin/monitor/<id> address, which redirects here.
export const INTEGRATIONS_PATH = "/admin/integrations";
export const integrationPath = (id: string) => `${INTEGRATIONS_PATH}/${encodeURIComponent(id)}`;
// One's settings open on the list: where it's put right when it can't be read.
export const integrationSettings = (id: string) => `${INTEGRATIONS_PATH}?edit=${encodeURIComponent(id)}`;
// The list with its Problems filter on (#936): an integration that answers
// with a problem is fixed in the service, and the deck opened with everything
// shown.
export const PROBLEMS_HREF = `${INTEGRATIONS_PATH}?show=problems`;
// The same, at one of them: where a lighter one's trouble is said, which has
// no page of its own. The list can be several screens long (#1230's try-out).
export const problemAt = (id: string) => `${PROBLEMS_HREF}&at=${encodeURIComponent(id)}`;
// Every stream across Plex, Tautulli and Jellyfin (#721). An integration
// can't be given this id from the admin (theirs are a type's name, with a
// suffix past the first), and this page comes first for one hand-written so.
export const STREAMS_PATH = `${INTEGRATIONS_PATH}/streams`;

// The old Settings sections, and where each went. Home layout and Widgets
// are one page now; Monitoring's three cards are three pages, and the
// section's address lands on the first.
const LEGACY_SECTIONS: Record<string, string> = {
  general: "/admin/general",
  layout: "/admin/boards",
  widgets: "/admin/boards",
  monitoring: "/admin/checks",
  integrations: INTEGRATIONS_PATH,
  announcements: "/admin/announcements",
  security: "/admin/security",
  users: "/admin/people",
};

// Where an old `/admin?tab=…&section=…` address goes. A bookmark, a link in
// an alert or a help page from before the rework still lands on the right
// page; anything unrecognised stays where /admin is, on the Overview. A
// `#settings-card-…` hash rides along with the redirect, since the browser
// keeps it.
export function legacyAdminPath(tab?: string, section?: string): string {
  if (tab === "apps") return "/admin/apps";
  if (tab === "bookmarks") return "/admin/bookmarks";
  if (tab === "themes") return "/admin/themes";
  if (tab === "settings") return LEGACY_SECTIONS[section ?? ""] ?? "/admin/general";
  return ADMIN_HOME;
}
