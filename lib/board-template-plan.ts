// The cards a board template puts on a new board (#827), from what the site
// has: its integrations, its groups of apps, a calendar it already shows.
// Each card is a widget of its own, since a widget is shared by every board
// it's on. Nothing here is filled in with an example: a card with nothing to
// show yet waits in the editor, which says what it needs. Pure.
import { BOARD_TEMPLATE_IDS, type BoardTemplateId, type NoCalendar, type TemplateLook, type TemplateLooks } from "./board-templates";
import { isBlank } from "./board-rows";
import { isValidTimeZone } from "./datetime";
import type { LayoutSectionRow, PhoneRow } from "./layout";
import { MEDIA_CARD_TYPES, mediaCardAudiences } from "./media-access";
import { boardName, monitoredApps, newInstance, type AppItem, type BoardVisibility, type CardAudience, type Config, type InstanceOf, type Integration, type WidgetInstance } from "./schema";
import { SERVICE_IDS, SERVICE_META, integrationLabels, type MONITOR_GROUPS, type ServiceId } from "./services/ids";
import { STATUS_LISTED } from "./status";
import { cardShownTo } from "./visibility";
import { instanceLabels } from "./widgets/labels";

type Site = Pick<Config, "apps" | "boards" | "bookmarks" | "groups" | "integrations" | "settings" | "widgets">;
type Cluster = (typeof MONITOR_GROUPS)[number];
// `phone`: the cards a phone has first (#828), where the board's own order
// isn't one for a phone. The rest follow the board.
export type BoardPlan = { visibility: BoardVisibility; widgets: WidgetInstance[]; sections: LayoutSectionRow[]; phone?: PhoneRow[] };

// The most tiles a template makes: two rows of three. More are a press of
// Add widget away.
export const MAX_TEMPLATE_TILES = 6;

// How wide each of them is, so that every row is a full one: three, or two
// where that leaves a tile on its own (#1294: a space beside the last).
// `under`: how many have a place of their own first, under a card a third of
// the board wide.
function tileSpans(n: number, under = 0): number[] {
  const first = Array.from({ length: Math.min(n, under) }, () => 8);
  const rest = n - first.length;
  if (rest === 1) return [...first, 24];
  const halves = rest % 3 === 0 ? 0 : rest % 3 === 1 ? 4 : 2;
  return [...first, ...Array.from({ length: rest }, (_, i) => (i < rest - halves ? 8 : 12))];
}

// How many of the Lab's go under System stats, beside the list of apps, which
// is as long as there are apps (components/packGrid.ts seats them): by the
// usual sizes, in px, of a row of the list (36) and a tile with the gap under it
// (148), the first of which starts 176 lower than a list of none would end.
// Larger text or another gap can make it one out, which leaves the space there
// was before.
function tilesUnderStats(site: Site): number {
  if (!site.settings.statusChecks) return 0;
  const listed = Math.min(STATUS_LISTED, monitoredApps(site.apps).length);
  return Math.max(0, Math.ceil((listed * 36 - 176) / 148));
}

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
function sharedCalendar(site: Site): InstanceOf<"calendar"> | undefined {
  return shownToEveryone(site, "calendar").find((c) => c.url.trim() !== "" && c.username.trim() === "" && c.password === "");
}

// Why there's none, for the form to say: a template drew a calendar and said
// nothing, and the board then had one without an event (#1294).
function noCalendar(site: Site): NoCalendar {
  const addressed = (w: WidgetInstance): w is InstanceOf<"calendar"> => w.type === "calendar" && w.url.trim() !== "";
  const open = shownToEveryone(site, "calendar").find(addressed);
  const has = open ?? site.widgets.find(addressed);
  if (!has) return { why: "none" };
  const on = site.boards.find((b) => (!open || b.visibility === "public") && b.layout.sections.some((r) => r.widget === has.id && !r.hidden));
  return { why: open ? "signsIn" : "notForAll", ...(on ? { on: boardName(on) } : {}) };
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

// `newId` gives a widget of a type an id nothing has. `seenBy`: who sees the
// services' tiles on a board that isn't only for admins (#1294: each took a
// change of its own).
export function planBoard(template: BoardTemplateId, site: Site, newId: (type: WidgetInstance["type"]) => string, seenBy: CardAudience = "admin"): BoardPlan {
  const widgets: WidgetInstance[] = [];
  const sections: LayoutSectionRow[] = [];
  const add = <T extends WidgetInstance["type"]>(type: T, span: number, content: Partial<InstanceOf<T>> = {}) => {
    const w = { ...newInstance(type, newId(type)), ...content } as InstanceOf<T>;
    widgets.push(w);
    sections.push({ widget: w.id, span, hidden: false });
  };
  // With none set up yet, one tile waits in the editor to be given one.
  const tiles = (clusters: readonly Cluster[], visibility: CardAudience = "admin", under = 0) => {
    const list = tilesFor(site.integrations, clusters);
    const spans = tileSpans(list.length, under);
    list.forEach((i, at) => add("integration", spans[at], { integration: i.id, visibility }));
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
      tiles(MEDIA, seenBy);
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
      tiles(LAB, "admin", tilesUnderStats(site));
      apps(LAB);
      break;
    case "family": {
      // The clock lands under the weather, beside the taller calendar.
      add("weather", 8, { show: "days" });
      add("calendar", 16, { url: sharedCalendar(site)?.url ?? "" });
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
      add("calendar", 16, { url: sharedCalendar(site)?.url ?? "" });
      add("status", 8);
      add("bookmarks", 24, { title: "Links" });
      break;
  }
  // On a phone the calendar came between the weather and the time (#1294).
  const first = template === "family" ? (["weather", "clock"] as const).flatMap((type) => widgets.filter((w) => w.type === type)) : [];
  return {
    visibility: template === "lab" ? "private" : "public",
    widgets,
    sections,
    ...(first.length > 0 ? { phone: first.map((w) => ({ widget: w.id })) } : {}),
  };
}

// Each template as it would be made now, for the forms that offer them.
export function templateLooks(site: Site): TemplateLooks {
  const services = integrationLabels(site.integrations);
  const calendar = sharedCalendar(site);
  const from = calendar && site.boards.find((b) => b.visibility === "public" && b.layout.sections.some((r) => r.widget === calendar.id && !r.hidden));
  const look = (template: BoardTemplateId): TemplateLook => {
    let n = 0;
    const { visibility, widgets, sections } = planBoard(template, site, (type) => `${type}-${n++}`);
    const names = instanceLabels(widgets, services);
    const tiles = widgets.filter((w) => w.type === "integration" && w.integration !== "").length;
    const waiting = new Set(widgets.filter((w) => isBlank(w, site.apps, site.bookmarks)).map((w) => w.id));
    return {
      cards: sections.map((r) => ({ name: names[r.widget], span: r.span, ...(waiting.has(r.widget) ? { waits: true as const } : {}) })),
      ...(widgets.some((w) => w.type === "calendar") ? (from ? { calendarOn: boardName(from) } : { noCalendar: noCalendar(site) }) : {}),
      ...(visibility === "public" && tiles > 0 ? { tiles } : {}),
    };
  };
  return Object.fromEntries(BOARD_TEMPLATE_IDS.map((t) => [t, look(t)])) as TemplateLooks;
}
