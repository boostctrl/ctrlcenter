// What more people would see after going back to an earlier version of the
// config (#1413), and who. Each kind of viewer is asked for: someone not
// signed in, a member, one of each group, and each account something names.
// What they get, now and then, is what the pages would give them, by the
// pages' own rules (lib/theirs.ts, lib/nav.ts, lib/my-board.ts); whatever
// they'd get and don't now is said. Pure.
import { accountGroups } from "../account-groups";
import { accountNames, accountsOf } from "../accounts";
import { andList } from "../format";
import { feedsMedia } from "../media-access";
import { myBoardSections, shownOn } from "../my-board";
import { navPages, readingFeeds } from "../nav";
import { accessOf } from "../permissions";
import { boardApps, boardName, monitoredApps, type Config } from "../schema";
import { integrationLabels } from "../services/ids";
import { visibleAnnouncements } from "../status-announcements";
import { theirsOf } from "../theirs";
import { visibleTo, type Viewing } from "../visibility";
import { cardFigures } from "../widgets/card-figures";
import { instanceLabels } from "../widgets/labels";

// Things of one kind the same people would see, by name, and who they are:
// "everyone", "all members", or the groups and accounts.
export type MoreSeen = { what: string; for: string; names: string[] };

// The kinds, in the order they're said.
const KINDS = ["Boards", "Cards", "What was on cards", "Apps", "App figures", "Status checks", "Bookmarks", "Pages", "Announcements"] as const;

// One thing someone gets. `id`: what it's said as, which several can share.
// `on`: the boards, app or page it's on. `part`: which part of that it is.
// `from`: the integration that gives it.
type Thing = { what: (typeof KINDS)[number]; id: string; name: string; on: string[]; part?: string; from?: string };

// What a card is about, piece by piece, where that's typed or picked for it:
// a note put back to what it said shows that to whoever opens its board today.
function heldBy(w: Config["widgets"][number]): string[] {
  switch (w.type) {
    case "notes":
      return [w.content.trim()];
    case "countdown":
      return w.items.map((i) => `${i.label} ${i.date}`);
    case "calendar":
      return [w.url, ...w.sources];
    case "feed":
      return w.urls;
    case "embed":
      return [w.url];
    case "systemStats":
      return [...w.parts, ...w.disks.map((d) => d.path)];
    case "integration":
      return [`${w.integration} ${w.view}`];
    case "sensors":
      return w.entities.map((e) => `${w.integration} ${e.id}`);
    case "api":
      // What its display shows of the answer.
      return [w.url, w.body, ...(w.display === "list" ? [w.list.path, `label ${w.list.label}`, `value ${w.list.value}`] : w.display === "kv" ? w.fields.map((f) => f.path) : [w.fields[0]?.path ?? "$"])];
    default:
      return [];
  }
}

type Library = Config["settings"]["media"]["leaveOut"][number];
const libraryKey = (l: Library) => `${l.integration}/${l.library}`;

// All that a viewer gets of this config. `libraries`: the ones left out of the
// Media page now or then.
function givenTo(config: Config, viewer: Viewing | null, libraries: readonly Library[], at: number): Map<string, Thing> {
  const out = new Map<string, Thing>();
  const add = (key: string, thing: Omit<Thing, "on">, ...on: string[]) => {
    const had = out.get(key);
    if (had) had.on.push(...on);
    else out.set(key, { ...thing, on });
  };
  const { settings } = config;
  const access = accessOf(config, viewer);
  const theirs = theirsOf(config, viewer, access);
  const site = { ...theirs, settings: { ...settings, media: theirs.media } };
  const cards = instanceLabels(config.widgets, integrationLabels(config.integrations));
  const byId = new Map(config.widgets.map((w) => [w.id, w]));
  // One that's off, or gone, has nothing to show on a card.
  const on = new Set(config.integrations.filter((i) => i.enabled && i.url.trim() !== "").map((i) => i.id));
  const holds = (w: Config["widgets"][number]) => (("integration" in w && !on.has(w.integration)) ? [] : heldBy(w).filter(Boolean));
  const card = (id: string, ...on: string[]) => {
    const key = `card ${id}`;
    add(key, { what: "Cards", id: key, name: cards[id] }, ...on);
    const w = byId.get(id);
    for (const piece of w ? holds(w) : []) add(`${key} ${piece}`, { what: "What was on cards", id: key, name: cards[id] }, key, ...on);
  };

  for (const b of visibleTo(theirs.boards, viewer)) {
    const key = `board ${b.id}`;
    add(key, { what: "Boards", id: key, name: boardName(b) });
    for (const w of shownOn(b, theirs, theirs.apps, access)) card(w.id, key);
  }
  // My board has the greeting and the favorites wherever they are.
  if (viewer) for (const row of myBoardSections(theirs.widgets, [], [])) card(row.widget);

  for (const a of theirs.apps) {
    const key = `app ${a.id}`;
    const opens = boardApps([a]).length > 0;
    const checked = settings.statusChecks && monitoredApps([a]).length > 0;
    if (opens || checked) add(key, { what: "Apps", id: key, name: a.name });
    // Taken off the boards since, its card and address are new to them, though
    // its check isn't.
    if (opens) add(`opens ${a.id}`, { what: "Apps", id: key, name: a.name });
    if (checked) add(`check ${a.id}`, { what: "Status checks", id: key, name: a.name }, key, "page status");
    const of = config.integrations.find((i) => i.id === a.integration);
    const figures = opens ? cardFigures(a, of, access, settings.statusChecks).filter((f) => f.key === "response" || on.has(a.integration!)) : [];
    for (const f of figures) add(`figure ${a.id} ${f.key}`, { what: "App figures", id: key, name: a.name }, `opens ${a.id}`);
  }
  for (const b of theirs.bookmarks) add(`bookmark ${b.id}`, { what: "Bookmarks", id: `bookmark ${b.id}`, name: b.name });

  const pages = navPages(site, viewer, access);
  const page = (id: string, name: string) => ({ what: "Pages", id: `page ${id}`, name }) as const;
  if (pages.status) add("page status", page("status", "Status"));
  if (pages.weather) add("page weather", page("weather", "Weather"));
  if (pages.reading) add("page reading", page("reading", "Reading"), ...readingFeeds(site, viewer).map((w) => `card ${w.id}`));
  if (pages.media) {
    const feeds = new Set(config.integrations.filter((i) => feedsMedia(settings.media, i)).map((i) => i.id));
    for (const id of feeds) add(`media ${id}`, { ...page("media", "Media"), from: id });
    const left = new Set(settings.media.leaveOut.map(libraryKey));
    for (const l of libraries) if (feeds.has(l.integration) && !left.has(libraryKey(l))) add(`library ${libraryKey(l)}`, { ...page("media", "Media"), part: l.name || l.library });
  }

  const { announcement } = settings;
  const said = (id: string, name: string) => add(`said ${id}`, { what: "Announcements", id: `said ${id}`, name });
  if (announcement.enabled && announcement.message.trim() !== "") said(announcement.message, "Site banner");
  for (const { announcement: a } of visibleAnnouncements(settings.statusAnnouncements, at)) said(`${a.id} ${a.title} ${a.body}`, a.title || a.id);
  return out;
}

// Who to ask for, the widest first, and what each is called. An account in one
// group or none gets what those do, unless something names it.
type Asked = { viewer: Viewing | null; called: string; wide?: true; groups?: readonly string[] };
const theGroup = (g: string) => `the group ${g}`;
const MEMBERS = "all members";
const VISITORS = "visitors";
function viewers(now: Config, other: Config): Asked[] {
  const as = (id: string, groups: readonly string[]): Viewing => ({ account: { id, groups }, isAdmin: false });
  const names = accountNames(accountsOf(now.auth));
  const named = new Set([now, other].flatMap((c) => [...c.boards, ...c.apps, ...c.bookmarks].flatMap((i) => i.audience?.users ?? [])));
  return [
    { viewer: null, called: "everyone", wide: true },
    { viewer: as("", []), called: MEMBERS, wide: true },
    ...accountGroups(now).map((g) => ({ viewer: as("", [g]), called: theGroup(g) })),
    ...accountsOf(now.auth)
      .filter((u) => u.role !== "admin" && (named.has(u.id) || u.groups.length > 1))
      .map((u) => ({ viewer: as(u.id, u.groups), called: names.get(u.id)!, groups: u.groups.map(theGroup) })),
  ];
}

// `hereAlone`: of what's on the site already, as an import can bring a whole
// one, and the accounts and groups it's for.
export function moreSeen(now: Config, next: Config, at = Date.now(), hereAlone = false): MoreSeen[] {
  return gained(now, next, hereAlone ? viewers(next, now) : viewers(now, next), at, hereAlone ? { only: "here" } : {});
}

// What an import brings that isn't here, and whom it's for.
export function newlySeen(now: Config, next: Config, at = Date.now()): MoreSeen[] {
  return gained(now, next, viewers(next, now), at, { only: "new", kinds: ["Boards", "Cards", "Apps", "Bookmarks"] });
}

// What's on the site before and after, and fewer people would see: what they'd
// get by going the other way. What a card says, or its figures, can be
// another's with the same card there. Who keeps it is said too: all members
// may lose what a group still has, or a group what one of its own does.
export function fewerSeen(now: Config, next: Config, at = Date.now()): MoreSeen[] {
  const asked = viewers(next, now).map((a) => (a.viewer ? a : { ...a, called: VISITORS, wide: undefined }));
  return gained(next, now, asked, at, { only: "here", losing: true, kinds: ["Boards", "Cards", "Apps", "Bookmarks", "Pages"] }).map((m) => ({ ...m, for: m.for.replace(`${VISITORS} and ${MEMBERS}`, "everyone") }));
}

// What a config lists by id. The pages and the announcements aren't among them.
const LISTED = /^(board|card|app|bookmark) /;
const idsOf = (c: Config) => new Set([...c.boards.map((b) => `board ${b.id}`), ...c.widgets.map((w) => `card ${w.id}`), ...c.apps.map((a) => `app ${a.id}`), ...c.bookmarks.map((b) => `bookmark ${b.id}`)]);

// What each of `asked` gets of `next` and doesn't of `now`. `only`: of what
// `now` lists, or of what it doesn't. `losing`: asked backwards, for what's
// lost, and who of them isn't losing it.
type Only = { only?: "here" | "new"; losing?: boolean; kinds?: readonly Thing["what"][] };
function gained(now: Config, next: Config, asked: readonly Asked[], at: number, { only, losing, kinds = KINDS }: Only): MoreSeen[] {
  const libraries = [...now.settings.media.leaveOut, ...next.settings.media.leaveOut];
  // Today's boards and apps as if each were open to anyone: what is on them.
  const opened: Config = { ...now, boards: now.boards.map((b) => ({ ...b, visibility: "public" })), apps: now.apps.map((a) => ({ ...a, private: false })) };
  const here = idsOf(now);
  const services = new Set(now.integrations.map((i) => i.id));
  const apart = (id: string) => only === undefined || (only === "new") === (LISTED.test(id) && !here.has(id));
  // `lost`: what of it each loses, by what they're called. `but`: who has all
  // that already, of those who'd be counted among them.
  const found = new Map<string, { what: Thing["what"]; name: string; parts: Set<string>; whole?: boolean; wide?: boolean; who: string[]; lost: Map<string, string[]>; but: string[] }>();
  for (const { viewer, called, wide, groups = [] } of asked) {
    const [has, gets, open] = [now, next, opened].map((c) => givenTo(c, viewer, libraries, at));
    const more = new Set([...gets.keys()].filter((k) => !has.has(k)));
    const pages = new Set([...has.values()].map((t) => t.id));
    for (const key of more) {
      const { what, id, name, on, part, from } = gets.get(key)!;
      // Said already, with a board that's said for them: a card that's on it
      // today, or that comes back with it. One that's kept off it today, or
      // from them, is said by itself. So are an app's figures. What was on a
      // card is said with the card alone: it may be on another board as well.
      const within = (o: string) => (what !== "What was on cards" || o === id) && more.has(o) && ((what !== "Cards" && what !== "App figures") || open.get(key)?.on.includes(o) || (!here.has(id) && !here.has(o)));
      // A page that closes is named whatever closes it.
      if ((on.some(within) && !(losing && what === "Pages")) || !apart(id)) continue;
      // The Media page is there either way, with one service more or less.
      if (only && from && pages.has(id) && (losing || !services.has(from))) continue;
      const one = found.get(`${what} ${id}`) ?? { what, name, parts: new Set<string>(), who: [], lost: new Map<string, string[]>(), but: [] };
      found.set(`${what} ${id}`, one);
      if (part) one.parts.add(part);
      else one.whole ||= losing;
      if (!one.wide && ![called, ...groups].some((g) => one.who.includes(g))) one.who.push(called);
      one.wide ||= wide;
      one.lost.set(called, [...(one.lost.get(called) ?? []), key]);
    }
    if (losing && !wide && viewer)
      for (const one of found.values()) {
        const lost = [MEMBERS, ...groups].flatMap((g) => one.lost.get(g) ?? []);
        if (lost.length > 0 && lost.every((k) => has.has(k)) && !groups.some((g) => one.but.includes(g))) one.but.push(called);
      }
  }
  const out: MoreSeen[] = [];
  for (const what of kinds)
    for (const one of [...found.values()].filter((f) => f.what === what)) {
      const [who, name] = [`${andList(one.who)}${one.but.length > 0 ? ` but ${andList(one.but)}` : ""}`, one.parts.size > 0 && !one.whole ? `${one.name} (${andList([...one.parts])})` : one.name];
      const row = out.find((r) => r.what === what && r.for === who);
      if (row) row.names.push(name);
      else out.push({ what, for: who, names: [name] });
    }
  return out;
}
