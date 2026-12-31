// What a config can hold, by the release that first took it (#1446): on top of
// a release's own sample home, everything it and those before it could be
// given. release-home.mjs gives a release its home and has it save it.
//
// A release that adds a key, a kind of card or a choice adds it here, under
// its own number. Everything in it is made up.
const WALL = { src: "https://pictures.example.com/lake.jpg", blur: 4, dim: 30, fit: "cover" };
const TUNE = { radius: 80, border: 120, blur: 60, shadow: 140, fill: 90, glow: 40 };
const STATUS = { up: "#22c55e", down: "#ef4444", warning: "#f59e0b", info: "#38bdf8" };
const DARK = { background: "#101820", foreground: "#f2f2f2", accentFrom: "#ff7a59", accentTo: "#ffd166" };
const LIGHT = { background: "#fff8f0", foreground: "#2b2118", accentFrom: "#c2410c", accentTo: "#b45309" };
const TYPE = { textSize: "large", headingWeight: "bold", headingSpacing: "wide", headingCase: "normal", numberFont: "jetbrains" };
const ICONS = { color: "mono", shape: "rounded", size: "large" };

const board = (c, id) => c.boards.find((b) => b.id === id);
const widget = (c, id) => c.widgets.find((w) => w.id === id);
const channel = (c, id) => c.settings.alerts.channels.find((x) => x.id === id);
const integration = (c, type) => c.integrations.find((i) => i.type === type);
// A card of a kind, on the board that has one of each.
const card = (c, w, row = {}) => {
  c.widgets.push(w);
  board(c, "everything").layout.sections.push({ widget: w.id, span: 8, ...row });
};

export const SHAPES = {
  "3.0": (c) => {
    c.settings = {
      ...c.settings,
      setupComplete: true,
      title: "The Willows",
      favicon: "home-assistant",
      visitorTheming: "packs",
      theme: { mode: "dark", design: "paper", designLight: "soft", scene: "rays", sceneLight: "dots", font: "lora", fontLight: "nunito", headingFont: "grotesk", ...DARK, backgroundLight: LIGHT.background, foregroundLight: LIGHT.foreground, accentFromLight: LIGHT.accentFrom, accentToLight: LIGHT.accentTo, tune: TUNE, tuneLight: { ...TUNE, radius: 60 }, sceneIntensity: 60, sceneMotion: "calm", sceneIntensityLight: 40, sceneMotionLight: "off", density: "compact", densityLight: "spacious", status: STATUS, statusLight: { ...STATUS, up: "#15803d" }, wallpaper: WALL, wallpaperLight: { ...WALL, dim: 10, fit: "tile" } },
      themeSchedule: { enabled: false, mode: "fixed", day: "Daylight", night: "Ember", dayStart: "08:00", nightStart: "20:00", dayMode: "light", nightMode: "dark" },
      statusChecks: true,
      statusInterval: 60,
      statusDefaultRange: "d30",
      // The browser asks an outside service where it is otherwise.
      weather: { ...c.settings.weather, ipLocation: false },
      search: { engine: "custom", customUrl: "https://search.example.com/?q=%s", bangs: [{ key: "w", url: "https://en.wikipedia.org/w/index.php?search=%s" }, { key: "gh", url: "https://github.com/search?q=%s" }] },
      alerts: {
        enabled: true,
        confirmations: 1,
        channels: [
          { id: "chat", type: "webhook", name: "Household chat", format: "discord", url: "http://127.0.0.1:39509/hook" },
          { id: "phone", type: "webhook", name: "Phone", format: "ntfy", url: "http://127.0.0.1:39509/alerts", token: "made-up-ntfy-token", onWarning: false, apps: [c.apps[0].id, "old-nas"] },
          { id: "mail", type: "email", name: "Mail", onWebhooks: false, smtp: { host: "127.0.0.1", port: 39509, secure: false, user: "house", pass: "made-up-mail-password", from: "home@example.com", to: "sam@example.com", subject: "The Willows" } },
          { id: "telegram", type: "telegram", name: "Telegram", enabled: false, token: "made-up-telegram-token", chatId: "1000" },
          { id: "gotify", type: "gotify", name: "Gotify", enabled: false, url: "https://gotify.example.com", token: "made-up-gotify-token", onSecurity: false },
          { id: "pushover", type: "pushover", name: "Pushover", enabled: false, token: "made-up-pushover-token", userKey: "made-up-user-key" },
          { id: "apprise", type: "apprise", name: "Apprise", enabled: false, url: "https://apprise.example.com/notify/home", onRecovery: false },
        ],
      },
      announcement: { enabled: true, message: "Movie night on **Friday**", tone: "accent", dismissible: true },
      statusAnnouncements: [{ id: "router-swap", title: "Router swap", body: "The Wi-Fi is down for an hour.", kind: "maintenance", startsAt: "2027-06-01T03:00:00.000Z", endsAt: "2027-06-01T04:00:00.000Z", apps: [c.apps[0].id] }],
      webhooks: {
        enabled: true, digestSeconds: 300, digestScope: "app", poster: false, facts: false, synopsis: false, subjectPrefix: "The Willows",
        sonarr: { enabled: true, token: "made-up-sonarr-hook-token-000001" },
        radarr: { enabled: true, token: "made-up-radarr-hook-token-000002" },
        seerr: { enabled: false, token: "made-up-seerr-hook-token-0000003" },
      },
      settingsButton: false,
      layout: { scale: 95, gap: 20, topGap: 40 },
    };
    c.themes = [
      { builtin: "Outrun", hidden: true },
      { key: "ember", name: "Ember", design: "paper", designLight: "soft", scene: "embers", sceneLight: "none", font: "lora", headingFont: "grotesk", tune: TUNE, status: STATUS, statusLight: STATUS, wallpaper: WALL, wallpaperLight: { ...WALL, blur: 0 }, dark: DARK, light: LIGHT },
    ];
    c.groups[0] = { ...c.groups[0], icon: "jellyfin", color: "sky" };
    c.apps[0] = { ...c.apps[0], tags: ["video", "family"], private: false, interval: 5, timeout: 8, retries: 2, group: c.groups[0].id };
    c.apps.push(
      { id: "old-nas", name: "Old NAS", subtitle: "Backups", url: "http://127.0.0.1:39509", icon: "openmediavault", group: c.groups[1].id },
      { id: "tablet", name: "Kitchen tablet", url: "http://127.0.0.1", checkType: "icmp" },
      { id: "mail-relay", name: "Mail relay", url: "http://127.0.0.1", checkType: "tcp", port: 39509, private: true },
      { id: "front-page", name: "Front page", url: "https://www.example.com", checkType: "keyword", keyword: "Willows", expectStatus: "200-299,401" },
      { id: "power-now", name: "Power", url: "https://power.example.com/now", checkType: "json", jsonQuery: "$.watts" },
      { id: "home-dns", name: "The house's DNS", url: "http://127.0.0.1", checkType: "dns" },
      { id: "certificate", name: "Certificate", url: "https://www.example.com", checkType: "tls", certWarnDays: 21 },
      { id: "nightly-backup", name: "Nightly backup", url: "https://backup.example.com", checkType: "push", interval: 60, pushToken: "made-up-push-token-00000000000001" },
      { id: "unwatched", name: "Not watched", url: "https://manual.example.com", monitor: false }
    );
    c.bookmarks[0] = { ...c.bookmarks[0], private: true };
    c.boards ??= [];
    if (!board(c, "home")) c.boards.unshift({ id: "home", name: "Home", layout: { sections: [] } });
    c.widgets ??= [];
    const home = board(c, "home").layout.sections;
    if (home.length === 0)
      for (const [id, type, span] of [["greeting", "greeting", 16], ["headerCard", "headerCard", 8], ["favorites", "favorites", 24], ["apps", "apps", 24], ["bookmarks", "bookmarks", 24]]) {
        c.widgets.push({ id, type });
        home.push({ widget: id, span });
      }
    if (widget(c, "countdown")) widget(c, "countdown").items = [{ label: "School holidays", date: "2027-06-18" }];
    // One of every kind of card, and of what a row on a board can say.
    c.boards.push(
      { id: "everything", name: "Everything", icon: "grafana", visibility: "public", theme: "ember", layout: { sections: [] } },
      { id: "server-room", name: "Server room", visibility: "private", layout: { sections: [] } }
    );
    card(c, { id: "clock", type: "clock" }, { hidden: true });
    card(c, { id: "weather", type: "weather" }, { height: 300, space: { top: 8, right: 4, bottom: 12, left: 4 } });
    card(c, { id: "status", type: "status" });
    card(c, { id: "family", type: "calendar", url: "https://calendar.example.com/family.ics", username: "sam", password: "made-up-calendar-password", count: 7, homeView: "month", hideWhenEmpty: true });
    card(c, { id: "chores", type: "notes", title: "Chores", content: "- Bins out on **Wednesday**\n- Swimming kit" });
    card(c, { id: "news", type: "feed", title: "Local news", urls: ["https://news.example.com/feed.xml"], count: 8, summaries: true });
    card(c, { id: "dates", type: "countdown", title: "Dates", items: [{ label: "Family trip", date: "2027-07-10" }] });
    card(c, { id: "zones", type: "worldClocks", title: "Family", items: [{ label: "Grandma", timeZone: "Europe/Lisbon" }] });
    card(c, { id: "server", type: "systemStats", title: "This server", disks: [{ label: "Data", path: "/config" }] });
    card(c, { id: "sonarr-tile", type: "integration", integration: "sonarr", view: "glance", visibility: "public" });
    card(c, { id: "power", type: "api", title: "Power", url: "https://power.example.com/now", method: "POST", headers: [{ name: "X-Key", value: "made-up-api-key" }], body: "{}", display: "gauge", fields: [{ label: "Now", path: "$.watts", unit: "W" }], max: 5000, refresh: 60, visibility: "public", thresholds: { warn: 3000, critical: 4500, direction: "above" } });
    card(c, { id: "jobs", type: "api", title: "Jobs", url: "https://jobs.example.com/all", display: "list", list: { path: "$.jobs", label: "name", value: "took" } });
    card(c, { id: "video", type: "apps", title: "Video", filter: { group: c.groups[0].id, tag: "video", private: "hide" } }, { cards: 3, hideLabel: true });
    card(c, { id: "links", type: "bookmarks", title: "Links", filter: { group: c.bookmarks[0].group } });
    board(c, "server-room").layout.sections.push({ widget: "server", span: 12 }, { widget: "jobs", span: 12 });
    integration(c, "sonarr").allowInsecureTls = true;
    integration(c, "qbittorrent").allowActions = true;
    // The search card, until 3.5 put search in the site bar.
    if (!c.widgets.some((w) => w.type === "search")) card(c, { id: "search", type: "search" });
  },
  "3.4": (c) => {
    c.settings.siteUrl = "https://home.example.com";
    c.settings.signIn = {
      oidc: { enabled: true, label: "House sign-in", issuer: "https://id.example.com", clientId: "made-up-client", clientSecret: "made-up-client-secret", scopes: "openid profile groups", usernameClaim: "preferred_username", groupsClaim: "groups", createAccounts: true, enforcesTwoFactor: true, endProviderSession: true },
      forwardAuth: { enabled: false, userHeader: "Remote-User", groupsHeader: "Remote-Groups", proxies: ["192.0.2.0/24"], createAccounts: true, enforcesTwoFactor: true, logoutUrl: "https://id.example.com/logout" },
    };
    channel(c, "chat").rich = false;
    channel(c, "phone").tmdbLink = true;
    channel(c, "phone").quiet = { enabled: true, start: "22:30", end: "06:45", hold: ["warnings", "webhooks", "security"], drop: true };
    for (const s of ["sonarr", "radarr"]) c.settings.webhooks[s].url = `https://${s}.example.com`;
    widget(c, "power").alerts = true;
    integration(c, "sonarr").alertOn = ["health"];
    Object.assign(integration(c, "qbittorrent"), { alertOn: ["stalled"], alertAfter: { stalled: 45 } });
    if (integration(c, "gluetun")) integration(c, "gluetun").guards = "qbittorrent";
    c.apps[1].audience = { users: ["sam"], groups: ["family"] };
    c.apps[1].private = true;
    c.bookmarks[0].audience = { groups: ["family"] };
    c.boards.push({ id: "lab", name: "Lab", visibility: "private", audience: { users: ["sam"], groups: ["kids"] }, layout: { sections: [{ widget: "news", span: 12 }] } });
  },
  "3.5": (c) => {
    // Search is the site bar's now, and the card is gone.
    c.widgets = c.widgets.filter((w) => w.type !== "search");
    for (const b of c.boards) b.layout.sections = b.layout.sections.filter((r) => r.widget !== "search");
    c.settings.search.field = false;
    c.settings.siteBar = { backdrop: "toolbar", searchAlign: "center" };
    c.settings.integrationOrder = ["radarr", "sonarr"];
    c.settings.mcp = { enabled: true };
    c.settings.webhooks.buttons = [{ id: "lights", name: "Lights out", method: "POST", url: "https://lights.example.com/off", body: "{}", confirm: true }];
    c.settings.signIn.oidc.freshConfirmation = false;
    const tablet = c.apps.find((a) => a.id === "tablet");
    Object.assign(tablet, { onBoards: false, mac: "02:00:00:00:00:01", wakeAddress: "192.0.2.255" });
  },
  "3.6": (c) => {
    c.settings.weather.place = "Chicago";
    c.settings.alerts.members = { enabled: true, emailChannel: "mail" };
    c.boards.push({ id: "kitchen", name: "Kitchen", visibility: "private", audience: { members: true }, kiosk: "ambient", layout: { sections: [{ widget: "clock", span: 12 }, { widget: "family", span: 12 }] } });
    c.apps[2].private = true;
    c.apps[2].audience = { members: true };
    c.bookmarks[1].private = true;
    c.bookmarks[1].audience = { members: true };
    if (integration(c, "portainer")) integration(c, "portainer").offlineAllowed = 1;
    if (integration(c, "docker")) integration(c, "docker").portsHost = "compose.example.com";
  },
  "3.7": (c) => {
    // Each integration's own webhook, where the settings held one for a kind.
    for (const s of ["sonarr", "radarr", "seerr"]) {
      integration(c, s).webhook = { ...c.settings.webhooks[s], url: c.settings.webhooks[s].url ?? "" };
      delete c.settings.webhooks[s];
    }
    c.apps.find((a) => a.id === "nightly-backup").interval = 1440;
    c.apps.find((a) => a.id === "home-dns").dnsName = "home.example.com";
  },
  "3.8": (c) => {
    widget(c, "family").name = "Family";
    card(c, { id: "radarr-tile", type: "integration", integration: "radarr", visibility: "members" });
    c.settings.calendarPage = { holidays: "us" };
    c.settings.media = { enabled: true, who: "members", integrations: ["sonarr", "radarr", "jellyfin"] };
  },
  "3.9": (c) => {
    c.settings.timeFormat = "24h";
    c.settings.statusStyle = { boards: "pill", page: "bar" };
    Object.assign(c.settings.theme, { typography: TYPE, typographyLight: { ...TYPE, textSize: "small" }, icons: ICONS });
    Object.assign(c.themes[1], { fontLight: "nunito", headingFontLight: "lora", typography: TYPE, typographyLight: { headingCase: "smallcaps" }, density: "spacious", icons: ICONS });
    c.themes.push({ key: "press", name: "Letterpress", design: "press", designLight: "poster", scene: "vellum", sceneLight: "graph", dark: DARK, light: LIGHT });
    widget(c, "clock").seconds = true;
    widget(c, "clock").look = { fill: "none", border: "none", accent: "sky" };
    widget(c, "headerCard").seconds = true;
    Object.assign(widget(c, "weather"), { show: "hours", hours: 12, days: 7, look: { title: "large" } });
    Object.assign(widget(c, "status"), { title: "Uptime", view: "list", range: "d7", filter: { group: c.groups[1].id, apps: ["old-nas"] } });
    Object.assign(widget(c, "news"), { pictures: true, reading: "noPictures", look: { fill: "glass" } });
    Object.assign(widget(c, "zones"), { seconds: true, look: { fill: "solid", title: "small", accent: "amber" } });
    card(c, { id: "sky", type: "sky", title: "The sky", parts: ["sun", "moon"] });
    card(c, { id: "added-lately", type: "mediaAdded" }, { span: 24 });
    card(c, { id: "episodes", type: "mediaEpisodes" });
    card(c, { id: "films", type: "mediaFilms" });
    card(c, { id: "upcoming", type: "calendar", url: "https://calendar.example.com/school.ics", sources: ["holidays"] });
    const everything = board(c, "everything").layout;
    everything.areas = [{ id: "media", title: "Media" }, { id: "ahead", title: "The days ahead", collapsed: true }];
    for (const row of everything.sections) if (["added-lately", "episodes", "films"].includes(row.widget)) row.area = "media";
    for (const row of everything.sections) if (["weather", "sky"].includes(row.widget)) row.area = "ahead";
    everything.phone = [{ widget: "family" }, { widget: "chores" }, { widget: "links", hidden: true }];
    // An app with a check and no address of its own to open.
    c.apps.find((a) => a.id === "nightly-backup").url = "";
  },
  "3.10": (c) => {
    c.settings.weekStart = "monday";
    c.settings.openApps = "same-tab";
    c.settings.hideFromSearchEngines = true;
    c.settings.statusDefaultRange = "d7";
    c.settings.media.leaveOut = [{ integration: "jellyfin", library: "b7c1", name: "Trailers" }];
    c.auth = { ...c.auth, permissions: { everyone: ["counts"], members: ["counts", "calendarPage", "readingPage", "mediaPage"], groups: { family: "members", kids: ["readingPage"] } } };
    Object.assign(c.apps[0], { checkUrl: "http://127.0.0.1:39509/health", integration: "sonarr", figures: ["response", "upcoming"], figuresFor: "members" });
    integration(c, "sonarr").openUrl = "https://sonarr.example.com";
    Object.assign(integration(c, "seerr"), { alertOn: ["waiting"], alertOver: { waiting: 20 } });
    // The alerts services got in this release.
    const alerts = { sonarr: ["health", "stuck"], adguard: ["protection"], npm: ["certificate"], plex: ["update"], jellyfin: ["task"], unifi: ["internet"], proxmox: ["noBackup"], unraid: ["vm"], wud: ["update"] };
    for (const [type, alertOn] of Object.entries(alerts)) integration(c, type).alertOn = alertOn;
    widget(c, "server").parts = ["cpu", "memory"];
    widget(c, "chores").visibility = "members";
    widget(c, "server").visibility = "admin";
    widget(c, "sonarr-tile").view = "list";
    widget(c, "power").fields[0].format = "rate";
    widget(c, "jobs").list.format = "duration";
    card(c, { id: "attention", type: "attention", title: "Needs a look" });
    card(c, { id: "shopping", type: "todo", title: "Shopping" });
    card(c, { id: "house", type: "sensors", title: "House", integration: "homeassistant", entities: [{ id: "lock.front_door", name: "Front door" }, { id: "sensor.garden_temperature" }] });
  },
};

const number = (v) => v.split(".").slice(0, 2).map(Number);
export const upTo = (v, release) => {
  const [a, b] = [number(v), number(release)];
  return a[0] - b[0] || a[1] - b[1];
};

// The home a release is given: its sample, then every shape up to its own.
// `base` is where the sample services answer.
export function homeOf(release, sample, integrations, base) {
  const config = { ...structuredClone(sample), integrations };
  // The sample's apps open their projects' own sites, which are nobody's to
  // ask for a fixture's sake: they're the sample services' here, and up.
  config.apps = config.apps.map((a) => ({ ...a, url: `${base}/household/news.xml?${a.id}` }));
  for (const [since, shape] of Object.entries(SHAPES)) if (upTo(since, release) <= 0) shape(config);
  return config;
}
