// Apps and bookmarks: stored rows, create/update inputs, and reorder. Both
// belong to groups (#299, lib/schema/groups.ts) by id; forms name a group by
// its name (groupName), and the server resolves or creates it.
import { MEMBERS, audienceInputSchema, audienceSchema, type Audience } from "./audience";
import { z } from "zod";
import { CHECK_TYPE_KEYS, dnsNameProblem } from "../status";
import { httpUrl, httpUrlPattern, writtenAs } from "./shared";
import { CARD_AUDIENCES } from "./instances";
import { parseJsonQuery } from "../json-query";
import { secretFields } from "./meta";
import { cleanTags, groupNameInput, tagsInput, MAX_TAGS, MAX_TAG_LENGTH } from "./groups";
import { isIpv4, isMac, normalizeMac } from "../mac";
import { isWebAddress } from "../urls";

// Whether an app or a bookmark is private, as the file has it: a yes or a no
// however it's put (YAML takes `yes`, `on` and anything in quotes as a word),
// and private when it's neither, as a board is (lib/schema/boards.ts). Only
// one that says nothing is for everyone.
const YES_NO: Record<string, boolean> = { true: true, yes: true, on: true, false: false, no: false, off: false };
const storedPrivate = z
  .preprocess((v) => (typeof v === "string" ? (YES_NO[v.trim().toLowerCase()] ?? v) : v), z.boolean().catch(true))
  .register(writtenAs, { as: z.boolean() });

// An app's address (#775): one it opens, or "" for a push check, which waits
// for its job to call and may have no page to open. needsUrl is that rule.
const appUrl = z.string().superRefine((v, ctx) => {
  // Not a union with "", whose refusal says only "Invalid input".
  const wrong = v === "" ? undefined : httpUrl.safeParse(v).error?.issues[0];
  if (wrong) ctx.addIssue({ code: "custom", message: wrong.message });
}).register(writtenAs, { rules: { pattern: `^$|${httpUrlPattern}` } });
export const needsUrl = (app: { url: string; checkType?: string }): boolean => app.url === "" && app.checkType !== "push";
export const NEEDS_URL = "It needs a URL: only a push check can go without one";

// The longest a push check waits between its job's runs: a week (#775).
export const PUSH_MAX_MINUTES = 7 * 24 * 60;

// A JSON query must parse (#294); an empty one is allowed while editing, and
// fails the check until it's filled in.
const jsonQuery = z.string().refine((q) => q.trim() === "" || !("error" in parseJsonQuery(q)), {
  message: "That JSON query doesn't parse — e.g. $.status == \"ok\"",
});

// The figures an app's card shows of its integration (#1231), by key
// (components/monitor/figures.ts names each kind's), in the order they show.
export const MAX_FIGURES = 4;
// The one that's the app's own: how long its check took.
export const RESPONSE_FIGURE = "response";
const figureKey = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/);
const cleanFigures = (v: unknown[]): string[] => [...new Set(v.filter((k): k is string => figureKey.safeParse(k).success))].slice(0, MAX_FIGURES);
const figuresInput = z.array(figureKey).max(MAX_FIGURES, `A card shows up to ${MAX_FIGURES} figures`).transform((v) => [...new Set(v)]);
const integrationRef = z.string().trim().min(1).max(64);

// `expectStatus` is an optional comma list of HTTP codes/ranges (e.g.
// "200-299, 401") that count as "up" for the status check. Empty = any reachable
// host counts as up (the original behavior).
//
// `checkType` selects how reachability is measured (see CHECK_TYPES). `.catch`
// coerces an unknown value back to "http" so a hand-edited or downgraded config
// still loads. `port` (TCP) and `keyword` (keyword match) are the per-type
// inputs; other types derive their host from `url`.
export const appItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  subtitle: z.string().default(""),
  // Written by hand with nothing after it, `url:` is null.
  url: appUrl.nullable().default("").transform((v) => v ?? ""),
  icon: z.string().default(""),
  expectStatus: z.string().default(""),
  checkType: z.enum(CHECK_TYPE_KEYS).catch("http").default("http"),
  // Where its check asks (#1406), when that isn't where it opens: an app
  // opened through a proxy, checked on the LAN. "" asks at `url`. Kept from
  // anyone but an admin ("all"), but no secret, so every backup has it. A
  // hand-edited one that isn't an address stays, and its check says so,
  // rather than one of `url` passing for it.
  checkUrl: z.string().trim().catch("").default("").register(secretFields, { redact: "all" }),
  port: z.number().int().min(1).max(65535).optional(),
  keyword: z.string().default(""),
  // The name a DNS check asks for (#780), such as home.lan; "" asks for
  // example.com, which shows only whether the server answers. A hand-edited
  // one that isn't a name is kept, and its check says so.
  dnsName: z.string().trim().catch("").default(""),
  // The JSON query check's expression (#294), e.g. `$.status == "ok"`.
  jsonQuery: z.string().catch("").default(""),
  // Warn this many days before the TLS certificate expires (#294). The TLS
  // check always warns (default 14); on an https HTTP, keyword or JSON check,
  // setting it adds the certificate watch alongside.
  certWarnDays: z.number().int().min(1).max(365).optional().catch(undefined),
  // The push check's secret (#294): its URL is /api/push/<token>. Generated
  // server-side when the app is switched to push, never taken from input,
  // redacted from public reads like any credential, and encrypted in
  // config.yaml (#889).
  pushToken: z
    .string()
    .catch("")
    .default("")
    .register(secretFields, { redact: "blank", atRest: true }),
  // Whether this app gets status checks at all (#296). Off = no dot, no
  // status-page row, no alerts; its history is kept for when it's back on.
  monitor: z.boolean().catch(true).default(true),
  // Whether an Applications card shows it (#662). Off, it's a check alone:
  // still checked, alerted on and on the status page and Admin → Checks,
  // but no card, favorite or search shows it as an app to open.
  onBoards: z.boolean().catch(true).default(true),
  // Per-app check overrides (#292); absent = the global setting. `interval`
  // (minutes) replaces the global status interval, `timeout` (seconds) the
  // 5-second default, and `retries` re-attempts a failed check that many times
  // within one poll before it counts as down. Out-of-range hand edits drop
  // back to the global value rather than failing the load. A push check's
  // interval is how often its job runs, up to a week (#775); any other
  // check's is at most an hour (checkMinutes).
  interval: z.number().int().min(1).max(PUSH_MAX_MINUTES).optional().catch(undefined),
  timeout: z.number().int().min(1).max(60).optional().catch(undefined),
  retries: z.number().int().min(0).max(5).optional().catch(undefined),
  // Render only for the admin session; readPublicConfig() (lib/api-auth.ts)
  // filters flagged items out of every public surface. Monitoring and alerts
  // ignore the flag.
  private: storedPrivate.default(false),
  // Who else sees it while private (#423); absent means admins only.
  audience: audienceSchema.optional().catch(undefined),
  // The group it belongs to (#299), by id; "" for none.
  group: z.string().catch("").default(""),
  // Free-text labels an apps widget can filter on (#299).
  tags: z.array(z.unknown()).catch([]).default([]).transform(cleanTags)
    .register(writtenAs, { as: z.array(z.string().max(MAX_TAG_LENGTH)).max(MAX_TAGS) }),
  // Wake-on-LAN (#546): the machine's MAC address ("aa:bb:cc:dd:ee:ff"),
  // which gives the admin's command palette a Wake for it, and where the
  // magic packet goes ("" = 255.255.255.255, the local broadcast). Neither
  // reaches a visitor, and a backup without secrets leaves them out.
  mac: z.string().catch("").default("").register(secretFields, { redact: "blank" }),
  wakeAddress: z.string().catch("").default("").register(secretFields, { redact: "blank" }),
  // The integration that reads this app's service (#1231), by id, for its
  // card to show some of the figures its tile has; which ones, none being
  // the kind's own first few; and who gets them, in the words of a tile's
  // `visibility`, admins alone unless it's set. Left out, there are none. No
  // page's config has any of the three, nor that they're set ("omit"), and
  // every backup does.
  integration: integrationRef.optional().catch(undefined).register(secretFields, { redact: "omit" }),
  figures: z.array(z.unknown()).transform(cleanFigures).register(writtenAs, { as: z.array(figureKey).max(MAX_FIGURES) }).optional().catch(undefined).register(secretFields, { redact: "omit" }),
  figuresFor: z.enum(CARD_AUDIENCES).optional().catch(undefined).register(secretFields, { redact: "omit" }),
}).refine((a) => !needsUrl(a), { message: NEEDS_URL, path: ["url"] }).register(writtenAs, {
  rules: {
    if: { properties: { checkType: { const: "push" } }, required: ["checkType"] },
    else: { properties: { url: { type: "string", minLength: 1 } }, required: ["url"] },
  },
});

export const bookmarkItemSchema = z.object({
  id: z.string(),
  // The group it's listed under (#299), by id. Was the free-text `category`
  // before 3.0 (the migration turns categories into groups).
  group: z.string().catch("").default(""),
  name: z.string().min(1),
  url: httpUrl,
  icon: z.string().default(""),
  // Render only for the admin session, same contract as the app flag above.
  private: storedPrivate.default(false),
  audience: audienceSchema.optional().catch(undefined),
});

export type AppItem = z.infer<typeof appItemSchema>;

// The apps that get status checks (#296): every list a check, a status dot
// or a status-page row comes from goes through this.
export function monitoredApps<T extends { monitor?: boolean }>(apps: T[]): T[] {
  return apps.filter((a) => a.monitor !== false);
}

// How often an app is checked, in minutes: its own interval, else the
// global one. A check runs at most an hour apart; a push check, whose
// interval is how often its job runs (up to a week, #775), is looked at on
// the global interval, so a missed run shows within minutes of being due.
export const CHECK_MAX_MINUTES = 60;
export function checkMinutes(app: { checkType?: string; interval?: number }, globalMinutes: number | undefined): number {
  const global = globalMinutes ?? 5;
  const own = app.interval ?? global;
  return app.checkType === "push" ? Math.min(own, global) : Math.min(own, CHECK_MAX_MINUTES);
}

// The apps a board can show (#662): every list of apps to open (a card,
// the favorites, the search) goes through this; a check alone is in none,
// nor is one with no address to open (#775), whatever its switch says.
export function onABoard(app: { onBoards?: boolean; url?: string }): boolean {
  return app.onBoards !== false && app.url?.trim() !== "";
}
export function boardApps<T extends { onBoards?: boolean; url?: string }>(apps: T[]): T[] {
  return apps.filter(onABoard);
}
export type BookmarkItem = z.infer<typeof bookmarkItemSchema>;

// "Create" schemas (POST): required fields are required, everything else is
// genuinely optional and defaults are fine here since we're building a
// brand-new full row, not merging into an existing one.
// Wake-on-LAN's fields as typed (#546): a MAC address however it's written,
// stored the one way, and an IPv4 broadcast address; either may be empty.
const macInput = z
  .string()
  .transform(normalizeMac)
  .refine((v) => v === "" || isMac(v), "A MAC address is six pairs of hex digits, like aa:bb:cc:dd:ee:ff");
// A check's own address as typed (#1406): blank, or a web address.
const checkUrlInput = z
  .string()
  .trim()
  .refine((v) => v === "" || isWebAddress(v), "The address to check has to start with http:// or https://");
// A DNS check's name as typed (#780): blank, or a name like home.lan.
const dnsNameInput = z
  .string()
  .trim()
  .superRefine((v, ctx) => {
    const problem = v === "" ? null : dnsNameProblem(v);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
const wakeAddressInput = z
  .string()
  .trim()
  .refine((v) => v === "" || isIpv4(v), "A broadcast address is an IPv4 address, like 192.168.1.255");

// A new app or bookmark that doesn't say who sees it is the members' (#720):
// every signed-in account and no signed-out visitor, so nothing new is public
// by accident, whether the editor, the setup, discovery, an import or a
// script made it. The stored flag still defaults to false, so every item
// already in a config keeps what it was.
function membersByDefault<T extends { private?: boolean; audience?: Audience | null }>(v: T): T & { private: boolean } {
  return v.private === undefined ? { ...v, private: true, audience: v.audience ?? MEMBERS } : { ...v, private: v.private };
}

export const appInputSchema = z
  .object({
    name: z.string().min(1),
    subtitle: z.string().optional().default(""),
    url: appUrl.optional().default(""),
    icon: z.string().optional().default(""),
    expectStatus: z.string().optional().default(""),
    checkType: z.enum(CHECK_TYPE_KEYS).optional().default("http"),
    checkUrl: checkUrlInput.optional().default(""),
    port: z.number().int().min(1).max(65535).optional(),
    keyword: z.string().optional().default(""),
    dnsName: dnsNameInput.optional().default(""),
    jsonQuery: jsonQuery.optional().default(""),
    certWarnDays: z.number().int().min(1).max(365).optional(),
    monitor: z.boolean().optional().default(true),
    onBoards: z.boolean().optional().default(true),
    interval: z.number().int().min(1).max(PUSH_MAX_MINUTES).optional(),
    timeout: z.number().int().min(1).max(60).optional(),
    retries: z.number().int().min(0).max(5).optional(),
    private: z.boolean().optional(),
    audience: audienceInputSchema.nullable().optional(),
    groupName: groupNameInput.optional().default(""),
    tags: tagsInput.optional().default([]),
    mac: macInput.optional().default(""),
    wakeAddress: wakeAddressInput.optional().default(""),
    integration: integrationRef.optional(),
    figures: figuresInput.optional(),
    figuresFor: z.enum(CARD_AUDIENCES).optional(),
  })
  // Only a push check's interval (how often its job runs) goes past an hour.
  .refine((v) => v.checkType === "push" || v.interval === undefined || v.interval <= CHECK_MAX_MINUTES, {
    message: `Interval must be a whole number from 1 to ${CHECK_MAX_MINUTES}`,
    path: ["interval"],
  })
  .refine((v) => !needsUrl(v), { message: NEEDS_URL, path: ["url"] })
  .transform(membersByDefault);

export const bookmarkInputSchema = z
  .object({
    groupName: groupNameInput.min(1),
    name: z.string().min(1),
    url: httpUrl,
    icon: z.string().optional().default(""),
    private: z.boolean().optional(),
    audience: audienceInputSchema.nullable().optional(),
  })
  .transform(membersByDefault);

// Two people changing one item (#1529): `was`, the item as whoever sends this
// had it, as GET gives it, so that a field changed elsewhere since isn't put
// back; and `restoreAt`, where in the list to add it again if it has been
// deleted meanwhile. Neither is an item's own, nor checked as one: what it was
// may be what's being put right.
const sentFrom = {
  was: z.record(z.string(), z.unknown()).optional(),
  restoreAt: z.number().int().min(0).optional(),
};

export const appUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  subtitle: z.string().optional(),
  // Checked against the app as it will be once merged (updateApp).
  url: appUrl.optional(),
  icon: z.string().optional(),
  expectStatus: z.string().optional(),
  checkType: z.enum(CHECK_TYPE_KEYS).optional(),
  checkUrl: checkUrlInput.optional(),
  // null clears an optional setting back to its default (an omitted field
  // keeps the stored value, since updates merge).
  port: z.number().int().min(1).max(65535).nullable().optional(),
  keyword: z.string().optional(),
  dnsName: dnsNameInput.optional(),
  jsonQuery: jsonQuery.optional(),
  certWarnDays: z.number().int().min(1).max(365).nullable().optional(),
  monitor: z.boolean().optional(),
  onBoards: z.boolean().optional(),
  interval: z.number().int().min(1).max(PUSH_MAX_MINUTES).nullable().optional(),
  timeout: z.number().int().min(1).max(60).nullable().optional(),
  retries: z.number().int().min(0).max(5).nullable().optional(),
  private: z.boolean().optional(),
  // null clears it, back to admins only (#423).
  audience: audienceInputSchema.nullable().optional(),
  groupName: groupNameInput.optional(),
  tags: tagsInput.optional(),
  mac: macInput.optional(),
  wakeAddress: wakeAddressInput.optional(),
  integration: integrationRef.nullable().optional(),
  figures: figuresInput.nullable().optional(),
  figuresFor: z.enum(CARD_AUDIENCES).nullable().optional(),
  ...sentFrom,
});

export const bookmarkUpdateSchema = z.object({
  groupName: groupNameInput.min(1).optional(),
  name: z.string().min(1).optional(),
  url: httpUrl.optional(),
  icon: z.string().optional(),
  private: z.boolean().optional(),
  audience: audienceInputSchema.nullable().optional(),
  ...sentFrom,
});

// Undo a delete (#307): put the deleted row back whole — same id, so status
// history, outage notes and visitors' favorites still match — at the index it
// was removed from.
export const appRestoreSchema = z.object({
  item: appItemSchema,
  index: z.number().int().min(0),
});

export const bookmarkRestoreSchema = z.object({
  item: bookmarkItemSchema,
  index: z.number().int().min(0),
});

// Several deleted rows put back at once (#594), each at its old index.
export const appsRestoreSchema = z.object({ items: z.array(appRestoreSchema).min(1).max(500) });
export const bookmarksRestoreSchema = z.object({ items: z.array(bookmarkRestoreSchema).min(1).max(500) });

// Who sees the listed items, changed for all of them at once (#594): as one
// item's editor sends it, `private`, and the audience of a private item
// shared with chosen people (null clears a stored one).
const bulkVisibility = {
  private: z.boolean().optional(),
  audience: audienceInputSchema.nullable().optional(),
};

// Bulk-assign apps (#299): move the listed apps to a group ("" for none),
// add tags to each, change who sees them (#594), and/or put them on boards
// or take them off (#662).
export const appsBulkSchema = z
  .object({
    ids: z.array(z.string()).min(1).max(500),
    groupName: groupNameInput.optional(),
    addTags: tagsInput.optional(),
    onBoards: z.boolean().optional(),
    ...bulkVisibility,
  })
  .refine((v) => v.groupName !== undefined || (v.addTags?.length ?? 0) > 0 || v.private !== undefined || v.onBoards !== undefined, {
    message: "Nothing to change",
  });

// The same for bookmarks (#594): a group (a bookmark always has one) and
// who sees them.
export const bookmarksBulkSchema = z
  .object({
    ids: z.array(z.string()).min(1).max(500),
    groupName: groupNameInput.min(1).optional(),
    ...bulkVisibility,
  })
  .refine((v) => v.groupName !== undefined || v.private !== undefined, { message: "Nothing to change" });

// Delete the listed items at once (#594).
export const bulkDeleteSchema = z.object({ ids: z.array(z.string()).min(1).max(500) });

// Reorder (PATCH): an ordered list of existing ids.
export const reorderSchema = z.object({
  ids: z.array(z.string()),
});
