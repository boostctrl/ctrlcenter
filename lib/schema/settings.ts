// The whole `settings` section: stored shape and the admin PUT input.
import { z } from "zod";
import { TIME_FORMATS, WEEK_STARTS } from "../datetime";
import { OPEN_APPS } from "../open-apps";
import { STATUS_RANGE_KEYS } from "../status";
import { lenientArray } from "./shared";
import { mergeRules, secretFields } from "./meta";
import { themeSchema, themeInputSchema, themeScheduleSchema } from "./theme";
import { VISITOR_THEMING_IDS } from "../theme";
import { searchSchema, searchUpdateSchema } from "./search";
import { siteBarSchema } from "./site-bar";
import { statusStyleSchema } from "./status-style";
import { MAX_INTEGRATIONS } from "./integrations";
import { patchOf } from "./input";
import { alertsSchema, alertsUpdateSchema } from "./alerts";
import { webhooksSchema, webhooksUpdateSchema } from "./webhooks";
import { weatherSchema, weatherUpdateSchema } from "./widgets";
import {
  announcementSchema,
  statusAnnouncementSchema,
  announcementUpdateSchema,
  statusAnnouncementsUpdateSchema,
} from "./announcements";
import { layoutSchema, layoutUpdateSchema } from "./layout";
import { signInSchema } from "./sign-in";
import { calendarPageSchema, calendarPageUpdateSchema } from "./calendar-page";
import { mediaSchema, mediaUpdateSchema } from "./media";

// The read-only MCP endpoint (#547): off until an admin turns it on. Whether
// it's on is nobody else's business, so a visitor's copy says off.
export const mcpSchema = z.object({ enabled: z.boolean().catch(false).default(false) });

export const MAX_SITE_URL = 2000;

// A stored setup step that isn't one, as the nearest one that is (#910):
// 9 is the last, -1 or "abc" the first. An empty value is none.
function setupStepOf(value: unknown): number | undefined {
  if (value === null) return undefined;
  if (typeof value !== "number" || Number.isNaN(value)) return 0;
  return Math.min(4, Math.max(0, Math.trunc(value)));
}

export const settingsSchema = z.object({
  title: z.string().default("Home"),
  favicon: z.string().default(""),
  timezone: z.string().default("UTC"),
  // How times are written (#1225), here and in what's sent; each visitor
  // can choose their own.
  timeFormat: z.enum(TIME_FORMATS).default("12h"),
  // The day the calendar's weeks start on (#1408), and where apps, bookmarks
  // and searches of the web open (#1407); each visitor can choose their own.
  weekStart: z.enum(WEEK_STARTS).catch("sunday").default("sunday"),
  openApps: z.enum(OPEN_APPS).catch("new-tab").default("new-tab"),
  // Where people open the site (#539), e.g. https://home.example.com: what
  // an alert links to when it's about something on a board. The server
  // can't tell it from a background check, and a request's Host header is
  // whatever the sender wrote. Blank: such alerts carry no link.
  siteUrl: z.string().max(MAX_SITE_URL).catch("").default(""),
  // Ask search engines not to list the site (#1421), in every page and in its
  // headers (app/layout.tsx, proxy.ts). Off in a config that doesn't say, as
  // it was before; a new install's has it on (NEW_INSTALL).
  hideFromSearchEngines: z.boolean().catch(false).default(false),
  // Replaced whole on save: omitting an optional custom color clears it.
  theme: themeSchema.default(themeSchema.parse({})).register(mergeRules, { merge: "replace" }),
  // What visitors may change about the theme (#335); admins always may.
  visitorTheming: z.enum(VISITOR_THEMING_IDS).default("all"),
  // A day theme and a night theme by time of day (#336).
  themeSchedule: themeScheduleSchema
    .default(themeScheduleSchema.parse({}))
    .register(mergeRules, { merge: "replace" }),
  // When on, the dashboard polls /api/status to show per-app online/offline
  // dots. Off by default since it makes the server ping every app URL.
  statusChecks: z.boolean().default(false),
  // How often (minutes) the background poller records uptime history while
  // status checks are on.
  statusInterval: z.number().int().min(1).max(60).default(5),
  // Which time range the /status page opens on (1h / 24h / 7d / 30d / 90d).
  statusDefaultRange: z.enum(STATUS_RANGE_KEYS).default("d1"),
  // How an app's status shows (#833): the boards' way and the page's.
  statusStyle: statusStyleSchema.default(statusStyleSchema.parse({})),
  search: searchSchema.default(searchSchema.parse({})),
  // The bar along the top of every page on a larger screen (#640).
  siteBar: siteBarSchema.default(siteBarSchema.parse({})),
  // The order of the cards on Admin → Integrations (#671), by integration
  // id. Empty until the admin moves one, and the cards go by their type's
  // group as they always had. An id it doesn't name (one connected since)
  // follows the ones it does; one no longer connected is passed over. Kept
  // apart from the list itself, whose order numbers two of a kind ("Sonarr",
  // "Sonarr 2"), so moving a card never renames one.
  integrationOrder: lenientArray(z.string()).default([]),
  mcp: mcpSchema.default(mcpSchema.parse({})).register(secretFields, { redact: "all" }),
  weather: weatherSchema.default(weatherSchema.parse({})),
  // What the calendar page shows beside the boards' calendars (#839): public
  // holidays, and what Sonarr and Radarr have coming. Not `calendar`, which
  // was 2.x's one calendar: the 3.0 migration moved that to a widget.
  calendarPage: calendarPageSchema.default(calendarPageSchema.parse({})),
  // What's new to watch and what's coming, for the household (#840): off
  // until an admin turns it on. A visitor's copy says only whether it's
  // theirs to open (lib/api-auth.ts), never which integrations feed it.
  media: mediaSchema.default(mediaSchema.parse({})),
  alerts: alertsSchema.default(alertsSchema.parse({})),
  announcement: announcementSchema.default(announcementSchema.parse({})),
  // Maintenance/upcoming-change notices for the /status page. Lenient like a
  // board's layout rows (used directly in this shared schema): one malformed
  // hand-edited row is dropped rather than failing the whole settings parse.
  statusAnnouncements: lenientArray(statusAnnouncementSchema).default([]),
  // Inbound webhooks are private wholesale from a visitor (#204): the tokens
  // are shared secrets, and which services are switched on is nobody else's
  // business. A backup without secrets keeps the section and blanks just the
  // tokens, which carry their own marks (#437).
  webhooks: webhooksSchema
    .default(webhooksSchema.parse({}))
    .register(secretFields, { redact: "all" }),
  // The floating corner menu, retired in 3.5: the site bar (#640) and the
  // phone's bottom bar (#641) are always there. Still read, so a config that
  // sets it loads; nothing shows or hides by it. Was
  // `components.settingsButton` before 3.0.
  settingsButton: z.boolean().default(true),
  // The UI scale and grid spacing, shared by every board (#298).
  layout: layoutSchema.default(layoutSchema.parse({})),
  // The first-run setup (#304) has been finished or skipped. A fresh install
  // starts without it; an upgraded 2.x install had it set by the migration.
  setupComplete: z.boolean().default(false),
  // How far the setup got, while it's under way (#681): the step it resumes
  // at after a reload, and the mark that it was started, so an app it added
  // doesn't end it. Dropped once the setup is finished or skipped. One that
  // isn't a step (9, -1, "abc") still marks a setup started: read as the
  // nearest step, or the first, where leaving it out lost the setup (#910).
  setupStep: z
    .number()
    .int()
    .min(0)
    .max(4)
    .optional()
    .catch(({ value }) => setupStepOf(value)),
  // Signing in through a provider (#504). Private wholesale from a visitor;
  // edited through /api/sign-in only, never the settings save, so it is
  // left out of the input below.
  signIn: signInSchema.default(signInSchema.parse({})).register(secretFields, { redact: "all" }),
});

export type Settings = z.infer<typeof settingsSchema>;

// What a new install's config says that the defaults, which are also what an
// older config is read with, don't: written with its first config.yaml.
export const NEW_INSTALL = { hideFromSearchEngines: true } as const satisfies Partial<Settings>;

export const settingsInputSchema = z.object({
  title: z.string().optional(),
  favicon: z.string().optional(),
  timezone: z.string().optional(),
  timeFormat: z.enum(TIME_FORMATS).optional(),
  weekStart: z.enum(WEEK_STARTS).optional(),
  openApps: z.enum(OPEN_APPS).optional(),
  siteUrl: z
    .string()
    .trim()
    .max(MAX_SITE_URL)
    .refine((v) => v === "" || (/^https?:\/\//i.test(v) && URL.canParse(v)), {
      message: "The site address must start with http:// or https://",
    })
    .optional(),
  hideFromSearchEngines: z.boolean().optional(),
  theme: themeInputSchema.optional(),
  visitorTheming: z.enum(VISITOR_THEMING_IDS).optional(),
  themeSchedule: themeScheduleSchema.optional(),
  statusChecks: z.boolean().optional(),
  statusInterval: z.number().int().min(1).max(60).optional(),
  statusDefaultRange: z.enum(STATUS_RANGE_KEYS).optional(),
  statusStyle: patchOf(statusStyleSchema).optional(),
  search: searchUpdateSchema.optional(),
  siteBar: patchOf(siteBarSchema).optional(),
  integrationOrder: z.array(z.string().min(1).max(64)).max(MAX_INTEGRATIONS).optional(),
  mcp: patchOf(mcpSchema).optional(),
  weather: weatherUpdateSchema.optional(),
  calendarPage: calendarPageUpdateSchema.optional(),
  media: mediaUpdateSchema.optional(),
  alerts: alertsUpdateSchema.optional(),
  announcement: announcementUpdateSchema.optional(),
  // The admin sends the whole list (each entry carries a client-minted id), so
  // updateSettings replaces it wholesale — it flows through `rest` like the
  // other plain settings arrays.
  statusAnnouncements: statusAnnouncementsUpdateSchema.optional(),
  webhooks: webhooksUpdateSchema.optional(),
  settingsButton: z.boolean().optional(),
  layout: layoutUpdateSchema.optional(),
  setupComplete: z.boolean().optional(),
  setupStep: z.number().int().min(0).max(4).optional(),
});
export type SettingsInput = z.infer<typeof settingsInputSchema>;
