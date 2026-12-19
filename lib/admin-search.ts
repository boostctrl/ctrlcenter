// "Jump to a setting" (#591): what the field at the top of the admin's
// sidebar finds. Every page, and the settings on them by the names they go
// by on the page, each with the page it is on and, for a setting in one card
// of a longer page, that card (the page scrolls to it).
//
// Plain data and a plain match, so both are tested without a browser. A
// setting added to a page is added here, by its label.
import { ADMIN_PAGES, adminPage, type AdminPageId } from "./admin-nav";
import { settingsCardId } from "./nav";
import { integrationLabels, SERVICE_META, type ServiceId } from "./services/ids";
import { CHANNEL_LABELS } from "./alert-channels";
import type { ChannelType } from "./schema/alerts";

export type JumpTarget = {
  id: string;
  label: string;
  // The page it is on, by name: shown beside it.
  where: string;
  href: string;
  // The card to scroll to, by its element id.
  card?: string;
  // Other words people look for it by.
  words: string;
  // What a page is for, in a sentence: said under its name when that's what
  // it was found by (#875), so "sonarr" finding Inbound webhooks says why.
  about?: string;
  kind: "page" | "setting";
  // An integration's service, by its logo (#875); an alert channel, a bell.
  icon?: string;
  channel?: true;
};

const ACCOUNT = "My account";
const STATUS = "Status page";

// [label, page, card title, other words, address]. The other words include
// the everyday ones an admin looked for and found nothing by (#734). The
// address, for something to add, opens its form rather than the list (#735).
type Row = [label: string, page: AdminPageId | "account" | "status", card?: string | null, words?: string, query?: string];
const ADD = "add=1";
const SETTINGS: Row[] = [
  ["Add an app", "apps", null, "new service tile", ADD],
  ["Who sees an app", "apps", null, "visibility hide hidden private show members everyone audience groups who sees them"],
  ["Groups", "apps", null, "sections categories"],
  ["Add a bookmark", "bookmarks", null, "new link", ADD],
  ["Search", "general", "Search", "search field site bar default engine custom bang shortcuts"],
  ["Site bar", "look", "Site bar", "top bar backdrop fade toolbar navigation menu search field position align left center right hide off"],
  ["Add a board", "boards", null, "new page"],
  ["Add a widget", "boards", null, "clock calendar feed notes"],
  ["Kiosk", "boards", null, "wall tablet ambient large clock week forecast news headlines display screen open as a kiosk"],
  ["Status checks", "checks", "Status checks", "uptime monitoring on off"],
  ["Uptime check interval", "checks", "Status checks", "how often poll frequency"],
  ["Default status range", "checks", "Status checks", "status page history days"],
  [
    "Connect a service",
    "integrations",
    null,
    "add integration sonarr radarr plex qbittorrent portainer docker socket proxy containers truenas unraid nas array parity proxmox pve hypervisor virtual machines vm lxc cluster home assistant homeassistant smart home entities automations repairs adguard unifi seerr tautulli jellyfin gluetun vpn nginx proxy manager npm reverse proxy api key",
    ADD,
  ],
  ["Order of the services", "integrations", null, "reorder move drag integration cards arrange sort"],
  ["Internet connection", "integrations", null, "wan isp gateway online offline unifi router"],
  ["Alert channels", "alerts", null, "notifications discord slack ntfy gotify telegram email smtp webhook apprise pushover", ADD],
  ["Quiet hours", "alerts", null, "do not disturb night mute hold back summary schedule channel"],
  ["Confirmations before down", "alerts", "Alerts", "retries flapping failures threshold"],
  ["Site-wide banner", "announcements", null, "notice message top of page"],
  ["Maintenance windows", "announcements", null, "scheduled downtime mute alerts status page incident", "add=maintenance"],
  // Posted as an announcement of its kind (#968): "incident note" found only
  // the notes on past outages, on the status page, where none is posted.
  ["Post an incident", "announcements", null, "outage down problem trouble note notice message announce tell visitors status page", "add=incident"],
  ["Coming up", "overview", null, "upcoming scheduled next maintenance certificates expiring soon"],
  ["Incident notes", "status", null, "outage outages note explain what happened downtime incident history"],
  ["Report", "webhooks", "Report", "inbound webhook events email apprise chat push poster facts synopsis subject prefix"],
  ["Add a theme", "themes", null, "import colours scene backdrop wallpaper", ADD],
  ["Default theme", "look", "Theme", "site look colours"],
  ["Default mode", "look", "Theme", "light dark system"],
  ["Fonts", "look", "Fonts", "default font heading typeface"],
  ["Site wallpaper", "look", "Wallpaper", "background image pattern upload uploaded wallpapers"],
  ["Theme by time of day", "look", "Day and night", "switch day night schedule sunrise sunset"],
  ["Density", "look", "Theme", "compact comfortable spacing"],
  ["What visitors can change", "look", "Theme", "lock theme picker"],
  ["Add an account", "people", null, "new user member admin invite one-time link", ADD],
  ["Account groups", "people", null, "who sees what sharing audience"],
  ["Require two-factor", "people", null, "2fa enforce second factor of an account"],
  ["Sign-in provider", "sign-in", "Sign in with a provider", "sign in with oidc oauth sso single sign-on authentik authelia keycloak google nextcloud confirm it's you sign in again remembered"],
  ["Reverse proxy sign-in", "sign-in", "Sign in through the reverse proxy", "sign in through forward auth trusted header remote-user"],
  ["Page title", "general", "Site", "site name"],
  ["Favicon", "general", "Site", "site icon tab icon"],
  ["Site address", "general", "Site", "url domain link in alerts"],
  ["Default time zone", "general", "Site", "timezone clock"],
  ["Weather", "general", "Weather", "location city units celsius fahrenheit forecast"],
  ["Calendar page", "general", "Calendar page", "public holidays bank holidays country sunrise sunset moon upcoming episodes movies releases"],
  ["Media page", "general", "Media page", "plex jellyfin sonarr radarr posters recently added coming soon household watch movies shows"],
  ["Security checklist", "security", "Checklist", "hardening https session secret safe to expose exposed internet facing public reverse proxy"],
  ["Sessions", "security", "Sessions", "signed in devices sign out everywhere idle timeout"],
  ["Stored credentials", "security", "Stored credentials", "encryption key secrets rotate config file"],
  ["Recent activity", "security", "Recent activity", "security log audit sign-ins"],
  ["Export the configuration", "backup", "Export", "download backup json secrets"],
  ["Import a configuration", "backup", "Import", "restore upload"],
  ["Bring in from another dashboard", "backup", "Bring in from another dashboard", "import migrate move from homepage dashy homer heimdall flame uptime kuma browser bookmarks"],
  ["Your password", "account", null, "change password"],
  ["Two-factor authentication", "account", null, "2fa totp authenticator app codes"],
  ["Passkeys", "account", null, "webauthn fingerprint face security key"],
  ["Your API tokens", "account", null, "personal access token script"],
];

export const JUMP_TARGETS: JumpTarget[] = [
  ...ADMIN_PAGES.map(
    (p): JumpTarget => ({
      id: `page:${p.id}`,
      label: p.label,
      where: "Page",
      href: p.href,
      words: p.blurb,
      about: p.blurb,
      kind: "page",
    }),
  ),
  {
    id: "page:account",
    label: ACCOUNT,
    where: "Page",
    href: "/account",
    // "you": its name until 3.5.0 (#677).
    words: "you profile name password two-factor passkeys tokens sessions look theme preferences favorites",
    about: "Your name, password, two-factor, passkeys, tokens, sessions and look.",
    kind: "page",
  },
  // Not an admin page, but where outages and their notes are (#734).
  {
    id: "page:status",
    label: STATUS,
    where: "Page",
    href: "/status",
    words: "uptime history outages incidents what visitors see",
    about: "Uptime and outages as visitors see them, with notes on past ones.",
    kind: "page",
  },
  ...SETTINGS.map(([label, page, card, words = "", query], i): JumpTarget => {
    const on =
      page === "account" ? { label: ACCOUNT, href: "/account?section=sign-in" } : page === "status" ? { label: STATUS, href: "/status" } : adminPage(page);
    return {
      id: `setting:${i}`,
      label,
      where: on.label,
      href: query ? `${on.href}?${query}` : on.href,
      ...(card ? { card: settingsCardId(card) } : {}),
      words,
      kind: "setting",
    };
  }),
];

// The admin's own integrations and alert channels, by the names they gave
// them (#784): "Sonarr" opens Sonarr's integration, where its API key is
// changed, and "Phone" the channel called that.
export function ownTargets(own: {
  integrations: { id: string; type: ServiceId; name: string }[];
  channels: { id: string; type: ChannelType; name: string }[];
}): JumpTarget[] {
  const edit = (page: string, id: string) => `/admin/${page}?edit=${encodeURIComponent(id)}`;
  // Named as their cards are, so two SABnzbds read "SABnzbd" and "SABnzbd
  // 2" here too (#1136: both read "SABnzbd · Integration").
  const labels = integrationLabels(own.integrations.filter((i) => SERVICE_META[i.type]));
  return [
    ...own.integrations.map((i): JumpTarget => {
      const service = SERVICE_META[i.type]?.label ?? i.type;
      return {
        id: `integration:${i.id}`,
        label: labels[i.id] ?? (i.name.trim() || service),
        where: "Integration",
        href: edit("integrations", i.id),
        words: `${service} ${i.type} api key token password credentials rotate change connection`,
        kind: "setting",
        ...(SERVICE_META[i.type]?.icon ? { icon: SERVICE_META[i.type].icon } : {}),
      };
    }),
    ...own.channels.map((c): JumpTarget => {
      const type = CHANNEL_LABELS[c.type] ?? c.type;
      return {
        id: `channel:${c.id}`,
        label: c.name.trim() || type,
        where: "Alert channel",
        href: edit("alerts", c.id),
        words: `${type} alert channel notification address token`,
        kind: "setting",
        channel: true,
      };
    }),
  ];
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// How well a target answers the words typed, or 0 when it doesn't: every
// word has to be found somewhere in it. A name that starts with what was
// typed beats one that holds it, which beats a match in the other words. A
// page found by its name beats a setting of the same standing; one found
// only by what it is for gives way to the setting that says so by name.
function score(t: JumpTarget, words: string[], whole: string): number {
  const label = fold(t.label);
  const rest = ` ${fold(`${t.where} ${t.words}`)}`;
  const labelWords = ` ${label}`;
  let total = 0;
  let named = false;
  for (const w of words) {
    if (labelWords.includes(` ${w}`)) total += 3;
    else if (label.includes(w)) total += 2;
    else if (rest.includes(` ${w}`)) {
      total += 1;
      continue;
    } else return 0;
    named = true;
  }
  if (label.startsWith(whole)) total += 4;
  if (label === whole) total += 4;
  return total * 3 + (t.kind === "page" ? (named ? 1 : -1) : 0);
}

// Every target that answers `query`, best first; none for a blank query.
// A list shows the first few and says how many more there are (#875):
// "api key" listed 6 of 28 integrations as if they were all.
export function jumpMatches(query: string, targets: JumpTarget[] = JUMP_TARGETS): JumpTarget[] {
  const whole = fold(query);
  if (!whole) return [];
  const words = whole.split(" ");
  return targets
    .map((t, i) => ({ t, i, s: score(t, words, whole) }))
    .filter((r) => r.s > 0)
    // Of two that answer equally, the plainer name is the likelier one.
    .sort((a, b) => b.s - a.s || a.t.label.length - b.t.label.length || a.i - b.i)
    .map((r) => r.t);
}

// The best `limit` of them.
export function searchJump(query: string, limit = 8, targets: JumpTarget[] = JUMP_TARGETS): JumpTarget[] {
  return jumpMatches(query, targets).slice(0, limit);
}

// Why a page answers `query`, when its name doesn't say (#875): what it's
// for. "sonarr" lists Inbound webhooks, whose name holds no "sonarr", with
// "Events pushed in by Sonarr, Radarr and Seerr…" under it. A word of the
// name says it when one typed starts it, and is three letters or more: the
// "in" of "sonarr in" doesn't make "Inbound" say why it came up.
export function jumpWhy(t: JumpTarget, query: string): string | undefined {
  if (!t.about) return undefined;
  const label = ` ${fold(t.label)}`;
  return fold(query).split(" ").some((w) => w.length > 2 && label.includes(` ${w}`)) ? undefined : t.about;
}
