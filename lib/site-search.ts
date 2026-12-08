// What the site bar's search finds as you type (#640): the apps, bookmarks,
// boards and pages this person can open, in groups, and what Enter does: a
// bang, the top match, or a search of the web. An admin's finds the admin's
// pages and settings too (#669), first on the admin's own pages, where it
// takes the place of the sidebar's "Jump to a setting". Pure, so the bar and
// its tests share it.
import { appBangMap, buildSearchUrl, engineLabel, parseBang, resolveBang, type SearchConfig } from "./search";
import { JUMP_TARGETS, searchJump, type JumpTarget } from "./admin-search";
import type { PaletteAction } from "./palette";

export type SearchApp = { id: string; name: string; subtitle: string; url: string; icon: string; tags: string[] };
export type SearchBookmark = { id: string; name: string; url: string; icon: string; group: string };
export type SearchPlace = { id: string; name: string; href: string; icon?: string };

export type SearchIndex = {
  apps: SearchApp[];
  bookmarks: SearchBookmark[];
  boards: SearchPlace[];
  pages: SearchPlace[];
  search: SearchConfig;
  // An admin's search runs actions too (#546), read when the search opens.
  actions?: boolean;
  // An admin's finds the admin's pages and settings (#669); `first` on an
  // admin page, where they are what is looked for.
  // The admin's own integrations and channels (#784), by name.
  admin?: { first: boolean; own?: JumpTarget[] };
};

// One result. An app, a bookmark, a bang or a web search opens in a new
// tab; a board or a page in this one.
export type SearchResult = {
  id: string;
  kind: "app" | "bookmark" | "board" | "page" | "bang" | "web" | "action" | "setting";
  label: string;
  // A detail beside the name: an app's subtitle, a bang's key.
  meta?: string;
  href: string;
  // A setting's card on its admin page, landed on once it's open (#669).
  card?: string;
  icon?: string;
  newTab: boolean;
  // An action's (#546): what it runs, and whether it asks first.
  action?: PaletteAction;
};
// `suggested`: actions the search didn't name, offered; Enter runs one only
// once it's been chosen (#656).
export type SearchGroup = { name: string; results: SearchResult[]; suggested?: boolean };

// How many of each kind a search lists, so one list can't push the others
// out of sight.
const MAX_PER_GROUP = 6;

const has = (q: string, ...fields: string[]) => fields.some((f) => f.toLowerCase().includes(q));

// The verbs an action starts with (lib/palette.ts): a search that starts
// with one and names a target lists the actions first, so "restart plex"
// restarts it rather than opening Plex. The verb alone ("request", "start")
// doesn't (#656): Enter would run whichever action came first, which the
// search never named.
const ACTION_VERBS = new Set(["start", "stop", "restart", "pause", "resume", "recheck", "delete", "approve", "decline", "run", "wake", "request"]);

// The groups for a query, in the order they show; the first result of the
// first group is what Enter opens.
export function siteSearch(query: string, index: SearchIndex, actions: readonly PaletteAction[] = []): SearchGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const groups: SearchGroup[] = [];
  // Every word of the search in the action's words, in any order.
  const words = q.split(/\s+/);
  const acting = actions.filter((a) => words.every((w) => a.words.includes(w))).slice(0, MAX_PER_GROUP);
  const actionGroup: SearchGroup | null = acting.length
    ? {
        name: "Actions",
        results: acting.map((a) => ({ id: `action:${a.id}`, kind: "action", label: a.label, meta: a.meta, href: "", newTab: false, action: a })),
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
  const adminGroup: SearchGroup | null = index.admin
    ? {
        name: "Admin",
        results: searchJump(query, MAX_PER_GROUP, [...JUMP_TARGETS, ...(index.admin.own ?? [])]).map(
          (t): SearchResult => ({
            id: `admin:${t.id}`,
            kind: "setting",
            label: t.label,
            meta: t.kind === "page" ? (t.href === "/account" ? "Your page" : "Admin page") : t.where,
            href: t.href,
            ...(t.card ? { card: t.card } : {}),
            newTab: false,
          })
        ),
      }
    : null;
  const admin = adminGroup && adminGroup.results.length > 0 ? adminGroup : null;
  if (admin && index.admin?.first) groups.push(admin);

  const apps = index.apps.filter((a) => has(q, a.name, a.subtitle, a.url, ...a.tags)).slice(0, MAX_PER_GROUP);
  if (apps.length) {
    groups.push({
      name: "Apps",
      results: apps.map((a) => ({ id: `app:${a.id}`, kind: "app", label: a.name, meta: a.subtitle, href: a.url, icon: a.icon, newTab: true })),
    });
  }
  const bookmarks = index.bookmarks.filter((b) => has(q, b.name, b.group, b.url)).slice(0, MAX_PER_GROUP);
  if (bookmarks.length) {
    groups.push({
      name: "Bookmarks",
      results: bookmarks.map((b) => ({ id: `bookmark:${b.id}`, kind: "bookmark", label: b.name, meta: b.group, href: b.url, icon: b.icon, newTab: true })),
    });
  }
  const places = [
    ...index.boards.filter((b) => has(q, b.name)).map((b): SearchResult => ({ id: `board:${b.id}`, kind: "board", label: b.name, meta: "Board", href: b.href, icon: b.icon, newTab: false })),
    ...index.pages.filter((p) => has(q, p.name)).map((p): SearchResult => ({ id: `page:${p.id}`, kind: "page", label: p.name, meta: "Page", href: p.href, newTab: false })),
  ];
  if (places.length) groups.push({ name: "Go to", results: places });
  if (admin && !index.admin?.first) groups.push(admin);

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
