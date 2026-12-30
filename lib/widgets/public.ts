// What a visitor's board carries of each widget instance (#380). The board's
// widget data is a client component's prop (components/Dashboard.tsx), so all
// of it is serialized into the page, and a stored instance holds what only
// the server should read: a calendar's address (a "secret address" is a
// password in a URL), feed URLs (often tokenized), disk mount paths (#184),
// an API widget's request (#302). So a visitor gets each instance cut down to
// the fields its renderer reads (components/widgets/registry.tsx, and the
// apps/bookmarks filters Dashboard's search applies). Whatever is fetched at
// request time renders on the server from the instance as stored
// (lib/widgets/load.tsx), so nothing it needs is lost.
//
// An allowlist, typed over every type: a new type has to say what it shows,
// and a field added to a type stays off the page until it's listed here. The
// renderers read this public shape, so one can't start reading a field the
// table doesn't send. Keys are top-level: a listed object or list goes whole,
// so list one only when the renderer reads all of it. Pure; importable from
// client code.
import { onABoard, type AppItem, type BookmarkItem, type InstanceOf, type WidgetInstance, type WidgetInstanceType } from "../schema";

// What every card's instance carries, whatever its type: its own look (#831)
// is four names of colors and sizes, and the page draws each card with it.
const SHARED = ["id", "type", "look"] as const;
type Shared = (typeof SHARED)[number];

type ContentKey<T extends WidgetInstanceType> = Exclude<keyof InstanceOf<T>, Shared>;

export const PUBLIC_FIELDS = {
  greeting: [],
  headerCard: ["showClock", "seconds"],
  clock: ["seconds"],
  weather: ["show", "hours", "days"],
  // The answers come from data.sky; the site's coordinates stay there.
  sky: ["title", "parts"],
  // Which apps come from data.statusApps: its filter can name one the
  // visitor can't see (#1227).
  status: ["title", "view", "range"],
  // Rendered on the server (data.nodes), of what the visitor may see.
  attention: [],
  // Rendered on the server (data.nodes); the address and credentials stay there.
  calendar: [],
  notes: ["title", "content"],
  // What's on it comes from data.todo.
  todo: ["title"],
  // Rendered on the server (data.nodes); the URLs stay there.
  feed: [],
  countdown: ["title", "items"],
  worldClocks: ["title", "items", "seconds"],
  // The numbers come from data.systemStats, each disk by its label only.
  systemStats: ["title"],
  // The tile comes from data.integrationTiles, and so does the list it may be
  // instead (#1232): `view` says which, as it is for whoever's looking
  // (integration-tiles.ts's viewFor).
  integration: ["view"],
  // Rendered on the server (data.nodes): what's picked says what's read.
  sensors: [],
  // The values come from data.apiViews; the request stays on the server.
  api: ["title"],
  // Rendered on the server (data.nodes), its address in its links.
  embed: [],
  // Rendered on the server (data.nodes).
  mediaAdded: [],
  mediaEpisodes: [],
  mediaFilms: [],
  favorites: [],
  apps: ["title", "filter"],
  bookmarks: ["title", "filter"],
} as const satisfies { [T in WidgetInstanceType]: readonly ContentKey<T>[] };

type Listed<T extends WidgetInstanceType> = (typeof PUBLIC_FIELDS)[T][number];
type PublicShape<T extends WidgetInstanceType> = Pick<
  InstanceOf<T>,
  Extract<Shared | Listed<T>, keyof InstanceOf<T>>
>;

// An instance as a visitor's page carries it, and one type's.
export type PublicInstance = { [T in WidgetInstanceType]: PublicShape<T> }[WidgetInstanceType];
export type PublicInstanceOf<T extends WidgetInstanceType> = Extract<PublicInstance, { type: T }>;

// `w` as a visitor's page carries it: what every card has and the listed fields.
export function publicInstance(w: WidgetInstance): PublicInstance {
  const keep = new Set<string>([...SHARED, ...PUBLIC_FIELDS[w.type]]);
  return Object.fromEntries(Object.entries(w).filter(([k]) => keep.has(k))) as PublicInstance;
}

// A card with nothing on it for this viewer (hasSomeOf) still has a title, and
// the group or tag it keeps to, which would name what they can't see: a group
// of private apps alone, say. It's sent as a card of nothing in particular: no
// group's id has a space in it.
const NO_GROUP = " ";
export function withoutNames(w: WidgetInstance): WidgetInstance {
  if (w.type === "apps") return { ...w, title: "", filter: { ...w.filter, group: NO_GROUP, tag: "" } };
  if (w.type === "bookmarks") return { ...w, title: "", filter: { ...w.filter, group: NO_GROUP } };
  return w.type === "status" ? { ...w, title: "" } : w;
}

// An app and a bookmark as anyone but an admin's page carries them: what
// their cards draw and are filtered by. How an app is checked (its keyword,
// the name a DNS check asks for, its port) and who else it's shared with stay
// on the server, and so does the address of a check alone (#662), which no
// card links to and the Status page keeps to admins (#1190). An allowlist, as
// above: a new field stays off the page until it's listed.
const APP_FIELDS = ["id", "name", "subtitle", "url", "icon", "monitor", "onBoards", "private", "group", "tags"] as const satisfies readonly (keyof AppItem)[];
const BOOKMARK_FIELDS = ["id", "name", "url", "icon", "private", "group"] as const satisfies readonly (keyof BookmarkItem)[];
export type PublicApp = Pick<AppItem, (typeof APP_FIELDS)[number]>;
export type PublicBookmark = Pick<BookmarkItem, (typeof BOOKMARK_FIELDS)[number]>;

const pick = <T extends object, K extends keyof T>(item: T, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, item[k]])) as Pick<T, K>;

export const publicApp = (app: AppItem): PublicApp => ({ ...pick(app, APP_FIELDS), ...(onABoard(app) ? {} : { url: "" }) });
export const publicBookmark = (bookmark: BookmarkItem): PublicBookmark => pick(bookmark, BOOKMARK_FIELDS);
