// The help center's topics: what each is called, what it covers in a line,
// and who it is for. One list, read by the help landing page (its tiles and
// its search), each topic's page (its neighbours and the list beside it),
// and the admin portal, whose pages link to the topic about them. The words
// themselves live beside the pages, in app/help/topics/.
//
// "Using CtrlCenter" is for everyone who opens the dashboard; the admin
// guide ("Running CtrlCenter") is shown to admins alone, grouped as the
// admin sidebar is (lib/admin-nav.ts), so the guide and the portal read in
// the same order.
import type { AdminPageId } from "./admin-nav";

export type HelpGroupId = "using" | "portal" | "content" | "monitoring" | "appearance" | "people" | "system";

export type HelpGroup = {
  id: HelpGroupId;
  title: string;
  // Who sees its topics: everyone, or admins alone.
  forAdmins: boolean;
};

export const HELP_GROUPS: HelpGroup[] = [
  { id: "using", title: "Using CtrlCenter", forAdmins: false },
  { id: "portal", title: "The portal", forAdmins: true },
  { id: "content", title: "Content", forAdmins: true },
  { id: "monitoring", title: "Monitoring", forAdmins: true },
  { id: "appearance", title: "Appearance", forAdmins: true },
  { id: "people", title: "People", forAdmins: true },
  { id: "system", title: "System", forAdmins: true },
];

export type HelpTopic = {
  // Its address: /help/<id>.
  id: string;
  title: string;
  // What it covers, in a line, for its tile and under its heading.
  line: string;
  group: HelpGroupId;
  // Where in the admin portal it is done, for the topic's "Open … in the
  // admin" button.
  admin?: { label: string; href: string };
};

export const HELP_TOPICS: HelpTopic[] = [
  // Using CtrlCenter.
  { id: "getting-around", title: "Getting around", line: "The pages, the menu, boards, and the status glance in the header.", group: "using" },
  { id: "search", title: "Search and bang shortcuts", line: "Find an app or a bookmark as you type, or jump out with !gh, !yt and your own.", group: "using" },
  { id: "favorites", title: "Favorites", line: "Pin the apps you open most to a row at the top, in this browser or with your account.", group: "using" },
  { id: "settings", title: "Your settings and themes", line: "Light or dark, your name, time zone, weather place, and a whole theme of your own.", group: "using" },
  { id: "pages", title: "Weather, status, calendar and more", line: "What the weather, status, calendar, Media and Reading pages show, and how to read an outage on the status page.", group: "using" },
  { id: "your-account", title: "Your account", line: "Your password, two-factor, passkeys and sessions, once you can sign in.", group: "using" },
  { id: "privacy", title: "Privacy and installing", line: "What stays in your browser, and adding CtrlCenter to your home screen.", group: "using" },

  // Running CtrlCenter.
  { id: "admin-portal", title: "The admin portal", line: "The guided setup, the Overview, the sidebar, saving, finding a setting by name, and the General page.", group: "portal", admin: { label: "Overview", href: "/admin" } },
  { id: "apps", title: "Apps, bookmarks and icons", line: "Adding and editing apps and bookmarks, groups, tags, who sees what, and icons.", group: "content", admin: { label: "Apps", href: "/admin/apps" } },
  { id: "boards", title: "Boards and widgets", line: "Boards, the layout editor, and every card a board can hold.", group: "content", admin: { label: "Boards & widgets", href: "/admin/boards" } },
  { id: "search-engine", title: "Search engine and custom bangs", line: "Where a search goes, and shortcuts of your own.", group: "content", admin: { label: "General", href: "/admin/general" } },
  { id: "calendar-feeds", title: "Calendar feeds", line: "An iCal or CalDAV feed for the Upcoming card, and what the calendar page shows: holidays, the sun and moon, upcoming episodes.", group: "content", admin: { label: "Boards & widgets", href: "/admin/boards" } },
  { id: "checks", title: "Status checks", line: "How each app is checked, what counts as up, and the status page's history.", group: "monitoring", admin: { label: "Monitors", href: "/admin/checks" } },
  { id: "integrations", title: "Integrations", line: "Connecting TrueNAS, Plex, UniFi and the rest, and what each page shows.", group: "monitoring", admin: { label: "Integrations", href: "/admin/integrations" } },
  { id: "alerts", title: "Alerts", line: "Channels, what each one hears, and quiet hours.", group: "monitoring", admin: { label: "Alerts", href: "/admin/alerts" } },
  { id: "inbound-webhooks", title: "Inbound webhooks", line: "Sonarr, Radarr and Seerr events, sent on through your channels.", group: "monitoring", admin: { label: "Inbound webhooks", href: "/admin/webhooks" } },
  { id: "announcements", title: "Announcements and incidents", line: "The banner, maintenance windows, and notes on an outage.", group: "monitoring", admin: { label: "Announcements", href: "/admin/announcements" } },
  { id: "badges", title: "Badges and the status feed", line: "Status badges for a README, and an Atom feed of outages.", group: "monitoring" },
  { id: "themes", title: "Themes and the site's look", line: "The gallery visitors pick from, the default look, and day and night themes.", group: "appearance", admin: { label: "Themes", href: "/admin/themes" } },
  { id: "accounts", title: "Accounts and sign-in", line: "Admins and members, invite links, groups, and signing in with a provider or a proxy.", group: "people", admin: { label: "Accounts & groups", href: "/admin/people" } },
  { id: "security", title: "Security and deployment", line: "The checklist, recent activity, stored credentials, and running behind a proxy.", group: "system", admin: { label: "Security", href: "/admin/security" } },
  { id: "backup", title: "Backup and import", line: "Exporting the whole configuration, and bringing it back.", group: "system", admin: { label: "Backup", href: "/admin/backup" } },
  { id: "upgrading", title: "Upgrading from 2.x", line: "What 3.0 changed in config.yaml, and the backup it keeps.", group: "system" },
];

export function helpTopic(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find((t) => t.id === id);
}

export const helpHref = (id: string, section?: string) => `/help/${id}${section ? `#${section}` : ""}`;

export function helpGroup(id: HelpGroupId): HelpGroup {
  return HELP_GROUPS.find((g) => g.id === id)!;
}

// Whether a viewer sees a topic: the admin guide is an admin's alone.
export const topicVisible = (t: HelpTopic, isAdmin: boolean) => isAdmin || !helpGroup(t.group).forAdmins;

// The topics a viewer sees, in order.
export const visibleTopics = (isAdmin: boolean) => HELP_TOPICS.filter((t) => topicVisible(t, isAdmin));

// The topic about each admin page, for the page's Help link.
export const ADMIN_PAGE_HELP: Record<AdminPageId, { topic: string; section?: string }> = {
  overview: { topic: "admin-portal" },
  apps: { topic: "apps" },
  bookmarks: { topic: "apps" },
  boards: { topic: "boards" },
  checks: { topic: "checks" },
  integrations: { topic: "integrations" },
  alerts: { topic: "alerts" },
  announcements: { topic: "announcements" },
  webhooks: { topic: "inbound-webhooks" },
  themes: { topic: "themes" },
  look: { topic: "themes" },
  people: { topic: "accounts" },
  "sign-in": { topic: "accounts", section: "signing-in-with-a-provider" },
  tokens: { topic: "your-account", section: "api-tokens" },
  general: { topic: "admin-portal", section: "the-general-page" },
  security: { topic: "security" },
  backup: { topic: "backup" },
};

// Where a link to the old one-page help lands (#277 named each card's
// section by its title): /help#alerts opens the Alerts topic, at the part
// the card became. A section heading of the old page (#for-everyone) has no
// topic, and stays on the landing page.
export const OLD_HELP_ANCHORS: Record<string, { topic: string; section: string }> = {
  "getting-around": { topic: "getting-around", section: "the-pages-and-the-menu" },
  search: { topic: "search", section: "searching" },
  "bang-shortcuts": { topic: "search", section: "bang-shortcuts" },
  favorites: { topic: "favorites", section: "pinning-an-app" },
  "your-preferences": { topic: "settings", section: "your-preferences" },
  "themes-and-looks": { topic: "settings", section: "themes-and-looks" },
  "the-extra-pages": { topic: "pages", section: "the-pages" },
  "password-and-sessions": { topic: "your-account", section: "passkeys" },
  "privacy-and-your-data": { topic: "privacy", section: "your-data" },
  "install-it-as-an-app": { topic: "privacy", section: "installing-it-as-an-app" },
  "the-admin-portal": { topic: "admin-portal", section: "the-overview-and-the-sidebar" },
  "apps-bookmarks-and-icons": { topic: "apps", section: "apps-bookmarks-and-icons" },
  boards: { topic: "boards", section: "boards" },
  "home-page-components": { topic: "boards", section: "home-page-components" },
  "search-engine-and-custom-bangs": { topic: "search-engine", section: "search-engine-and-custom-bangs" },
  "calendar-feed": { topic: "calendar-feeds", section: "a-calendar-feed" },
  "uptime-monitoring": { topic: "checks", section: "uptime-monitoring" },
  "the-integrations-page": { topic: "integrations", section: "connecting-a-service" },
  alerts: { topic: "alerts", section: "channels" },
  "inbound-webhooks": { topic: "inbound-webhooks", section: "what-they-relay" },
  "announcement-banner": { topic: "announcements", section: "the-announcement-banner" },
  "status-announcements": { topic: "announcements", section: "status-announcements" },
  "incident-notes": { topic: "announcements", section: "incident-notes" },
  "badges-and-the-status-feed": { topic: "badges", section: "badges-and-the-status-feed" },
  themes: { topic: "themes", section: "the-site-s-themes" },
  "deployment-and-security": { topic: "security", section: "deployment" },
  "backup-export-and-import": { topic: "backup", section: "export-and-import" },
  "upgrading-from-2-x": { topic: "upgrading", section: "from-2-x-to-3-0" },
};
