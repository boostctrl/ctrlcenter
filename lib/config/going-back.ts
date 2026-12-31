// Going back to a dated copy of the config (#1413): what comes back from it,
// what stays as it is now, and what that would change, in words for whoever is
// about to. Pure: the store reads and writes the files.
//
// What decides who or what gets in stays as it is now, whatever the copy says:
// the accounts and all they sign in with, the groups and the permission sets,
// the sign-in methods, who the Media page is open to, what lets another
// program in (the MCP switch, the inbound webhooks and their tokens, the push
// checks'). A service takes actions only where it did then and does now. What
// the copy only names, the fonts' files, stays too, and whether the first setup
// is done. Everything else is as it was, including who each board, card, app
// and bookmark is for: that's said before it's done. ./what-stays.ts does the
// same in the copy's text, for what this version can't read there.
import { isDeepStrictEqual } from "node:util";
import { accountGroups } from "../account-groups";
import { accountNames, accountsOf } from "../accounts";
import { uniqueChannelLabels } from "../alert-channels";
import { isSealed } from "../config-crypto";
import { andList } from "../format";
import { keepMediaWho } from "../permissions";
import { newPushToken } from "../push";
import {
  alertChannelSchema,
  mapCredentials,
  mapIntegrationSecrets,
  restoreSecrets,
  webhookButtonSchema,
  WEBHOOK_SERVICES,
  widgetInstanceSchema,
  type AlertChannel,
  type AppItem,
  type Audience,
  type Config,
  type Integration,
  type Settings,
} from "../schema";
import { integrationLabels } from "../services/ids";
import { instanceLabels } from "../widgets/labels";
import { moreSeen, type MoreSeen } from "./more-seen";
import type { UnknownKey } from "./unknown";
import { LISTS, type UnreadEntry } from "./unread";

// Names of one kind of thing: "Apps", and which.
export type Named = { what: string; names: string[] };
export type CopyChanges = {
  // The file as it is: there's nothing to go back for.
  same: boolean;
  // Deleted since: they'd be back.
  back: Named[];
  // Added since: they'd be gone.
  gone: Named[];
  // Here in both, and different: they'd be as they were.
  changed: Named[];
  // What more people would see than do now, and who (lib/config/more-seen.ts).
  wider: MoreSeen[];
  // Of all that comes back, whose stored passwords and keys do too.
  credentials: string[];
  // What wants doing after, or doesn't come back whole: a sentence each.
  notes: string[];
  // Whether what's in the file now for another version goes (#1459): only the
  // version kept before going back has it then.
  dropsUnknown: boolean;
};

const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x]));

// An audience with only the accounts and groups there are now: naming one that
// was removed would make a group again, or be waiting for whoever is next to
// get an account's name.
function withoutGone(item: { audience?: Audience }, users: ReadonlySet<string>, groups: ReadonlySet<string>): string[] {
  const { audience } = item;
  if (!audience) return [];
  const gone = [...(audience.users ?? []).filter((u) => !users.has(u)), ...(audience.groups ?? []).filter((g) => !groups.has(g))];
  if (gone.length === 0) return [];
  item.audience = {
    ...audience,
    ...(audience.users ? { users: audience.users.filter((u) => users.has(u)) } : {}),
    ...(audience.groups ? { groups: audience.groups.filter((g) => groups.has(g)) } : {}),
  };
  return gone;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// Whether a stored password or key would go where today's goes: the same kind
// of service at the same address. An address no key here opens is no other: it
// comes from today's, with the password.
const PLACE = ["type", "url", "host", "port"];
function samePlace(then: unknown, now: unknown): boolean {
  if (!isRecord(then) || !isRecord(now)) return false;
  const headers = (v: Record<string, unknown>) => (Array.isArray(v.headers) ? v.headers.map((h) => (h as { name?: unknown }).name) : []);
  return (
    PLACE.every((k) => then[k] === now[k] || (typeof then[k] === "string" && isSealed(then[k]))) &&
    (then.smtp === undefined || samePlace(then.smtp, now.smtp)) &&
    isDeepStrictEqual(headers(then), headers(now))
  );
}

// The config `then`, a copy's, as it would be here, and what wants saying of
// that.
export function goingBackTo(then: Config, now: Config): { config: Config; notes: string[] } {
  const next = structuredClone(then);
  const notes: string[] = [];

  next.auth = structuredClone(now.auth);
  next.fonts = structuredClone(now.fonts);
  const s = next.settings;
  s.signIn = structuredClone(now.settings.signIn);
  s.mcp = { ...now.settings.mcp };
  s.media.who = now.settings.media.who;
  s.setupComplete = now.settings.setupComplete;
  s.setupStep = now.settings.setupStep;
  s.webhooks.enabled = now.settings.webhooks.enabled;
  for (const w of WEBHOOK_SERVICES) {
    s.webhooks[w].enabled = now.settings.webhooks[w].enabled;
    s.webhooks[w].token = now.settings.webhooks[w].token;
  }
  keepMediaWho(next);

  // An integration's inbound webhook, and a push check's address: the one it
  // has now. Something deleted since had its own withdrawn with it, and gets
  // no old one back.
  const integrations = byId(now.integrations);
  const labels = integrationLabels(next.integrations);
  const off: string[] = [];
  next.integrations = next.integrations.map((i) => {
    const has = integrations.get(i.id)?.webhook;
    if (!has && !i.webhook) return i;
    if (!has && i.webhook?.enabled) off.push(labels[i.id]);
    return { ...i, webhook: { ...(i.webhook ?? has!), enabled: has?.enabled ?? false, token: has?.token ?? "" } };
  });
  if (off.length > 0) notes.push(`${andList(off)}: inbound webhooks come back turned off. Turn each on again, and give the service its new address.`);
  const apps = byId(now.apps);
  const pushed: string[] = [];
  next.apps = next.apps.map((a): AppItem => {
    const has = apps.get(a.id)?.pushToken;
    if (has) return { ...a, pushToken: has };
    if (a.checkType !== "push") return { ...a, pushToken: "" };
    pushed.push(a.name);
    return { ...a, pushToken: newPushToken() };
  });
  if (pushed.length > 0) notes.push(`${andList(pushed)}: the push check gets a new address. Put it in the job that reports to it.`);

  // Stored passwords and keys no key here opens: the ones there are now, for
  // what they're sent to now.
  const fill = <T extends { id: string }>(was: readonly { id: string }[], restore: (x: T, o: unknown) => T) => {
    const here = byId(was);
    return (x: T): T => (samePlace(x, here.get(x.id)) ? restore(x, here.get(x.id)) : x);
  };
  const { alerts, webhooks } = next.settings;
  alerts.channels = alerts.channels.map(fill(now.settings.alerts.channels, (c, was) => restoreSecrets(alertChannelSchema, c, was, isSealed)));
  webhooks.buttons = webhooks.buttons.map(fill(now.settings.webhooks.buttons, (b, was) => restoreSecrets(webhookButtonSchema, b, was, isSealed)));
  const filled: Config = {
    ...next,
    widgets: next.widgets.map(fill(now.widgets, (w, was) => restoreSecrets(widgetInstanceSchema, w, was, isSealed))),
    integrations: next.integrations.map(fill(now.integrations, (i, was) => mapIntegrationSecrets(i, (v, o) => (isSealed(v) && o !== undefined ? o : v), was as Integration))),
  };
  // Actions that were on then stay on where they are on now, for a service that's
  // still reached at the same address with the same key, as when an integration
  // is edited (app/api/integrations): turning them on asks for a second factor.
  // Off then, they're off.
  const still = (i: Integration, was: Integration | undefined) => was?.allowActions === true && was.type === i.type && (["url", "username", "password", "apiKey", "allowInsecureTls"] as const).every((k) => i[k] === was[k]);
  const quiet: string[] = [];
  filled.integrations = filled.integrations.map((i) => {
    const was = integrations.get(i.id);
    const allowActions = i.allowActions && still(i, was);
    if (!allowActions && (was ? was.allowActions : i.allowActions)) quiet.push(labels[i.id]);
    return { ...i, allowActions };
  });
  if (quiet.length > 0) notes.push(`${andList(quiet)}: dashboard actions come back turned off. Turn them on again under Integrations.`);

  // Safeguards that were off then.
  const buttons = byId(now.settings.webhooks.buttons);
  const asked = webhooks.buttons.filter((b) => !b.confirm && buttons.get(b.id)?.confirm).map((b) => b.name || b.id);
  if (asked.length > 0) notes.push(`${andList(asked)}: ${asked.length === 1 ? "this button runs" : "these buttons run"} without asking first, as then.`);
  const unchecked = filled.integrations.filter((i) => i.allowInsecureTls && !integrations.get(i.id)?.allowInsecureTls).map((i) => labels[i.id]);
  if (unchecked.length > 0) notes.push(`${andList(unchecked)}: ${unchecked.length === 1 ? "its certificate isn't" : "their certificates aren't"} checked, as then.`);

  const shut = credentialsOf(filled).filter((c) => c.held.some(isSealed));
  if (shut.length > 0) notes.push(`${andList(shut.map((c) => c.name))}: the stored passwords and keys were encrypted with a key that isn't here. Enter them again.`);

  const users = new Set(accountsOf(now.auth).map((u) => u.id));
  const names = accountNames([...accountsOf(now.auth), ...accountsOf(then.auth).filter((u) => !users.has(u.id))]);
  const groups = new Set(accountGroups(now));
  for (const item of [...filled.boards, ...filled.apps, ...filled.bookmarks]) {
    const gone = withoutGone(item, users, groups);
    if (gone.length > 0) notes.push(`${item.name} was for ${andList(gone.map((id) => names.get(id) ?? id))} too, removed or renamed since. Look at who sees it.`);
  }
  if (now.settings.hideFromSearchEngines && !s.hideFromSearchEngines) notes.push("Search engines are asked not to list the site now, and wouldn't be any more.");
  for (const f of then.fonts) if (!now.fonts.some((o) => o.id === f.id)) notes.push(`The font ${f.name} was deleted since, and doesn't come back.`);
  return { config: filled, notes };
}

// What sends stored passwords and keys, by name, with those of each: the
// inbound ones are today's, whatever the copy has.
function credentialsOf(config: Config): { key: string; name: string; held: string[] }[] {
  const out: { key: string; name: string; held: string[] }[] = [];
  const collect = (key: string, name: string, walk: (fn: (v: string) => string) => unknown) => {
    const held: string[] = [];
    walk((v) => (held.push(v), v));
    if (held.some((v) => v !== "")) out.push({ key, name, held });
  };
  const integrations = integrationLabels(config.integrations);
  for (const i of config.integrations) collect(`i:${i.id}`, integrations[i.id], (fn) => mapIntegrationSecrets({ ...i, webhook: undefined }, fn));
  const cards = instanceLabels(config.widgets, integrations);
  for (const w of config.widgets) collect(`w:${w.id}`, cards[w.id], (fn) => mapCredentials(widgetInstanceSchema, w, fn));
  const channels = uniqueChannelLabels(config.settings.alerts.channels);
  for (const c of config.settings.alerts.channels) collect(`c:${c.id}`, channels.get(c.id)!, (fn) => mapCredentials(alertChannelSchema, c, fn));
  for (const b of config.settings.webhooks.buttons) collect(`b:${b.id}`, b.name || b.id, (fn) => fn(b.url));
  return out;
}

// What each setting is called in the admin; null for one that stays as it is
// now, is said as a list of its own, or does nothing any more.
const SETTINGS: Record<keyof Settings, string | null> = {
  title: "Page title",
  favicon: "Favicon",
  timezone: "Default time zone",
  timeFormat: "Clock",
  weekStart: "Weeks start on",
  openApps: "Open apps in",
  siteUrl: "Site address",
  hideFromSearchEngines: "Search engines",
  theme: "Default theme",
  visitorTheming: "What visitors can change",
  statusStyle: "App status",
  themeSchedule: "Day and night",
  layout: "UI scale and spacing",
  settingsButton: null,
  statusChecks: "Status checks",
  statusInterval: "Uptime check interval",
  statusDefaultRange: "Default status range",
  search: "Search",
  siteBar: "Site bar",
  integrationOrder: "Order of integrations",
  mcp: null,
  weather: "Weather",
  calendarPage: "Calendar page",
  media: "Media page",
  alerts: "Alerts",
  announcement: "Site banner",
  statusAnnouncements: null,
  webhooks: "Inbound webhooks",
  setupComplete: null,
  setupStep: null,
  signIn: null,
};

// What `next` in place of `now` would change, by name and never by value.
export function changesOf(now: Config, next: Config, notes: string[] = []): CopyChanges {
  const out: CopyChanges = { same: false, back: [], gone: [], changed: [], wider: moreSeen(now, next), credentials: [], notes, dropsUnknown: false };
  const add = (list: Named[], what: string, names: string[]) => {
    if (names.length > 0) list.push({ what, names });
  };
  const orders: string[] = [];
  // One list of things told apart by `id`, now and then, and what each is
  // called in each.
  const compare = <T extends object>(what: string, was: readonly T[], will: readonly T[], id: (x: T) => string, nameWas: (x: T) => string, nameWill: (x: T) => string) => {
    const a = new Map(was.map((x) => [id(x), x]));
    const b = new Map(will.map((x) => [id(x), x]));
    add(out.back, what, will.filter((x) => !a.has(id(x))).map(nameWill));
    add(out.gone, what, was.filter((x) => !b.has(id(x))).map(nameWas));
    const both = will.filter((x) => a.has(id(x)));
    // One renamed since, by both: what it was then, and is now.
    const called = (x: T) => {
      const [then, today] = [nameWill(x), nameWas(a.get(id(x))!)];
      return then === today ? then : `${then}, now ${today}`;
    };
    add(out.changed, what, both.filter((x) => !same(x, a.get(id(x)))).map(called));
    const order = (list: readonly T[], other: ReadonlyMap<string, T>) => list.map(id).filter((k) => other.has(k));
    if (!isDeepStrictEqual(order(was, b), order(will, a))) orders.push(what.toLowerCase());
  };
  const itsId = (x: { id: string }) => x.id;
  const itsName = (x: { id: string; name: string }) => x.name || x.id;
  const services = { was: integrationLabels(now.integrations), will: integrationLabels(next.integrations) };
  const cards = { was: instanceLabels(now.widgets, services.was), will: instanceLabels(next.widgets, services.will) };
  compare("Apps", now.apps, next.apps, itsId, itsName, itsName);
  compare("Bookmarks", now.bookmarks, next.bookmarks, itsId, itsName, itsName);
  compare("Groups", now.groups, next.groups, itsId, itsName, itsName);
  compare("Boards", now.boards, next.boards, itsId, itsName, itsName);
  compare("Cards", now.widgets, next.widgets, itsId, (w) => cards.was[w.id], (w) => cards.will[w.id]);
  compare("Integrations", now.integrations, next.integrations, itsId, (i: Integration) => services.was[i.id], (i: Integration) => services.will[i.id]);
  const themeKey = (t: Config["themes"][number]) => t.key ?? t.builtin ?? t.name ?? "";
  const themeName = (t: Config["themes"][number]) => t.name ?? t.builtin ?? t.key ?? "";
  compare("Themes", now.themes, next.themes, themeKey, themeName, themeName);
  const channels = { was: uniqueChannelLabels(now.settings.alerts.channels), will: uniqueChannelLabels(next.settings.alerts.channels) };
  compare("Alert channels", now.settings.alerts.channels, next.settings.alerts.channels, itsId, (c: AlertChannel) => channels.was.get(c.id)!, (c: AlertChannel) => channels.will.get(c.id)!);
  compare("Outbound buttons", now.settings.webhooks.buttons, next.settings.webhooks.buttons, itsId, itsName, itsName);
  const notice = (a: Settings["statusAnnouncements"][number]) => a.title || a.id;
  compare("Announcements", now.settings.statusAnnouncements, next.settings.statusAnnouncements, itsId, notice, notice);

  const bare = (s: Settings) => ({ ...s, alerts: { ...s.alerts, channels: [] }, webhooks: { ...s.webhooks, buttons: [] } });
  const [a, b] = [bare(now.settings), bare(next.settings)];
  add(out.changed, "Settings", Object.entries(SETTINGS).flatMap(([key, called]) => (called && !same(a[key as keyof Settings], b[key as keyof Settings]) ? [called] : [])));

  add(out.changed, "Order of", orders);
  const had = new Map(credentialsOf(now).map((c) => [c.key, c.held]));
  // One that can't be opened is in a note of its own.
  out.credentials = credentialsOf(next)
    .filter((c) => !c.held.some(isSealed) && !isDeepStrictEqual(c.held, had.get(c.key)))
    .map((c) => c.name);
  return out;
}

// Alike as they'd be written: a key left out is one that's undefined.
const same = (a: unknown, b: unknown): boolean => isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));

// What a file holds that isn't in the config read from it: the keys this
// version doesn't know (#1459), and what it can't read (#885), as `file` has
// each.
export type Unlisted = { file: unknown; unknown: UnknownKey[]; unread: UnreadEntry[] };

const at = (v: unknown, path: readonly (string | number)[]): unknown => path.reduce<unknown>((o, k) => (isRecord(o) || Array.isArray(o) ? (o as Record<string | number, unknown>)[k] : undefined), v);
const rowsOf = (file: unknown, key: string): unknown[] => {
  const rows = at(file, key.split("."));
  return Array.isArray(rows) ? rows : [];
};
const idOf = (row: unknown) => (isRecord(row) ? row.id : undefined);

// What changes of those, added to `changes`. A row that comes or goes is said as
// that, with all that's in it.
export function addUnlisted(changes: CopyChanges, now: Unlisted, next: Unlisted): void {
  // Each by name, with what it holds for telling whether it's the same.
  const unknown = (here: Unlisted, there: Unlisted) =>
    here.unknown.flatMap(({ what, at: path }) => {
      const list = LISTS.find((l) => path.length > l.key.split(".").length + 1 && l.key.split(".").every((k, i) => path[i] === k));
      const id = list && idOf(at(here.file, path.slice(0, list.key.split(".").length + 1)));
      return list && !rowsOf(there.file, list.key).some((r) => idOf(r) === id) ? [] : [{ what, holds: at(here.file, path) }];
    });
  const unread = (here: Unlisted) =>
    here.unread.map(({ what, at: path }) => {
      const list = LISTS.find((l) => what.startsWith(`${l.label} "`));
      return { what, holds: path ? at(here.file, path) : list ? rowsOf(here.file, list.key).filter((r) => what === `${list.label} "${String(idOf(r))}"`) : at(here.file, what.split(".")) };
    });
  const compare = (called: string, was: { what: string; holds: unknown }[], will: { what: string; holds: unknown }[]) => {
    const held = (list: typeof was) => {
      const out = new Map<string, unknown[]>();
      for (const { what, holds } of list) out.set(what, [...(out.get(what) ?? []), holds]);
      return out;
    };
    const [a, b] = [held(was), held(will)];
    const add = (list: Named[], names: string[]) => void (names.length > 0 && list.push({ what: called, names }));
    add(changes.back, [...b.keys()].filter((k) => !a.has(k)));
    add(changes.gone, [...a.keys()].filter((k) => !b.has(k)));
    add(changes.changed, [...b.keys()].filter((k) => a.has(k) && !same(a.get(k), b.get(k))));
    return [...a.keys()].some((k) => !b.has(k));
  };
  const drops = compare("Settings this version doesn't know", unknown(now, next), unknown(next, now));
  const loses = compare("Entries this version can't read", unread(now), unread(next));
  changes.dropsUnknown = drops || loses;
}
