// What the site bar's search finds as you type (#640): the apps, bookmarks,
// boards and pages this person can open, in groups, and what Enter does: a
// bang, the top match, or a search of the web. An admin's finds the admin's
// pages and settings too (#669), first on the admin's own pages, where it
// takes the place of the sidebar's "Jump to a setting". Pure, so the bar and
// its tests share it.
import { appBangMap, buildSearchUrl, engineLabel, parseBang, resolveBang, type SearchConfig } from "./search";
import { JUMP_TARGETS, LAYOUT_EDITOR, jumpHref, jumpMatches, jumpWhy, type JumpTarget } from "./admin-search";
import type { PaletteAction } from "./palette";
import { BASE_THEMES } from "./theme";
import { ROW_PARAM, type AccountRow } from "./account-page";

export type SearchApp = { id: string; name: string; subtitle: string; url: string; icon: string; tags: string[] };
export type SearchBookmark = { id: string; name: string; url: string; icon: string; group: string };
// `words`: other names people look for a page by, from their start. `asked`:
// more of them, found by the whole search alone: "back" isn't "background"
// yet, and as likely an app's or the web's.
// `at`: the row of the page each is about, where one is (lib/account-page.ts),
// for the keyboard to land on; `row`: the one for anything else it's found by.
export type SearchPlace = { id: string; name: string; href: string; icon?: string; words?: string; asked?: readonly string[]; row?: AccountRow; at?: Partial<Record<AccountRow, readonly string[]>> };

// A page's address with the row a search is about.
const landingHref = (p: SearchPlace, q: string): string => {
  const row = (Object.keys(p.at ?? {}) as AccountRow[]).find((r) => p.at?.[r]?.includes(q)) ?? p.row;
  return row ? `${p.href}&${ROW_PARAM}=${row}` : p.href;
};

// Your look, by the names people look for it by (#937): "palette", "theme
// builder" and a palette's own name found nothing, and the menu's Customize,
// which sounds like it, hides and pins cards. `all`: colors can be changed
// there, not only a theme picked. The fonts, the text's size and the density are
// there too, which only an admin's search found (#1302): everyday words, so by
// the whole of one.
export const lookPlace = (all: boolean): SearchPlace => ({
  id: "look",
  name: all ? "Theme and colors" : "Theme",
  href: "/account?section=look",
  words: `look appearance themes dark light mode${all ? " theme builder palettes colours wallpaper" : ""}`,
  row: "theme",
  at: { top: ["look", "appearance"], mode: ["dark", "light", "mode", "dark mode", "light mode"], motion: ["motion", "animations"], "text-size": ["text size"], density: ["density"] },
  asked: ["text size", "motion", "animations", ...(all ? ["font", "fonts", "typeface", "heading font", "density", "scene", "scenes", "background", "card design", "icon style"] : [])],
});

// Preferences, which a member who looked for "clock" or "24-hour" wasn't
// offered (#1260): an admin's search finds the site's own as well.
export const PREFERENCES_PLACE: SearchPlace = {
  id: "preferences",
  name: "Preferences",
  href: "/account?section=preferences",
  words: "24-hour 12-hour",
  row: "top",
  at: {
    clock: ["24-hour", "12-hour", "clock", "24 hour", "12 hour", "24 hour clock", "24h", "time", "time format", "clock format"],
    "time-zone": ["timezone", "time zone"],
    units: ["units", "celsius", "fahrenheit", "metric", "imperial"],
    "week-start": ["week start", "first day of the week"],
    "open-apps": ["new tab", "same tab"],
    weather: ["location"],
  },
  asked: ["clock", "timezone", "24 hour", "12 hour", "24 hour clock", "24h", "time", "time zone", "time format", "clock format", "units", "celsius", "fahrenheit", "metric", "imperial", "week start", "first day of the week", "new tab", "same tab", "location"],
};

// Where a board of their own is made (#643), for whoever signs in: "my board"
// found nothing until there was one (#1256).
export const DASHBOARD_PLACE: SearchPlace = {
  id: "your-dashboard",
  name: "Your dashboard",
  href: "/account?section=dashboard",
  words: "my board",
  row: "top",
  at: { "start-board": ["start board"], "my-board": ["my board", "own board", "personal board", "my own board"] },
  asked: ["start board", "own board", "personal board", "my own board"],
};

// How they sign in, for a member: an admin's search has each of these by name
// (lib/admin-search.ts), and theirs found none of them.
export const SIGN_IN_PLACE: SearchPlace = {
  id: "your-sign-in",
  name: "Your password and sign-in",
  href: "/account?section=sign-in",
  words: "change my password two-factor two factor authentication authenticator app 2fa totp recovery backup codes passkeys fingerprint face security key sign in",
};

// And where they're signed in, which an admin's search has too.
export const SESSIONS_PLACE: SearchPlace = {
  id: "your-sessions",
  name: "Where you're signed in",
  href: "/account?section=sessions",
  words: "my sessions devices signed in sign out everywhere else log out other devices lost phone",
};

// Status, by what people look for when something doesn't work: "wifi" and
// "down" were offered a search of the web alone. By the whole of one, as
// "down" is the start of "downloads".
export const STATUS_PLACE: SearchPlace = {
  id: "status",
  name: "Status",
  href: "/status",
  asked: ["down", "is it down", "is anything down", "outage", "outages", "offline", "not working", "isn't working", "broken", "problem", "problems", "maintenance", "incident", "incidents", "uptime", "internet", "the internet", "no internet", "wifi", "wi-fi", "network"],
};

// Customize, on the board they're on, or else their home board (#1392):
// neither its name nor what people call it found it. `edits`: the layout
// editor is there too, among an admin's settings, and is what "edit" and
// "layout" mean for them.
const customizePlace = (here: string, edits: boolean): SearchPlace => ({
  id: "customize",
  name: "Customize",
  href: customizeHref(here),
  words: `customise this dashboard board${edits ? "" : " edit layout arrange rearrange"}`,
  asked: ["hide", "hide an app", "hide apps", "hide a card", "hide cards", "pin", "pin an app", "pin apps"],
});

// A board with Customize open on it, for them alone.
export const customizeHref = (board: string) => `${board}?customize=1`;

export type SearchIndex = {
  apps: SearchApp[];
  bookmarks: SearchBookmark[];
  boards: SearchPlace[];
  pages: SearchPlace[];
  // Status's announcements, on now or to come, by their titles and what they
  // say: "wifi" finds "The wifi is off on Saturday morning".
  notices?: { id: string; title: string; body: string }[];
  search: SearchConfig;
  // An admin's search runs actions too (#546), read when the search opens.
  actions?: boolean;
  // An admin's finds the admin's pages and settings (#669); `first` on an
  // admin page, where they are what is looked for.
  // The admin's own integrations and channels (#784), by name.
  admin?: { first: boolean; own?: JumpTarget[] };
  // The board it's on (#1392), at `here`: Customize, and where they can edit
  // it, its layout editor. `away`: on another page, it's their home board.
  board?: { here: string; edits: boolean; away?: boolean };
};

// The search field's name (#875): an admin's finds settings too, which the
// name left out.
export const searchFieldName = (admin: boolean): string =>
  admin ? "Search apps, bookmarks, boards and pages, and settings" : "Search apps, bookmarks, boards and pages";

// One result. An app, a bookmark, a bang or a web search opens in a new
// tab; a board or a page in this one.
export type SearchResult = {
  id: string;
  kind: "app" | "bookmark" | "board" | "page" | "bang" | "web" | "action" | "setting";
  label: string;
  // A detail beside the name: an app's subtitle, a bang's key.
  meta?: string;
  // Under the name, why it was found when the name doesn't say (#875): an
  // admin page found by what it's for.
  why?: string;
  href: string;
  // A setting's card on its admin page, landed on once it's open (#669).
  card?: string;
  icon?: string;
  // An alert channel's, drawn as a bell (#875).
  channel?: true;
  // An app, a bookmark or a search of the web: away from the site, in a new
  // tab unless they chose this one (#1407).
  newTab: boolean;
  // An action's (#546): what it runs, and whether it asks first.
  action?: PaletteAction;
  // Opens Customize on the board it's on (#1392), at that side of it, with no
  // page to go to. In a new tab, its address is `href`.
  side?: "me" | "everyone";
};
// `suggested`: actions the search didn't name, offered; Enter runs one only
// once it's been chosen (#656).
// `more`: how many matched past those listed (#875), which went unsaid.
export type SearchGroup = { name: string; results: SearchResult[]; suggested?: boolean; more?: number };

// How many of each kind a search lists, so one list can't push the others
// out of sight.
const MAX_PER_GROUP = 6;

const has = (q: string, ...fields: string[]) => fields.some((f) => f.toLowerCase().includes(q));

// "wifi" is "Wi-Fi".
const unhyphened = (s: string) => s.replace(/-/g, "");

// Whether a page's other words hold every word of a search, each from its
// start, once there's enough of it to mean one: "th" isn't "theme" yet.
const byWords = (q: string, words = "") => words !== "" && q.length > 2 && q.split(/\s+/).every((w) => ` ${words}`.includes(` ${w}`));

// The palette a search names, whole: a few letters of one ("san") are more
// likely an app's.
const paletteNamed = (q: string) => BASE_THEMES.find((p) => p.name.toLowerCase() === q)?.name;

// The first of a group's matches, and how many more there are.
function firstOf<T>(all: T[]): { list: T[]; more?: number } {
  return all.length > MAX_PER_GROUP ? { list: all.slice(0, MAX_PER_GROUP), more: all.length - MAX_PER_GROUP } : { list: all };
}

// The verbs an action starts with (lib/palette.ts): a search that starts
// with one and names a target lists the actions first, so "restart plex"
// restarts it rather than opening Plex. The verb alone ("request", "start")
// doesn't (#656): Enter would run whichever action came first, which the
// search never named.
const ACTION_VERBS = new Set(["start", "stop", "restart", "pause", "resume", "recheck", "delete", "approve", "decline", "run", "wake", "request"]);

// The boards and pages a search finds, after the announcements with it in
// them, which say more than the page they're on.
function placesFor(q: string, index: SearchIndex): SearchResult[] {
  return [
    ...(q.length > 2 ? (index.notices ?? []) : []).filter((n) => has(unhyphened(q), unhyphened(n.title), unhyphened(n.body))).map((n): SearchResult => ({ id: `notice:${n.id}`, kind: "page", label: n.title, meta: "Announcement", ...(has(unhyphened(q), unhyphened(n.title)) ? {} : { why: `Announcement: ${n.body}` }), href: "/status", newTab: false })),
    ...index.boards.filter((b) => has(q, b.name)).map((b): SearchResult => ({ id: `board:${b.id}`, kind: "board", label: b.name, meta: "Board", href: b.href, icon: b.icon, newTab: false })),
    ...[...index.pages, ...(index.board ? [customizePlace(index.board.here, index.board.edits)] : [])].flatMap((p): SearchResult[] => {
      const palette = p.words?.includes("palettes") ? paletteNamed(q) : undefined;
      if (!has(q, p.name) && !byWords(q, p.words) && !p.asked?.includes(q) && !palette) return [];
      return [
        {
          id: `page:${p.id}`,
          kind: "page",
          label: p.name,
          ...(p.id !== "customize" ? { meta: "Page" } : index.board?.away ? { meta: "Your home board" } : { meta: "This board", side: "me" as const }),
          ...(palette ? { why: `${palette} is a palette: edit your theme, then Colors.` } : {}),
          href: landingHref(p, q),
          newTab: false,
        },
      ];
    }),
  ];
}

const named = (r: SearchResult, q: string): number => (r.kind === "page" && r.label.toLowerCase() === q ? 1 : 0);

// The groups for a query, in the order they show; the first result of the
// first group is what Enter opens.
export function siteSearch(query: string, index: SearchIndex, actions: readonly PaletteAction[] = []): SearchGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const groups: SearchGroup[] = [];
  // Every word of the search in the action's words, in any order.
  const words = q.split(/\s+/);
  // Past the first few, how many more, as the other groups say: a
  // container past six couldn't be reached, nor known to be there (#1138).
  const matching = actions.filter((a) => words.every((w) => a.words.includes(w)));
  const acting = matching.slice(0, MAX_PER_GROUP);
  const actionGroup: SearchGroup | null = acting.length
    ? {
        name: "Actions",
        results: acting.map((a) => ({ id: `action:${a.id}`, kind: "action", label: a.label, meta: a.meta, href: "", newTab: false, action: a })),
        ...(matching.length > acting.length ? { more: matching.length - acting.length } : {}),
      }
    : null;
  const actionsFirst = actionGroup !== null && ACTION_VERBS.has(words[0]) && words.length > 1;
  if (actionsFirst) groups.push(actionGroup);

  // A leading !bang is a command: where it goes, or that it goes nowhere.
  const bang = parseBang(query);
  if (bang) {
    const hit = resolveBang(query, index.search.bangs ?? [], appBangMap(index.apps));
    const web = buildSearchUrl(index.search, query.replace(/^\s*!\S*\s*/, ""));
    groups.push({
      name: "Go to",
      results: hit
        ? [{ id: "bang", kind: "bang", label: hit.term ? `Search ${hit.label} for “${hit.term}”` : `Open ${hit.label}`, meta: `!${bang.key}`, href: hit.url, newTab: true }]
        : web
          ? [{ id: "web", kind: "web", label: `No bang “!${bang.key}”: search ${engineLabel(index.search)} instead`, meta: "Web", href: web, newTab: true }]
          : [],
    });
    return groups.filter((g) => g.results.length > 0);
  }

  // The admin's pages and settings, as "Jump to a setting" finds them.
  const found = index.admin ? firstOf(jumpMatches(query, [...JUMP_TARGETS, ...(index.admin.own ?? [])])) : null;
  const adminGroup: SearchGroup | null = found
    ? {
        name: "Admin",
        results: found.list.map((t): SearchResult => {
          const why = jumpWhy(t, query);
          if (t.id === LAYOUT_EDITOR && index.board?.edits && !index.board.away)
            return { id: `admin:${t.id}`, kind: "setting", label: t.label, meta: "This board", href: `${index.board.here}?edit=1`, newTab: false, side: "everyone" };
          return {
            id: `admin:${t.id}`,
            kind: "setting",
            label: t.label,
            meta: t.kind === "page" ? (t.href === "/account" ? "Your page" : "Admin page") : t.where,
            ...(why ? { why } : {}),
            href: jumpHref(t, query),
            ...(t.card ? { card: t.card } : {}),
            // An integration by its service's logo, not the admin's shield
            // (#875).
            ...(t.icon ? { icon: t.icon } : {}),
            ...(t.channel ? { channel: true as const } : {}),
            newTab: false,
          };
        }),
        ...(found.more ? { more: found.more } : {}),
      }
    : null;
  const admin = adminGroup && adminGroup.results.length > 0 ? adminGroup : null;
  // Customize by its name is theirs before it's everyone's, in the admin too
  // (#1392).
  const customize = index.board !== undefined && /^customi[sz]e$/.test(q);
  if (admin && index.admin?.first && !customize) groups.push(admin);

  // A page searched for by its whole name comes before what only has the word
  // somewhere else, its group, a tag or its address (#1146): "Reading" opened
  // the first bookmark of a group called that. An app or a bookmark with the
  // word in its own name still leads.
  const exact = (index.pages.some((p) => p.name.toLowerCase() === q) || customize) && !index.apps.some((a) => has(q, a.name)) && !index.bookmarks.some((b) => has(q, b.name));
  const places = placesFor(q, index);
  const placeGroup: SearchGroup | null = places.length ? { name: "Go to", results: exact ? [...places].sort((a, b) => named(b, q) - named(a, q)) : places } : null;
  if (placeGroup && exact) groups.push(placeGroup);

  const apps = firstOf(index.apps.filter((a) => has(q, a.name, a.subtitle, a.url, ...a.tags)));
  if (apps.list.length) {
    groups.push({
      name: "Apps",
      results: apps.list.map((a) => ({ id: `app:${a.id}`, kind: "app", label: a.name, meta: a.subtitle, href: a.url, icon: a.icon, newTab: true })),
      ...(apps.more ? { more: apps.more } : {}),
    });
  }
  const bookmarks = firstOf(index.bookmarks.filter((b) => has(q, b.name, b.group, b.url)));
  if (bookmarks.list.length) {
    groups.push({
      name: "Bookmarks",
      results: bookmarks.list.map((b) => ({ id: `bookmark:${b.id}`, kind: "bookmark", label: b.name, meta: b.group, href: b.url, icon: b.icon, newTab: true })),
      ...(bookmarks.more ? { more: bookmarks.more } : {}),
    });
  }
  if (placeGroup && !exact) groups.push(placeGroup);
  if (admin && (!index.admin?.first || customize)) groups.push(admin);

  // No key named on it (#706): Enter runs the highlighted row, which is the
  // web's only when nothing above it matched or the arrows chose it.
  const web = buildSearchUrl(index.search, query);
  if (web) {
    groups.push({
      name: "The web",
      results: [{ id: "web", kind: "web", label: `Search ${engineLabel(index.search)} for “${query.trim()}”`, href: web, newTab: true }],
    });
  }
  // Actions the search didn't name by verb and target come last, offered:
  // one runs only once it's chosen, never as Enter's default (#656).
  if (actionGroup && !actionsFirst) groups.push({ ...actionGroup, suggested: true });
  return groups;
}
