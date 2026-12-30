// Widget instances (#297, 3.0): every widget on a board is an instance in the
// top-level `widgets` list, carrying its own content. Layout sections refer to
// one by `widget: <id>`, so a type can appear any number of times: two notes
// cards, three calendars, a feed per topic. The type's facts (label, default
// span, capabilities) stay in lib/widgets/defs.ts; this file is the stored
// shape of each type's content.
import { z } from "zod";
import { lenientArray } from "./shared";
import { secretFields } from "./meta";
import { WIDGET_DEFS, type WidgetDef } from "../widgets/defs";
import { CARD_RANGE_KEYS } from "../status";
import { embedOrigin, embedProblem } from "../embed";
import { wholeOf, listPatchOf } from "./input";
import {
  calendarSchema,
  countdownSchema,
  notesSchema,
  systemStatsDiskSchema,
  systemStatsSchema,
  worldClocksSchema,
  MAX_STAT_DISKS,
} from "./widgets";
import { feedSchema, MAX_FEED_CARDS, MAX_FEED_URLS } from "./feeds";
import { cardLookSchema } from "./look";

// Instance ids are what layout sections, URLs and the editor key on: short,
// and safe to put in a URL path segment.
const instanceId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

// A card's title, and what's said of a longer one, on its editor and on
// Overview: zod's own words were a developer's.
const CARD_TITLE_MOST = 60;
const CARD_TITLE_LONG = `A card's title is ${CARD_TITLE_MOST} characters at most`;

// Who a card is for (#1235): admins, anyone signed in, or everyone.
export const CARD_AUDIENCES = ["admin", "members", "public"] as const;
export type CardAudience = (typeof CARD_AUDIENCES)[number];

// What every card has: its id, its own look if it sets one (#831), and who
// sees it (#1235). Without `visibility` it's for everyone who can open a board
// with it, but for the kinds below that start as the admins'. One that can't be
// read is the admins' alone: a slip in the file shows a card to nobody else.
const base = { id: instanceId, look: cardLookSchema.optional().catch(undefined), visibility: z.enum(CARD_AUDIENCES).optional().catch("admin") };

// Which apps an apps widget shows (#299): one group or any, one tag or any,
// and the private apps shown, hidden, or alone (what `groupPrivateApps` did
// before 3.0, as a second widget). Guests never receive private apps, so
// "only" shows them nothing.
export const APPS_PRIVATE_FILTERS = ["any", "hide", "only"] as const;
const appsContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).catch("").default(""),
  filter: z
    .object({
      group: z.string().catch("").default(""),
      tag: z.string().catch("").default(""),
      private: z.enum(APPS_PRIVATE_FILTERS).catch("any").default("any"),
    })
    .catch({ group: "", tag: "", private: "any" })
    .default({ group: "", tag: "", private: "any" }),
};
// A bookmarks widget shows every group, or one.
const bookmarksContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).catch("").default(""),
  filter: z
    .object({ group: z.string().catch("").default("") })
    .catch({ group: "" })
    .default({ group: "" }),
};

// An integration tile (#301): which integration (an id from the top-level
// `integrations`), the view (the glance tile, or the list a wide card of some
// kinds can show instead, #1232), and who sees it. Admin-only unless set to members or
// public: a public tile shows only the type's public view (counts and
// states), and a members' one (#1165) the same to anyone signed in, and
// what a media server plays. A version that doesn't know `members` reads
// it as admin-only.
export const TILE_VIEWS = ["glance", "list"] as const;
const integrationContent = {
  integration: z.string().max(64).catch("").default(""),
  view: z.enum(TILE_VIEWS).catch("glance").default("glance"),
  visibility: z.enum(CARD_AUDIENCES).catch("admin").default("admin"),
};

// A card of the entities picked from a Home Assistant (#1233): which
// integration, and each entity by its id, in order, under a name of its own
// or Home Assistant's. For admins alone until it's set to more, and with a
// word that isn't one of those. Optional, so a widget a script saves without
// them still saves.
export const MAX_SENSORS = 12;
export const MAX_SENSOR_NAME = 60;
export const sensorEntitySchema = z.object({
  id: z.string().max(255).regex(/^[a-z0-9_]+\.[a-z0-9_]+$/),
  name: z.string().max(MAX_SENSOR_NAME, `A sensor's name is ${MAX_SENSOR_NAME} characters at most`).optional().catch("").default(""),
});
const sensorsContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default(""),
  integration: z.string().max(64).optional().catch("").default(""),
  // "lock.front_door".
  entities: lenientArray(sensorEntitySchema).optional().default([]),
  visibility: z.enum(CARD_AUDIENCES).optional().catch("admin").default("admin"),
};

// The generic API widget (#302): fetch a JSON endpoint on the server, map
// fields out of it with JSONPath (lib/json-query.ts), and show them as a
// stat, a gauge, key/value rows or a list. Header values may hold `${ENV}`
// references and are secret (blanked off every public surface); only the
// mapped values ever reach the page.
export const API_DISPLAYS = ["stat", "gauge", "kv", "list"] as const;
export const API_METHODS = ["GET", "POST"] as const;
// How a value reads (#1416), said in lib/api-format.ts: a size from bytes, a
// speed from bytes a second, a percentage, a duration from seconds, a date and
// time, or how long ago one was. None, and it reads as it comes.
export const API_FORMATS = ["bytes", "rate", "percent", "duration", "date", "since"] as const;
export type ApiFormat = (typeof API_FORMATS)[number];
export const MAX_API_FIELDS = 8;
export const MAX_API_HEADERS = 8;
export const MAX_API_PATH = 200;
export const MIN_API_REFRESH = 15;
export const MAX_API_REFRESH = 3600;
const apiFormat = z.enum(API_FORMATS).optional().catch(undefined);
const apiField = z.object({
  label: z.string().max(40).catch("").default(""),
  path: z.string().max(MAX_API_PATH).catch("").default(""),
  // Shown after a value as it comes: a format has its own.
  unit: z.string().max(12).catch("").default(""),
  format: apiFormat,
});
const apiContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).catch("").default(""),
  url: z.string().max(2000).catch("").default(""),
  method: z.enum(API_METHODS).catch("GET").default("GET"),
  headers: z
    .array(
      z.object({
        name: z.string().max(100).catch("").default(""),
        value: z
          .string()
          .max(2000)
          .catch("")
          .default("")
          .register(secretFields, { redact: "blank", credential: true }),
      })
    )
    .max(MAX_API_HEADERS)
    .catch([])
    .default([]),
  // A POST body (JSON text), sent as is.
  body: z.string().max(10_000).catch("").default(""),
  display: z.enum(API_DISPLAYS).catch("stat").default("stat"),
  // stat: the first field; gauge: the first field over `max`; kv: every
  // field as a row.
  fields: z.array(apiField).max(MAX_API_FIELDS).catch([]).default([]),
  // gauge: the value that fills the ring.
  max: z.number().positive().catch(100).default(100),
  // list: the array, and each item's label and value paths (relative to the
  // item, so `$.name`).
  list: z
    .object({
      path: z.string().max(MAX_API_PATH).catch("").default(""),
      label: z.string().max(MAX_API_PATH).catch("").default(""),
      value: z.string().max(MAX_API_PATH).catch("").default(""),
      format: apiFormat,
    })
    .catch({ path: "", label: "", value: "" })
    .default({ path: "", label: "", value: "" }),
  // Seconds between fetches (the shared cache's TTL for this widget).
  refresh: z.number().int().min(MIN_API_REFRESH).max(MAX_API_REFRESH).catch(60).default(60),
  // Admins alone unless it's set to more. A version before 3.10 reads
  // `members` as the admins' too.
  visibility: z.enum(CARD_AUDIENCES).catch("admin").default("admin"),
  // Tint the headline number (stat, gauge) amber past `warn`, red past
  // `critical`, counting up ("above") or down ("below").
  thresholds: z
    .object({
      warn: z.number().nullable().catch(null).default(null),
      critical: z.number().nullable().catch(null).default(null),
      direction: z.enum(["above", "below"]).catch("above").default("above"),
    })
    .catch({ warn: null, critical: null, direction: "above" })
    .default({ warn: null, critical: null, direction: "above" }),
  // Alert when the headline number crosses the thresholds (#539): past warn
  // a warning, past critical a down alert, back a recovery, checked on the
  // server (lib/widget-alerts.ts). Optional, so a widget saved without it
  // (by 3.3 or a script) still saves, and one that doesn't alert stores
  // nothing.
  alerts: z.boolean().optional().catch(undefined),
};

// A status card (#1227): a line, saying what's down or that all's well, or a
// list of its apps with each one's uptime over `range`. `filter` keeps it to
// a group, a tag or both, or to the apps picked, whatever theirs are; an
// empty one is every app that's checked. Optional, so a widget saved without
// them (by 3.8 or a script) still saves; read, they're always there.
export const STATUS_VIEWS = ["summary", "list"] as const;
export const MAX_STATUS_PICKS = 100;
const everyApp = () => ({ group: "", tag: "", apps: [] as string[] });
const statusContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default(""),
  view: z.enum(STATUS_VIEWS).optional().catch("summary").default("summary"),
  range: z.enum(CARD_RANGE_KEYS).optional().catch("d1").default("d1"),
  filter: z
    .object({
      group: z.string().optional().catch("").default(""),
      tag: z.string().optional().catch("").default(""),
      // One that isn't an id is dropped alone: with none left the card
      // would be about every app.
      apps: lenientArray(z.string().max(200)).optional().default([]),
    })
    .optional()
    .catch(everyApp)
    .default(everyApp),
};

// A Needs a look card (#1230): what's down or worth a look, of what whoever's
// looking may see. Admins alone get it unless it's set to more.
const attentionContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default(""),
  visibility: z.enum(CARD_AUDIENCES).optional().catch("admin").default("admin"),
};

// The header card's own switch for its date/time row (was the site-wide
// `settings.components.clock` before 3.0).
const headerCardContent = { showClock: z.boolean().catch(true).default(true) };
// Whether a clock counts the seconds (#1225), as it always has. Optional,
// so a widget saved without it still saves.
const clockContent = { seconds: z.boolean().optional().catch(true).default(true) };

// What a weather card shows with the weather now (#1226): nothing more, the
// next hours, or the days from today. A wide one has room for both, so each
// has its own count. Optional, so a widget saved without them (by 3.8 or a
// script) still saves; read, they're always there.
export const WEATHER_SHOWS = ["now", "hours", "days"] as const;
export const WEATHER_HOURS = [6, 12] as const;
export const WEATHER_DAYS = [3, 5, 7] as const;
const weatherContent = {
  show: z.enum(WEATHER_SHOWS).optional().catch("now").default("now"),
  hours: z.literal(WEATHER_HOURS).optional().catch(6).default(6),
  days: z.literal(WEATHER_DAYS).optional().catch(5).default(5),
};

// What a card for the sky and the days has on it (#1229): all of it, unless
// it's set to less. Optional, as the others' are.
export const SKY_PARTS = ["sun", "moon", "holidays"] as const;
export type SkyPart = (typeof SKY_PARTS)[number];
const skyContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default(""),
  parts: lenientArray(z.enum(SKY_PARTS)).optional().default([...SKY_PARTS]),
};

// A to-do list (#1438): its heading. What's on it is the household's, and
// kept beside the config (lib/todo-lists.ts).
const todoContent = { title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default("") };

// Another page in a frame (#1439): its address, and what it may do there
// beyond being looked at, which is nothing until an admin ticks it
// (lib/embed.ts). Optional, so a widget a script saves without them saves.
export const EMBED_ALLOWS = ["scripts", "storage", "forms", "popups"] as const;
export type EmbedAllow = (typeof EMBED_ALLOWS)[number];
const embedContent = {
  title: z.string().max(CARD_TITLE_MOST, CARD_TITLE_LONG).optional().catch("").default(""),
  url: z.string().max(2000).optional().catch("").default(""),
  allow: lenientArray(z.enum(EMBED_ALLOWS)).optional().default([]),
};

export const widgetInstanceSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("greeting") }),
  z.object({ ...base, type: z.literal("headerCard"), ...headerCardContent, ...clockContent }),
  z.object({ ...base, type: z.literal("clock"), ...clockContent }),
  z.object({ ...base, type: z.literal("weather"), ...weatherContent }),
  z.object({ ...base, type: z.literal("sky"), ...skyContent }),
  z.object({ ...base, type: z.literal("status"), ...statusContent }),
  z.object({ ...base, type: z.literal("attention"), ...attentionContent }),
  z.object({ ...base, type: z.literal("calendar"), ...calendarSchema.shape }),
  z.object({ ...base, type: z.literal("notes"), ...notesSchema.shape }),
  z.object({ ...base, type: z.literal("todo"), ...todoContent }),
  z.object({ ...base, type: z.literal("feed"), ...feedSchema.shape }),
  z.object({ ...base, type: z.literal("countdown"), ...countdownSchema.shape }),
  z.object({ ...base, type: z.literal("worldClocks"), ...worldClocksSchema.shape, ...clockContent }),
  z.object({ ...base, type: z.literal("systemStats"), ...systemStatsSchema.shape }),
  z.object({ ...base, type: z.literal("integration"), ...integrationContent }),
  z.object({ ...base, type: z.literal("sensors"), ...sensorsContent }),
  z.object({ ...base, type: z.literal("api"), ...apiContent }),
  z.object({ ...base, type: z.literal("embed"), ...embedContent }),
  // The Media page's rows as cards (#1202): what feeds them is the page's
  // setting, so they have none, and nobody the page isn't for gets one.
  z.object({ ...base, type: z.literal("mediaAdded") }),
  z.object({ ...base, type: z.literal("mediaEpisodes") }),
  z.object({ ...base, type: z.literal("mediaFilms") }),
  z.object({ ...base, type: z.literal("favorites") }),
  z.object({ ...base, type: z.literal("apps"), ...appsContent }),
  z.object({ ...base, type: z.literal("bookmarks"), ...bookmarksContent }),
]);
export type WidgetInstance = z.infer<typeof widgetInstanceSchema>;
export type WidgetInstanceType = WidgetInstance["type"];
export type InstanceOf<T extends WidgetInstanceType> = Extract<WidgetInstance, { type: T }>;

// A fresh instance of `type` with every content default filled in.
export function newInstance<T extends WidgetInstanceType>(type: T, id: string): InstanceOf<T> {
  return widgetInstanceSchema.parse({ id, type }) as InstanceOf<T>;
}

// The stock set: one instance of every type (but those marked noStock), its
// id the type name, in registry order — what a v2 config migrates to as well
// (lib/config-migrate-v3.ts).
export const DEFAULT_INSTANCES: WidgetInstance[] = (WIDGET_DEFS as readonly WidgetDef[])
  .filter((d) => !d.noStock)
  .map((d) => newInstance(d.id as WidgetInstanceType, d.id));

// Stored leniently: an instance of an unknown type, or one that won't parse,
// is dropped rather than failing the whole config.
export const widgetInstancesSchema = lenientArray(widgetInstanceSchema).default(DEFAULT_INSTANCES);

// How many instances a config can hold in all, and how many feed cards: each
// feed is MAX_FEED_URLS fetches per render, so the fan-out stays bounded. API
// widgets are each a fetch per refresh window, so they're capped too (#302).
export const MAX_WIDGET_INSTANCES = 100;
export const MAX_API_WIDGETS = 20;

// The caps on how many of one kind the list holds, as the saves state them:
// the type, its cap, and what the message calls them. The stored read doesn't
// cut a list past one (lib/schema/config.ts), so a 2.x file hand-edited past
// MAX_FEED_CARDS is upgraded as it is; the upgrade names what's over
// (lib/config/upgrade.ts), and a save holds such a list only to what's
// stored (widgetInstancesUpdateSchemaFor, #426).
export const WIDGET_CAPS = [
  { type: "feed", max: MAX_FEED_CARDS, label: "RSS feed cards" },
  { type: "api", max: MAX_API_WIDGETS, label: "API widgets" },
] as const;
// The cap on the list as a whole, stated the same way (#438): the stored read
// doesn't cut a list past it either, so a 2.x file with more widgets in all
// is upgraded as it is, named by the upgrade and held the same way on save.
export const WIDGET_TOTAL_CAP = { max: MAX_WIDGET_INSTANCES, label: "widgets" } as const;

// Why no more widgets of a kind can be added to a list, or null when one can:
// for the menus that add one, before the save would refuse it (#1241).
export function capReached(list: readonly { type: string }[], type: string): string | null {
  const cap = WIDGET_CAPS.find((c) => c.type === type);
  if (cap && list.filter((w) => w.type === type).length >= cap.max) return `All ${cap.max} ${cap.label} a site can have are in use.`;
  if (list.length >= WIDGET_TOTAL_CAP.max) return `All ${WIDGET_TOTAL_CAP.max} ${WIDGET_TOTAL_CAP.label} a site can have, on all its boards together, are in use.`;
  return null;
}

const httpOrBlank = (u: string) => u.trim() === "" || /^https?:\/\//i.test(u.trim());

// Admin input for one instance edited in place (PUT /api/widgets/[id], #303):
// complete, like each entry of the list below.
export const widgetInstanceUpdateSchema = wholeOf(widgetInstanceSchema);

// Admin input (PUT /api/widgets): the whole list, each instance complete, with
// the input-only rules the stored shape can't state. The admin's forms send
// the patch form instead (widgetInstancesPatchSchema, #396); the route
// applies it to the stored list and validates the result with this one.
//
// Given the stored list, a cap on a kind is held only past what's stored
// (#426), and so is the cap on the whole list (#438): a list already over it
// — a 2.x file upgraded with more feed cards than fit — saves as long as it
// keeps as many of that kind (or as many in all) or fewer, so the admin can
// edit it and trim it down, and only a save adding another is refused,
// naming the cap. Without one every cap holds outright, which is what an
// import is held to (lib/schema/config.ts).
//
// So are the rules for what's in a card: one written by hand with more
// sensors than fit, or an address that isn't one, saves as it is or trimmed,
// and doesn't keep the other cards from being saved.
export function widgetInstancesUpdateSchemaFor(stored: readonly { type: string }[] = []) {
  const before = new Map((stored as readonly WidgetInstance[]).map((w) => [w.id, w]));
  const past = (count: number, max: number, had = 0) => count > Math.max(max, had);
  const countOf = (list: readonly { type: string }[], type: string) => list.filter((w) => w.type === type).length;
  return z
    .array(widgetInstanceUpdateSchema)
    // The whole list's cap as zod's own "too big" issue, not a custom one: an
    // import's message reads the limit off it (importListError).
    .max(Math.max(WIDGET_TOTAL_CAP.max, stored.length), `At most ${WIDGET_TOTAL_CAP.max} ${WIDGET_TOTAL_CAP.label}`)
    .superRefine((list, ctx) => {
      const ids = new Set<string>();
      list.forEach((w, i) => {
        if (ids.has(w.id)) ctx.addIssue({ code: "custom", message: "Duplicate widget id", path: [i, "id"] });
        ids.add(w.id);
        const was = before.get(w.id);
        if (w.type === "status" && past(w.filter.apps.length, MAX_STATUS_PICKS, was?.type === "status" ? was.filter.apps.length : 0))
          ctx.addIssue({ code: "custom", message: "Too many apps picked", path: [i, "filter", "apps"] });
        if (w.type === "sensors" && past(w.entities.length, MAX_SENSORS, was?.type === "sensors" ? was.entities.length : 0))
          ctx.addIssue({ code: "custom", message: `At most ${MAX_SENSORS} sensors on a card`, path: [i, "entities"] });
        if (w.type === "feed") {
          const had = was?.type === "feed" ? was.urls : [];
          if (past(w.urls.length, MAX_FEED_URLS, had.length))
            ctx.addIssue({ code: "custom", message: "Too many feed URLs", path: [i, "urls"] });
          if (!w.urls.every((u) => httpOrBlank(u) || had.includes(u)))
            ctx.addIssue({ code: "custom", message: "Every feed URL must start with http(s)", path: [i, "urls"] });
        }
        if (w.type === "calendar" && !(w.url.trim() === "" || /^(https?|webcal):\/\//i.test(w.url.trim()) || (was?.type === "calendar" && was.url === w.url)))
          ctx.addIssue({ code: "custom", message: "Calendar URL must start with http(s) or webcal", path: [i, "url"] });
        if (w.type === "embed") {
          // Not there in one a script saves without it.
          const url = w.url ?? "";
          if (url.trim() !== "" && !embedOrigin(url) && !(was?.type === "embed" && was.url === url))
            ctx.addIssue({ code: "custom", message: embedProblem(url) ?? "An embedded page's address must start with http(s)", path: [i, "url"] });
        }
        if (w.type === "systemStats" && past(w.disks.length, MAX_STAT_DISKS, was?.type === "systemStats" ? was.disks.length : 0))
          ctx.addIssue({ code: "custom", message: "Too many disks", path: [i, "disks"] });
      });
      for (const { type, max, label } of WIDGET_CAPS) {
        if (countOf(list, type) > Math.max(max, countOf(stored, type)))
          ctx.addIssue({ code: "custom", message: `At most ${max} ${label}` });
      }
      list.forEach((w, i) => {
        const was = before.get(w.id);
        if (w.type === "api" && !httpOrBlank(w.url) && !(was?.type === "api" && was.url === w.url))
          ctx.addIssue({ code: "custom", message: "An API widget's URL must start with http(s)", path: [i, "url"] });
      });
    });
}
export const widgetInstancesUpdateSchema = widgetInstancesUpdateSchemaFor();

// Re-exported for the editors that build rows.
export { systemStatsDiskSchema };

export const widgetInstancesPatchSchema = listPatchOf(wholeOf(widgetInstanceSchema));
