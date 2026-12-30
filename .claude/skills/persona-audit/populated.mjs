// The populated instance's configuration: a home lab in use, for the persona
// audits, the try-outs and `npm run look`. It starts from the README
// screenshots' configuration and adds what a household has on its boards.
//
// Every kind of widget is on show in it (#848): what isn't here is never
// looked at before it ships. lib/sample-home.test.ts holds it to that.
import fs from "node:fs";
import path from "node:path";
import * as YAML from "js-yaml";
import { fakeIntegrations, fakeSources } from "../../../scripts/fake-services.mjs";

const SAMPLE = path.resolve(import.meta.dirname, "..", "..", "..", "scripts", "screenshots.yaml");
// The date some days from now in Chicago, the sample site's zone.
const day = (offset) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(Date.now() + offset * 86_400_000);

// What's on the sample's to-do list (#1438), by its card's id, as it's kept in
// `todo/` beside the config.
export const POPULATED_LISTS = {
  shopping: [
    { id: "s1", text: "Milk", done: true },
    { id: "s2", text: "Eggs, a dozen", done: false },
    { id: "s3", text: "Birthday candles, and a card for Grandma that says something kinder than last year's", done: false },
    { id: "s4", text: "AA batteries", done: true },
    { id: "s5", text: "Dishwasher salt", done: false },
  ],
};

// Its ten earlier versions (#1413), as they're kept in `config-copies/` beside
// it: how many hours ago, what each was kept before, and how much of the setup
// wasn't as it is now yet, more the older one is. One was cut short.
const EARLIER = [
  [2, "save", (c) => void (c.apps = c.apps.filter((a) => a.id !== "old-nas"))],
  [5, "save", (c) => Object.assign(c.integrations.find((i) => i.id === "sonarr-4k"), { name: "Sonarr UHD", apiKey: c.integrations.find((i) => i.password).password })],
  [27, "restore", (c) => void (c.settings.weekStart = "monday")],
  [30, "save", (c) => Object.assign(c.apps.find((a) => a.id === "jellyfin"), { name: "Jellyfin (new)" })],
  [54, "save", null],
  [76, "import", (c) => c.bookmarks.push({ id: "old-wiki", name: "The old wiki", url: "https://wiki.example.com", group: c.bookmarks[0].group })],
  [125, "save", (c) => void (c.widgets.find((w) => w.id === "attention").visibility = "public")],
  [200, "save", (c) => Object.assign(c.boards.find((b) => b.id === "server-room"), { visibility: "public" })],
  [290, "save", (c) => void c.apps.reverse()],
  [470, "upgrade", (c) => void (c.apps = c.apps.slice(0, 9))],
];
export function populatedCopies(config) {
  const was = structuredClone(config);
  return Object.fromEntries(
    EARLIER.map(([hours, before, differ]) => {
      differ?.(was);
      const text = YAML.dump(was);
      const name = `${new Date(Date.now() - hours * 3_600_000).toISOString().replace(/[:.]/g, "-")}.before-${before}.yaml`;
      return [name, differ ? text : `${text.slice(0, 4000)}\n  - {`];
    })
  );
}

// `base`: where the sample services answer.
export function populatedConfig(base) {
  const config = YAML.load(fs.readFileSync(SAMPLE, "utf8"));
  const sources = fakeSources(base);
  // The boards the household sees carry the household's notes and dates
  // (#819: "Rotate the backup drive", "Domain renewal" and "Server
  // maintenance" sat on the home page and the kitchen wall, beside the
  // calendar's Upcoming). The admin's chores are on a board of theirs.
  const thisWeek = config.widgets.find((w) => w.id === "this-week");
  const chores = thisWeek?.content ?? "";
  if (thisWeek)
    thisWeek.content = ["- Bins out on **Wednesday** night", "- Swimming kit for Friday's lesson", "- The spare room ready for Grandma by Tuesday"].join("\n");
  const countdown = config.widgets.find((w) => w.id === "countdown");
  if (countdown) {
    countdown.title = "Days to go";
    countdown.items = [
      { label: "School holidays", date: day(5) },
      { label: "Family trip", date: day(21) },
    ];
  }
  // Two of a kind, as a heavy *arr user runs them: a 4K Sonarr beside the HD
  // one, answered by the same sample service.
  const integrations = fakeIntegrations(base);
  const sonarr = integrations.find((i) => i.type === "sonarr");
  config.integrations = [...integrations, { ...sonarr, id: "sonarr-4k", name: "Sonarr 4K" }];
  // The household's Media page (#840), open to everyone, as a household
  // that never signs in would want it: fed by both media servers and the
  // HD Sonarr and Radarr.
  config.settings.media = { enabled: true, who: "everyone", integrations: ["plex", "jellyfin", "sonarr", "radarr"] };
  // The calendar page (#839) with what it can show beside the family's
  // calendar: the country's holidays, and maintenance later this week.
  config.settings.calendarPage = { holidays: "us" };
  const soon = new Date(Date.now() + 3 * 86_400_000);
  soon.setUTCHours(3, 0, 0, 0);
  config.settings.statusAnnouncements = [
    ...(config.settings.statusAnnouncements ?? []),
    {
      id: "router-swap",
      title: "Router swap",
      body: "The Wi-Fi is **down** for about an hour while the new router goes in.",
      kind: "maintenance",
      startsAt: soon.toISOString(),
      endsAt: new Date(soon.getTime() + 3_600_000).toISOString(),
      apps: [],
    },
  ];
  // Something that is always down, wherever this runs: the sample apps
  // point at public sites, which are up from a networked machine. Its icon
  // reads at a row's size: Synology's is its wordmark (#1074).
  config.apps.push({
    id: "old-nas",
    name: "Old NAS",
    subtitle: "Backups",
    url: "http://127.0.0.1:9",
    icon: "openmediavault",
    group: "infrastructure",
  });

  // Figures on some apps' cards (#1231), beside cards with none: for
  // everyone, for members and for the admin, a kind's own few and picked
  // ones, a long name, and one with only its check's time.
  const figures = {
    jellyfin: { integration: "jellyfin", figuresFor: "public" },
    immich: { integration: "immich", figuresFor: "public" },
    seerr: { integration: "seerr", figuresFor: "members" },
    sonarr: { integration: "sonarr", figuresFor: "public" },
    radarr: { integration: "radarr", figuresFor: "members", figures: ["upcoming", "imported", "warnings", "response"] },
    proxmox: { integration: "proxmox", figures: ["guests", "cpu", "memory", "response"] },
    portainer: { integration: "portainer", figuresFor: "members" },
    "home-assistant": { integration: "homeassistant", figuresFor: "members" },
    "pi-hole": { integration: "pihole", figuresFor: "public" },
    nextcloud: { figures: ["response"], figuresFor: "members" },
  };
  for (const app of config.apps) Object.assign(app, figures[app.id]);

  // The admin's own, for their board alone.
  const admins = [
    { id: "server-notes", type: "notes", title: "Server chores", content: chores },
    {
      id: "server-dates",
      type: "countdown",
      title: "Server dates",
      items: [
        { label: "Domain renewal", date: day(7) },
        { label: "Server maintenance", date: day(14) },
      ],
    },
    // The rest of the lists (#1232), at different widths.
    { id: "nodes", type: "integration", integration: "proxmox", view: "list" },
    { id: "disks", type: "integration", integration: "unraid", view: "list" },
    { id: "boxes", type: "integration", integration: "docker", view: "list" },
    { id: "boxes-elsewhere", type: "integration", integration: "portainer", view: "list" },
    { id: "episodes-ahead", type: "integration", integration: "sonarr", view: "list" },
  ];

  // The widgets the screenshots do without.
  config.widgets.push(
    // Each with a look of its own (#831): a clock on the backdrop itself, and
    // a server in a color of its own.
    { id: "clock", type: "clock", look: { fill: "none", border: "none", accent: "sky" } },
    { id: "weather", type: "weather", show: "days" },
    // Wide on the board below: the hours and the days side by side (#1226).
    { id: "forecast", type: "weather", show: "hours", hours: 12, days: 7 },
    // A list to share (#1438), on the kitchen's tablet too: what's on it is
    // POPULATED_LISTS.
    { id: "shopping", type: "todo", title: "Shopping" },
    // The sky and the next holidays (#1229), on the kitchen's tablet too.
    { id: "sky", type: "sky" },
    { id: "status", type: "status" },
    // Half the board wide below, with each app's history (#1227).
    { id: "uptime", type: "status", title: "Uptime", view: "list", range: "d7" },
    // What's down or worth a look (#1230), in a member's words for Sam.
    { id: "attention", type: "attention", visibility: "members" },
    // What's picked from Home Assistant (#1233), for Sam as well: one with a
    // long name, and one that isn't answering.
    {
      id: "house",
      type: "sensors",
      title: "Around the house",
      visibility: "members",
      integration: "homeassistant",
      entities: [
        { id: "lock.front_door" },
        { id: "binary_sensor.back_door" },
        { id: "sensor.outside_temperature", name: "Outside" },
        { id: "sensor.living_room_temperature" },
        { id: "sensor.bathroom_humidity" },
        { id: "binary_sensor.laundry_leak" },
        { id: "climate.living_room" },
        { id: "sensor.hallway_motion_battery" },
        { id: "sensor.next_bin_day" },
        { id: "sensor.upstairs_bathroom_extractor_fan_humidity" },
      ],
    },
    { id: "family", type: "calendar", url: sources.calendar.ordinary },
    { id: "news", type: "feed", title: "Local news", urls: [sources.news.ordinary], pictures: true },
    { id: "server", type: "systemStats", title: "This server", parts: ["cpu", "load", "temperature", "memory", "disks", "network", "uptime"], look: { accent: "emerald", title: "large" } },
    { id: "sonarr-tile", type: "integration", integration: "sonarr", visibility: "public" },
    // Lighter ones, with their day's line (#1441): for everyone, and with a
    // problem to count for anyone signed in.
    { id: "pihole-tile", type: "integration", integration: "pihole", visibility: "public" },
    { id: "sabnzbd-tile", type: "integration", integration: "sabnzbd", visibility: "members" },
    // What's playing, for anyone signed in (#1165).
    { id: "plex-tile", type: "integration", integration: "plex", visibility: "members" },
    // Lists (#1232): what's playing for anyone signed in, and what's coming,
    // which only the admin gets as one: everyone else gets its tile.
    { id: "now-playing", type: "integration", integration: "jellyfin", visibility: "members", view: "list" },
    { id: "coming-up", type: "integration", integration: "radarr", visibility: "public", view: "list" },
    {
      id: "power",
      type: "api",
      title: "Power",
      url: sources.json,
      fields: [{ label: "Now", path: "$.watts", unit: "W" }],
      visibility: "public",
    },
    // Values that say what they are (#1416).
    {
      id: "backup",
      type: "api",
      title: "Backup",
      url: sources.backup,
      display: "kv",
      fields: [
        { label: "Kept", path: "$.size", format: "bytes" },
        { label: "Last run", path: "$.last", format: "since" },
        { label: "It took", path: "$.took", format: "duration" },
        { label: "Next", path: "$.next", format: "date" },
      ],
      visibility: "public",
    },
    // Another page in a frame (#1439), and one that refuses to be in it.
    { id: "solar", type: "embed", title: "Solar panels", url: sources.page, allow: ["scripts"] },
    { id: "router", type: "embed", title: "The router", url: sources.pageRefuses, allow: ["scripts", "storage"] },
    // The Media page's rows (#1202), for everyone, as the page is.
    { id: "added-lately", type: "mediaAdded" },
    { id: "episodes", type: "mediaEpisodes" },
    { id: "films", type: "mediaFilms" }
  );
  // The home board, with the calendar and the news a household keeps there.
  const rows = config.boards[0].layout.sections;
  rows.splice(rows.findIndex((r) => r.widget === "favorites") + 1, 0, { widget: "family", span: 12 }, { widget: "news", span: 12 });
  // One of everything, with two sections (#829): one open, and one that
  // starts closed, of kinds that are on show elsewhere.
  const areas = [
    { id: "media", title: "Media" },
    { id: "ahead", title: "The days ahead", collapsed: true },
  ];
  const areaOf = { "added-lately": "media", episodes: "media", films: "media", "plex-tile": "media", "sonarr-tile": "media", "now-playing": "media", "coming-up": "media", forecast: "ahead", sky: "ahead" };
  config.boards.push(
    // A wall tablet's board, opened with ?kiosk as its ambient view.
    {
      id: "kitchen",
      name: "Kitchen",
      visibility: "public",
      kiosk: "ambient",
      layout: {
        sections: ["headerCard", "family", "news", "this-week", "shopping", "sky", "countdown", "clocks", "favorites"].map((widget) => ({ widget, span: 8 })),
      },
    },
    // One of everything, and a phone's own order of it (#828): the lists a
    // phone is opened for first, and not the bookmarks.
    {
      id: "everything",
      name: "Everything",
      visibility: "public",
      layout: {
        sections: config.widgets.map((w) => ({
          widget: w.id,
          span: w.type === "mediaAdded" || w.id === "forecast" ? 24 : w.id === "uptime" ? 12 : 8,
          ...(areaOf[w.id] ? { area: areaOf[w.id] } : {}),
        })),
        areas,
        phone: [{ widget: "greeting" }, { widget: "family" }, { widget: "this-week" }, { widget: "bookmarks", hidden: true }],
      },
    },
    // The admin's chores and dates, on a board only they open.
    {
      id: "server-room",
      name: "Server room",
      visibility: "private",
      layout: { sections: admins.map((w) => ({ widget: w.id, span: w.id === "disks" ? 24 : w.view === "list" && w.id !== "nodes" ? 8 : 12 })) },
    }
  );
  config.widgets.push(...admins);
  // A board for Sam alone, the member, with release notes on it (#841):
  // the reading page reads both feeds for the admin and Sam, the news alone
  // for a visitor. Last, after the admin's "server-room".
  config.widgets.push({ id: "releases", type: "feed", title: "Release notes", urls: [sources.releases], summaries: true });
  config.boards.push({
    id: "lab",
    name: "Lab",
    visibility: "private",
    audience: { users: ["sam"] },
    layout: { sections: [{ widget: "releases", span: 12 }, { widget: "server", span: 12 }] },
  });
  return config;
}
