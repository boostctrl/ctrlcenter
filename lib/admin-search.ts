// "Jump to a setting" (#591): what the field at the top of the admin's
// sidebar finds. Every page, and the settings on them by the names they go
// by on the page, each with the page it is on and, for a setting in one card
// of a longer page, that card (the page scrolls to it).
//
// Plain data and a plain match, so both are tested without a browser. A
// setting added to a page is added here, by its label.
import { ADMIN_PAGES, adminPage, integrationPath, STREAMS_PATH, type AdminPageId } from "./admin-nav";
import { CARD_TARGETS } from "./card-search";
import { settingsCardId } from "./nav";
import { groupUsage } from "./groups";
import type { AppItem, BookmarkItem } from "./schema";
import { SERVICE_NAMES, serviceNamed } from "./services/find";
import { integrationLabels, SERVICE_META, type ServiceId } from "./services/ids";
import { CHANNEL_LABELS } from "./alert-channels";
import type { ChannelType } from "./schema/alerts";
import { COUNTED_STREAM_SERVICES, STREAM_SERVICES } from "./streams";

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
  // Whole searches it's the answer to, whatever else has their words: "add a
  // card" led to the Added lately card (#1477).
  asked?: readonly string[];
  // What a page is for, in a sentence: said under its name when that's what
  // it was found by (#875), so "sonarr" finding Inbound webhooks says why.
  about?: string;
  kind: "page" | "setting" | "card";
  // The fields of its editor a search can name (#875), by their data-field:
  // "sonarr api key" opens Sonarr's settings on its API key. `label`: what
  // the form calls it, said under the name (#1364); none where that service
  // or channel has no such field, and the search opens its settings as they
  // are. `section`: one of the editor's sections instead, by its id.
  fields?: readonly JumpField[];
  // An integration's service, by its logo (#875); an alert channel, a bell.
  icon?: string;
  channel?: true;
};

type JumpField = { id: string; words: string; label?: string; section?: true };

const ACCOUNT = "My account";
const STATUS = "Status page";

// [label, page, card title, other words, address]. The other words include
// the everyday ones an admin looked for and found nothing by (#734). The
// address, for something to add, opens its form rather than the list (#735).
type Row = [label: string, page: AdminPageId | "account" | "status", card?: string | null, words?: string, query?: string];
const ADD = "add=1";
// Found by the name of any service it connects (#1505), and then with that one
// chosen (jumpHref).
const CONNECT = "Connect a service";
// Said once for the page, until there's a channel to open them on.
const QUIET_HOURS = "Quiet hours";
const QUIET = "quiet:";
const SETTINGS: Row[] = [
  ["Add an app", "apps", null, "new service tile", ADD],
  ["Who sees an app", "apps", null, "visibility hide hidden private show members everyone audience groups who sees them who sees it hide apps from someone share"],
  ["Who sees a card", "boards", null, "who sees it widget visibility hide hidden private members everyone audience admins only"],
  ["Groups", "apps", null, "sections categories manage rename color icon order", "groups=1"],
  // In each app's own editor (#1406): "address to check" found nothing.
  ["How an app is checked", "apps", null, "check method http keyword json tcp port dns ping tls certificate push heartbeat expected status interval timeout retries monitoring"],
  ["Address to check", "apps", null, "app check behind a proxy container url monitoring"],
  ["Add a bookmark", "bookmarks", null, "new link", ADD],
  ["Search", "general", "Search", "search field site bar default engine custom bang shortcuts"],
  ["Site bar", "look", "Site bar", "top bar backdrop fade toolbar navigation menu search field position align left center right hide off"],
  ["Add a board", "boards", null, "new page empty blank template"],
  ["Add a widget", "boards", null, "clock calendar feed notes card"],
  ["Kiosk", "boards", null, "wall tablet ambient large clock week forecast news headlines display screen open as a kiosk"],
  ["Status checks", "checks", "Status checks", "uptime monitoring on off"],
  ["Uptime check interval", "checks", "Status checks", "how often poll frequency"],
  ["Default status range", "checks", "Status checks", "status page history days"],
  [
    CONNECT,
    "integrations",
    null,
    `add new integration ${SERVICE_NAMES} socket proxy containers nas array parity pve hypervisor virtual machines vm lxc cluster smart home entities automations repairs vpn reverse proxy api key`,
    ADD,
  ],
  ["Order of the services", "integrations", null, "reorder move drag integration cards arrange sort"],
  ["Where an Open button leads", "integrations", null, "address to open button link url browser"],
  ["Internet connection", "integrations", null, "wan isp gateway online offline unifi router"],
  ["Alert channels", "alerts", null, "add new notifications discord slack ntfy gotify telegram email smtp webhook apprise pushover", ADD],
  [QUIET_HOURS, "alerts", null, "do not disturb night mute silence alerts hold back summary schedule channel"],
  ["Confirmations before down", "alerts", "Alerts", "retries flapping failures threshold"],
  ["Site-wide banner", "announcements", null, "notice message top of page"],
  ["Maintenance windows", "announcements", null, "scheduled downtime mute hold alerts pause silence status page incident", "add=maintenance"],
  // Posted as an announcement of its kind (#968): "incident note" found only
  // the notes on past outages, on the status page, where none is posted.
  ["Post an incident", "announcements", null, "outage down problem trouble note notice message announce tell visitors status page", "add=incident"],
  ["Coming up", "overview", null, "upcoming scheduled next maintenance certificates expiring soon"],
  // Not "Incident notes", which "incident" found above Post an incident
  // (#1397): someone with an outage going on wants to post one.
  ["Notes on past incidents", "status", null, "outage outages note explain what happened downtime incident history"],
  ["Report", "webhooks", "Report", "inbound webhook events email apprise chat push poster facts synopsis subject prefix"],
  ["Add a theme", "themes", null, "import colours palette palettes scene backdrop wallpaper", ADD],
  ["Default theme", "look", "Theme", "site look colours"],
  ["Default mode", "look", "Theme", "light dark system"],
  ["Fonts", "look", "Fonts", "default font heading typeface number font numbers clock"],
  ["Upload a font", "look", "Uploaded fonts", "custom own font file woff2 typeface add rename delete"],
  ["Text size", "look", "Fonts", "small large bigger smaller font size readable"],
  ["Headings", "look", "Fonts", "weight bold light letter spacing capitals small caps section labels"],
  ["Site wallpaper", "look", "Wallpaper", "background image pattern upload uploaded wallpapers"],
  ["Theme by time of day", "look", "Day and night", "switch day night schedule sunrise sunset"],
  ["Density", "look", "Theme", "compact comfortable spacing"],
  ["Icons", "look", "Icons", "icon style monochrome mono accent color shape circle rounded squircle size app icons"],
  ["App status", "look", "App status", "how status shows up down dot border ring pill bar glow online offline color style color-blind colorblind"],
  ["What visitors can change", "look", "Theme", "lock theme picker"],
  ["Add an account", "people", null, "new user member admin invite someone person family one-time link", ADD],
  ["Account groups", "people", null, "who sees what sharing audience"],
  ["Permissions", "people", null, "what people see everyone members visitors guests access roles calendar page reading page media page playing health problems counts", "view=permissions"],
  ["View the site as a visitor", "people", null, "view as a visitor see the site as a member someone else look preview permissions what they see", "view=permissions"],
  ["Require two-factor", "people", null, "2fa enforce second factor of an account"],
  ["Sign-in provider", "sign-in", "Sign in with a provider", "sign in with oidc oauth sso single sign-on authentik authelia keycloak google nextcloud confirm it's you sign in again remembered"],
  ["Reverse proxy sign-in", "sign-in", "Sign in through the reverse proxy", "sign in through forward auth trusted header remote-user"],
  ["Page title", "general", "Site", "site name"],
  ["Favicon", "general", "Site", "site icon tab icon"],
  ["Site address", "general", "Site", "url domain link in alerts"],
  ["Search engines", "general", "Site", "google bing noindex robots listed hide indexing seo"],
  ["Default time zone", "general", "Site", "timezone clock"],
  ["Clock: 12 or 24 hours", "general", "Site", "time format 12h 24h military am pm seconds"],
  ["Weeks start on", "general", "Site", "calendar week monday sunday first day"],
  ["Open apps in", "general", "Site", "same tab new tab window links bookmarks"],
  ["Weather", "general", "Weather", "location city units celsius fahrenheit forecast"],
  ["Calendar page", "general", "Calendar page", "public holidays bank holidays country sunrise sunset moon upcoming episodes films movies releases"],
  ["Media page", "general", "Media page", "plex jellyfin sonarr radarr posters recently added coming soon household watch movies shows choose libraries library leave out home videos"],
  ["Security checklist", "security", "Checklist", "hardening https session secret safe to expose exposed internet facing public reverse proxy signed-out visitors what everyone sees"],
  ["Sessions", "security", "Sessions", "signed in devices sign out everywhere idle timeout"],
  ["Stored credentials", "security", "Stored credentials", "encryption key secrets rotate leaked config file"],
  ["Recent activity", "security", "Recent activity", "security log audit sign-ins"],
  ["Export the configuration", "backup", "Export", "download backup json secrets"],
  ["Import a configuration", "backup", "Import", "restore upload"],
  ["Go back to an earlier version", "backup", "Earlier versions", "undo revert roll back rollback history copies restore previous config yesterday mistake"],
  ["Bring in from another dashboard", "backup", "Bring in from another dashboard", "import migrate move from homepage dashy homer heimdall flame uptime kuma browser bookmarks"],
  ["Your password", "account", null, "change password"],
  ["Two-factor authentication", "account", null, "2fa totp authenticator app recovery codes backup codes"],
  ["Passkeys", "account", null, "webauthn fingerprint face security key"],
  ["Your API tokens", "account", null, "personal access token script"],
];

// The layout editor (#1392): on the board itself, not a page of the admin's,
// so "edit this dashboard" and "layout" found nothing. The home board's, or
// the one the search is on (siteSearch).
export const LAYOUT_EDITOR = "layout-editor";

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
  {
    id: LAYOUT_EDITOR,
    label: "Layout editor",
    where: "Home board",
    href: "/?edit=1",
    words: "customize customise edit this dashboard board arrange rearrange move resize cards widgets for everyone",
    asked: ["add", "new", "remove", "delete", "move", "resize"].flatMap((does) => ["card", "cards", "widget", "widgets"].map((what) => `${does} ${what}`)),
    kind: "setting",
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
  ...CARD_TARGETS,
];

// What each field of an integration's or a channel's connection is looked
// for by. The names the form gives them differ from service to service, and
// not each has them all.
const SECRET = { id: "secret", words: "api key token access password credentials secret rotate leaked" };
const USERNAME = { id: "username", words: "username user login" };
const ADDRESS = { id: "address", words: "address url host server ip port webhook smtp" };
const CHAT = { id: "chat", words: "chat id" };
const TO = { id: "to", words: "to recipient" };

function serviceFields(type: ServiceId): JumpField[] {
  const m = SERVICE_META[type];
  const signsIn = m?.credentials === "userPass";
  const secret = signsIn ? (m.passwordLabel ?? "Password") : m?.credentials === "apiKey" ? (m.keyLabel ?? "API key") : undefined;
  const user = signsIn ? (m.usernameLabel ?? "Username") : m?.keyUserHint ? (m.keyUserLabel ?? "Key's user") : undefined;
  return [
    { ...SECRET, label: secret },
    { ...USERNAME, label: user },
    { ...ADDRESS, label: m?.urlLabel },
    { id: "alerts", section: true, words: "alerts alert notify", label: "Alerts" },
    { id: "dashboard", section: true, words: "tile dashboard", label: "Page and tile" },
  ];
}

// What ChannelFields calls each.
const CHANNEL_FIELDS: Record<ChannelType, Record<string, string>> = {
  webhook: { address: "Webhook URL" },
  telegram: { secret: "Bot token", chat: "Chat ID" },
  gotify: { address: "Server URL", secret: "App token" },
  pushover: { secret: "API token" },
  apprise: { address: "Apprise API URL" },
  email: { address: "SMTP host", username: "Username", secret: "Password", to: "To address" },
};
const CHANNEL_PARTS: JumpField[] = [
  { id: "destination", section: true, words: "send test", label: "Send test" },
  { id: "events", section: true, words: "hears events outages warnings", label: "What it hears" },
  { id: "quiet", section: true, words: "quiet hours night", label: "Quiet hours" },
  { id: "deliveries", section: true, words: "recent deliveries delivery log", label: "Recent deliveries" },
];
const channelFields = (type: ChannelType): JumpField[] => [
  ...[SECRET, USERNAME, ADDRESS, CHAT, TO].map((f) => ({ ...f, label: CHANNEL_FIELDS[type]?.[f.id] })),
  ...CHANNEL_PARTS,
];

// What a service's page is looked for by, beside its name: what's on it.
// "streams" and "downloads" offered a search of the web, though a page and a
// tile have those names.
const DOWNLOADS = "downloads downloading torrents queue speed";
// Not "downloads", which is for what downloads them.
const ARR = "queue grabbed imports imported upcoming releases stuck";
const PLAYING = "streams streaming watching playing transcoding";
const ON_PAGE: Partial<Record<ServiceId, string>> = {
  qbittorrent: DOWNLOADS,
  transmission: DOWNLOADS,
  deluge: DOWNLOADS,
  sabnzbd: "downloads downloading usenet queue speed",
  nzbget: "downloads downloading usenet queue speed",
  sonarr: `${ARR} episodes shows series tv`,
  radarr: `${ARR} movies films`,
  lidarr: `${ARR} music albums`,
  plex: PLAYING,
  jellyfin: PLAYING,
  emby: PLAYING,
  tautulli: `${PLAYING} history`,
  seerr: "requests requested approve decline",
  gluetun: "vpn tunnel forwarded port",
};
// Whole, as "leaked" is a word of every key's.
const LEAKS = ["leak", "leaks", "vpn leak", "vpn leaks", "ip leak"];
// Those whose streams are on one page together (lib/streams.ts).
const STREAMS: readonly string[] = [...STREAM_SERVICES, ...COUNTED_STREAM_SERVICES];

// The admin's own integrations and alert channels, by the names they gave
// them (#784): "Sonarr" opens Sonarr's page, and under it, or for "sonarr api
// key", its settings; "Phone" the channel called that. The groups too (#1536),
// of apps and of accounts, which may share a name.
export function ownTargets(own: {
  integrations: { id: string; type: ServiceId; name: string }[];
  channels: { id: string; type: ChannelType; name: string }[];
  groups?: readonly { id: string; name: string }[];
  // What's in those, for where each is.
  apps?: readonly Pick<AppItem, "group">[];
  bookmarks?: readonly Pick<BookmarkItem, "group">[];
  accountGroups?: readonly string[];
  // The key of the theme whose palette "palette" opens: the one the site
  // gives everyone (paletteTheme).
  theme?: string;
}): JumpTarget[] {
  const edit = (page: string, id: string) => `/admin/${page}?edit=${encodeURIComponent(id)}`;
  // Named as their cards are, so two SABnzbds read "SABnzbd" and "SABnzbd
  // 2" here too (#1136: both read "SABnzbd · Integration").
  const labels = integrationLabels(own.integrations.filter((i) => SERVICE_META[i.type]));
  const inThem = groupUsage(own.apps ?? [], own.bookmarks ?? []);
  return [
    ...(own.integrations.some((i) => STREAMS.includes(i.type))
      ? [{ id: "streams", label: "Streams", where: "Integrations", kind: "setting" as const, href: STREAMS_PATH, words: `${PLAYING} now who plex jellyfin emby tautulli` }]
      : []),
    ...own.integrations.flatMap((i): JumpTarget[] => {
      const service = SERVICE_META[i.type]?.label ?? i.type;
      const both = {
        label: labels[i.id] ?? (i.name.trim() || service),
        kind: "setting" as const,
        ...(SERVICE_META[i.type]?.icon ? { icon: SERVICE_META[i.type].icon } : {}),
      };
      return [
        { ...both, id: `integration:${i.id}:page`, where: "Integration", href: integrationPath(i.id), words: `${service} ${i.type} ${ON_PAGE[i.type] ?? ""}`, ...(i.type === "gluetun" ? { asked: LEAKS } : {}) },
        {
          ...both,
          id: `integration:${i.id}`,
          where: "Integration settings",
          href: edit("integrations", i.id),
          words: `${service} ${i.type} configure api key token password credentials rotate change leaked connection`,
          fields: serviceFields(i.type),
        },
      ];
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
        fields: channelFields(c.type),
        channel: true,
      };
    }),
    // Each channel has its own (#1386): "quiet hours" opened the list.
    ...own.channels.map(
      (c): JumpTarget => ({
        id: `${QUIET}${c.id}`,
        label: QUIET_HOURS,
        where: c.name.trim() || (CHANNEL_LABELS[c.type] ?? c.type),
        href: `${edit("alerts", c.id)}&section=quiet`,
        words: "do not disturb night mute silence alerts hold back summary schedule alert channel",
        kind: "setting",
        channel: true,
      })
    ),
    // The Apps page, showing that group's alone; the Bookmarks page, at its
    // own; and one with nothing in it, what's done to the groups.
    ...(own.groups ?? []).flatMap((g): JumpTarget[] => {
      const its = { label: g.name, words: "", kind: "setting" as const };
      const has = inThem.get(g.id);
      const apps = { ...its, id: `group:${g.id}`, where: "Group of apps", href: `${adminPage("apps").href}?group=${encodeURIComponent(g.id)}` };
      const bookmarks = { ...its, id: `group:${g.id}:bookmarks`, where: "Group of bookmarks", href: `${adminPage("bookmarks").href}?at=${encodeURIComponent(g.id)}` };
      if (!has) return [{ ...apps, where: "Group with nothing in it", href: `${adminPage("apps").href}?groups=1` }];
      return [...(has.apps > 0 ? [apps] : []), ...(has.bookmarks > 0 ? [bookmarks] : [])];
    }),
    ...(own.accountGroups ?? []).map(
      (g): JumpTarget => ({
        id: `account-group:${g}`,
        label: g,
        where: "Account group",
        href: `${adminPage("people").href}?view=groups&at=${encodeURIComponent(g)}`,
        words: "",
        kind: "setting",
      })
    ),
    // In a theme's editor, not on a page of its own, so "palette" found only
    // where to add a theme (#1347).
    ...(own.theme === undefined
      ? []
      : [
          {
            id: "theme:palette",
            label: "Palette of a theme",
            where: adminPage("themes").label,
            href: `${edit("themes", own.theme)}&field=palette`,
            words: "palettes colors colours accent gradient solid swatches",
            kind: "setting" as const,
          },
        ]),
  ];
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// A word of a field's, whole or four letters into it: "add" isn't "address".
const holds = (field: { words: string }, word: string) =>
  ` ${field.words} `.includes(word.length > 3 ? ` ${word}` : ` ${word} `);

// How well a target answers the words typed, or 0 when it doesn't: every
// word has to be found somewhere in it. A name that starts with what was
// typed beats one that holds it, which beats a match in the other words.
// Beside other words, up to three letters inside a word of the name are
// chance: "add integration" found Caddy first, where "nas" alone is
// TrueNAS. A field's words count only beside one that says whose
// it is ("sonarr address"): alone, "address" is the site's. A
// page found by its name beats a setting of the same standing; one found
// only by what it is for gives way to the setting that says so by name, and a
// kind of card (#1256) to any of them.
function score(t: JumpTarget, words: string[], whole: string): number {
  if (t.asked?.includes(words.join(" "))) return 100;
  const label = fold(t.label);
  const rest = ` ${fold(`${t.where} ${t.words}`)}`;
  const labelWords = ` ${label}`;
  let total = 0;
  let named = false;
  let whose = false;
  let field = false;
  for (const w of words) {
    const chance = words.length > 1 && w.length < 4;
    const inField = t.fields?.some((f) => holds(f, w)) ?? false;
    if (labelWords.includes(` ${w}`)) total += 3;
    else if (rest.includes(` ${w}`)) {
      total += label.includes(w) && !chance ? 2 : 1;
      whose ||= !inField;
      continue;
    } else if (label.includes(w)) total += chance ? 0.5 : 2;
    else if (inField) {
      total += 1;
      field = true;
      continue;
    } else return 0;
    named = true;
  }
  if (field && !named && !whose) return 0;
  if (label.startsWith(whole)) total += 4;
  if (label === whole) total += 4;
  return total * 3 + (t.kind === "page" ? (named ? 1 : -1) : t.kind === "card" ? -1 : 0);
}

// Every target that answers `query`, best first; none for a blank query.
// A list shows the first few and says how many more there are (#875):
// "api key" listed 6 of 28 integrations as if they were all.
export function jumpMatches(query: string, targets: JumpTarget[] = JUMP_TARGETS): JumpTarget[] {
  const whole = fold(query);
  if (!whole) return [];
  // "add an integration" is "add integration": no name has the "an".
  const said = whole.split(" ");
  const telling = said.filter((w) => !["a", "an", "the"].includes(w));
  const words = telling.length > 0 ? telling : said;
  const channels = targets.some((t) => t.id.startsWith(QUIET));
  return targets
    .filter((t) => !channels || t.label !== QUIET_HOURS || t.id.startsWith(QUIET))
    .map((t, i) => ({ t, i, s: score(t, words, whole) }))
    .filter((r) => r.s > 0)
    // Of two that answer equally, the plainer name is the likelier one.
    .sort((a, b) => b.s - a.s || a.t.label.length - b.t.label.length || a.i - b.i)
    .map((r) => r.t);
}

// Where a match leads for `query`: its editor opens on the field the search
// names, when it names one (#875). The words that name the target don't
// count, so a channel called "Phone token" is no search for its token.
export function jumpHref(t: JumpTarget, query: string): string {
  const service = t.label === CONNECT ? serviceNamed(query) : null;
  if (service) return `${adminPage("integrations").href}?add=${service}`;
  const on = fieldFor(t, query);
  return on ? `${t.href}&${on.section ? "section" : "field"}=${on.id}` : t.href;
}
function fieldFor(t: JumpTarget, query: string): JumpField | null {
  const label = ` ${fold(t.label)}`;
  const words = fold(query).split(" ").filter((w) => w.length > 1 && !label.includes(` ${w}`));
  let best: { f: JumpField; n: number } | null = null;
  for (const f of t.fields ?? []) {
    const n = f.label ? words.filter((w) => holds(f, w)).length : 0;
    if (n > (best?.n ?? 0)) best = { f, n };
  }
  return best?.f ?? null;
}

// Sent on the window when a result names what's open already, for its editor
// to come into view: its address is the one the page is on, so following it
// only took the page back to its top.
export const OPEN_AGAIN = "ctrlcenter:open-again";
export function openAgain(href: string): boolean {
  if (!href.includes("?edit=") || href !== window.location.pathname + window.location.search) return false;
  window.dispatchEvent(new Event(OPEN_AGAIN));
  return true;
}

// The best `limit` of them.
export function searchJump(query: string, limit = 8, targets: JumpTarget[] = JUMP_TARGETS): JumpTarget[] {
  return jumpMatches(query, targets).slice(0, limit);
}

// Why a page answers `query`, when its name doesn't say (#875): what it's
// for. "sonarr" lists Inbound webhooks, whose name holds no "sonarr", with
// "Events pushed in by Sonarr, Radarr and Seerr…" under it. A word of the
// name says it when one typed starts it, and is three letters or more: the
// "in" of "sonarr in" doesn't make "Inbound" say why it came up. An editor
// that opens on a field or a part of itself names it (#1364): "API key".
export function jumpWhy(t: JumpTarget, query: string): string | undefined {
  // Which one it opens on.
  const service = t.label === CONNECT ? serviceNamed(query) : null;
  if (service) return SERVICE_META[service].label;
  if (!t.about) return fieldFor(t, query)?.label;
  const label = ` ${fold(t.label)}`;
  return fold(query).split(" ").some((w) => w.length > 2 && label.includes(` ${w}`)) ? undefined : t.about;
}
