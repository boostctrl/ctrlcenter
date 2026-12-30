// The cards a board template puts on a new board (#827), from what the site
// has: its integrations, its groups of apps, a calendar it already shows.
// Each card is a widget of its own, since a widget is shared by every board
// it's on. Nothing here is filled in with an example: a card with nothing to
// show yet waits in the editor, which says what it needs. Pure.
import type { BoardTemplateId } from "./board-templates";
import { isValidTimeZone } from "./datetime";
import type { LayoutSectionRow } from "./layout";
import { MEDIA_CARD_TYPES, mediaCardAudiences } from "./media-access";
import { newInstance, type AppItem, type BoardVisibility, type Config, type InstanceOf, type Integration, type WidgetInstance } from "./schema";
import { SERVICE_IDS, SERVICE_META, type MONITOR_GROUPS, type ServiceId } from "./services/ids";
import { cardShownTo } from "./visibility";

type Site = Pick<Config, "apps" | "boards" | "groups" | "integrations" | "settings" | "widgets">;
type Cluster = (typeof MONITOR_GROUPS)[number];
export type BoardPlan = { visibility: BoardVisibility; widgets: WidgetInstance[]; sections: LayoutSectionRow[] };

// The most tiles a template makes: two rows of three. More are a press of
// Add widget away.
export const MAX_TEMPLATE_TILES = 6;

// And the most cards of apps on a family's.
const MAX_FAMILY_GROUPS = 4;

const MEDIA: readonly Cluster[] = ["Media", "Downloads"];
const LAB: readonly Cluster[] = ["Storage & Containers", "Network", "Smart home"];

// The integrations of some clusters that are on and set up, a cluster at a
// time so that no one of them takes every place, and one of each kind before
// a second Sonarr. Tautulli shows what Plex does, so it's after the rest.
function tilesFor(integrations: readonly Integration[], clusters: readonly Cluster[]): Integration[] {
  const ready = integrations.filter((i) => i.enabled && i.url.trim() !== "");
  const last = (i: Integration) => (ready.find((x) => x.type === i.type) !== i ? 2 : i.type === "tautulli" && ready.some((x) => x.type === "plex") ? 1 : 0);
  const queues = clusters.map((c) =>
    ready.filter((i) => SERVICE_META[i.type].group === c).sort((a, b) => last(a) - last(b) || SERVICE_IDS.indexOf(a.type) - SERVICE_IDS.indexOf(b.type))
  );
  const picked = new Set<Integration>();
  while (picked.size < MAX_TEMPLATE_TILES && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && picked.size < MAX_TEMPLATE_TILES) picked.add(next);
    }
  }
  // As they're clustered on the Monitor, not as they were dealt.
  return clusters.flatMap((c) => [...picked].filter((i) => SERVICE_META[i.type].group === c));
}

// The kind of service an app is, by its icon or its name.
function serviceOfApp(app: Pick<AppItem, "name" | "icon">): ServiceId | undefined {
  const name = app.name.trim().toLowerCase();
  const icon = (app.icon ?? "").trim().toLowerCase();
  return SERVICE_IDS.find((id) => {
    const m = SERVICE_META[id];
    return name === id || name === m.label.toLowerCase() || (m.icon !== "" && icon === m.icon) || m.images.includes(name);
  });
}

const isOf = (a: AppItem, clusters: readonly Cluster[]) => {
  const s = serviceOfApp(a);
  return s !== undefined && clusters.includes(SERVICE_META[s].group);
};

// The groups for a family: all but those half or more of whose apps are the
// lab's. Null when that leaves nothing out, or nothing in.
function homeGroups(site: Site): string[] | null {
  const groups = site.groups.map((g) => ({ id: g.id, apps: site.apps.filter((a) => a.group === g.id) })).filter((g) => g.apps.length > 0);
  const keep = groups.filter((g) => g.apps.filter((a) => isOf(a, LAB)).length * 2 < g.apps.length);
  return keep.length === 0 || keep.length === groups.length ? null : keep.map((g) => g.id);
}

// The group, else the tag, that holds the apps of some clusters: the one
// with the most of them, when they're at least half of what's in it. Null
// when the apps aren't sorted that way.
function appsFilter(site: Site, clusters: readonly Cluster[]): InstanceOf<"apps">["filter"] | null {
  const fits = (a: AppItem) => isOf(a, clusters);
  const best = (names: readonly string[], holds: (a: AppItem, name: string) => boolean) =>
    names
      .map((name) => {
        const apps = site.apps.filter((a) => holds(a, name));
        return { name, all: apps.length, fit: apps.filter(fits).length };
      })
      .filter((g) => g.fit > 0 && g.fit * 2 >= g.all)
      .sort((a, b) => b.fit - a.fit)[0]?.name;
  const group = best(site.groups.map((g) => g.id), (a, id) => a.group === id);
  if (group) return { group, tag: "", private: "any" };
  const tag = best([...new Set(site.apps.flatMap((a) => a.tags ?? []))], (a, t) => (a.tags ?? []).includes(t));
  return tag ? { group: "", tag, private: "any" } : null;
}

// The widgets of a type on a board open to everyone, and set for everyone
// (#1235). What one of them shows, everyone sees already, so a card on another
// such board may show it too.
function shownToEveryone<T extends WidgetInstance["type"]>(site: Site, type: T): InstanceOf<T>[] {
  const ids = new Set(site.boards.filter((b) => b.visibility === "public").flatMap((b) => b.layout.sections.filter((r) => !r.hidden).map((r) => r.widget)));
  return site.widgets.filter((w): w is InstanceOf<T> => w.type === type && ids.has(w.id) && cardShownTo(w, "visitor"));
}

// The address of a calendar everyone sees already, for a board open to
// everyone. One that signs in isn't copied: its password would be kept twice,
// or is the environment's, which is one calendar's alone (ENV_CALENDAR_ID).
function sharedCalendar(site: Site): string {
  return shownToEveryone(site, "calendar").find((c) => c.url.trim() !== "" && c.username.trim() === "" && c.password === "")?.url ?? "";
}

// The clocks everyone sees already, else three to change, the site's own
// zone first.
const OFFICES = [
  { label: "New York", timeZone: "America/New_York" },
  { label: "London", timeZone: "Europe/London" },
  { label: "Tokyo", timeZone: "Asia/Tokyo" },
];
function officeClocks(site: Site): { label: string; timeZone: string }[] {
  const has = shownToEveryone(site, "worldClocks").find((w) => w.items.some((i) => isValidTimeZone(i.timeZone.trim())));
  if (has) return has.items.map((i) => ({ ...i }));
  const zone = site.settings.timezone;
  if (zone === "UTC" || !isValidTimeZone(zone)) return OFFICES;
  const own = OFFICES.find((o) => o.timeZone === zone) ?? { label: zone.split("/").pop()!.replace(/_/g, " "), timeZone: zone };
  return [own, ...OFFICES.filter((o) => o.timeZone !== zone)].slice(0, 3);
}

// `newId` gives a widget of a type an id nothing has.
export function planBoard(template: BoardTemplateId, site: Site, newId: (type: WidgetInstance["type"]) => string): BoardPlan {
  const widgets: WidgetInstance[] = [];
  const sections: LayoutSectionRow[] = [];
  const add = <T extends WidgetInstance["type"]>(type: T, span: number, content: Partial<InstanceOf<T>> = {}) => {
    const w = { ...newInstance(type, newId(type)), ...content } as InstanceOf<T>;
    widgets.push(w);
    sections.push({ widget: w.id, span, hidden: false });
  };
  // With none set up yet, one tile waits in the editor to be given one.
  const tiles = (clusters: readonly Cluster[]) => {
    const list = tilesFor(site.integrations, clusters);
    const span = list.length === 2 || list.length === 4 ? 12 : 8;
    for (const i of list) add("integration", span, { integration: i.id });
    if (list.length === 0) add("integration", 8);
  };
  // A card of one group is headed by it, as the home page's are.
  const groupTitle = (id: string) => site.groups.find((g) => g.id === id)?.name ?? "";
  const apps = (clusters: readonly Cluster[]) => {
    const filter = appsFilter(site, clusters);
    if (filter) add("apps", 24, { filter, title: groupTitle(filter.group) });
  };

  switch (template) {
    case "empty":
      break;
    case "media": {
      tiles(MEDIA);
      const cards = mediaCardAudiences(site.settings.media, site.integrations);
      const fed = MEDIA_CARD_TYPES.filter((t) => cards[t] !== "off" && cards[t] !== "unfed");
      // What's new across the board; what's coming beside each other.
      const coming = fed.filter((t) => t !== "mediaAdded");
      for (const type of fed) add(type, type !== "mediaAdded" && coming.length === 2 ? 12 : 24);
      apps(MEDIA);
      break;
    }
    case "lab":
      add("status", 16, { view: "list" });
      add("systemStats", 8);
      tiles(LAB);
      apps(LAB);
      break;
    case "family": {
      // The clock lands under the weather, beside the taller calendar.
      add("weather", 8, { show: "days" });
      add("calendar", 16, { url: sharedCalendar(site) });
      add("clock", 8, { seconds: false });
      add("notes", 24, { title: "Family notes" });
      add("favorites", 24);
      const groups = homeGroups(site);
      if (groups) for (const id of groups.slice(0, MAX_FAMILY_GROUPS)) add("apps", 24, { filter: { group: id, tag: "", private: "any" }, title: groupTitle(id) });
      else add("apps", 24);
      break;
    }
    case "office":
      add("notes", 16, { title: "Announcements" });
      add("worldClocks", 8, { title: "Our offices", items: officeClocks(site) });
      add("calendar", 16, { url: sharedCalendar(site) });
      add("status", 8);
      add("bookmarks", 24, { title: "Links" });
      break;
  }
  return { visibility: template === "lab" ? "private" : "public", widgets, sections };
}
