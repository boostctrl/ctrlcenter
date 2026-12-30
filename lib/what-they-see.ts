// What an account sees (#786): the boards it can open and the apps and
// bookmarks it gets, by group, worked out with the same rule the pages use
// (lib/visibility). Shown on the account's editor in Accounts & groups, from
// the admin's copy of the config, so it follows a change of groups or role
// before it's saved.
import { boardApps, boardName, type Board, type WidgetInstance } from "./schema";
import { boardsWithCards, hasCards } from "./nav";
import { visibleTo, type Viewing } from "./visibility";
import type { Audience } from "./schema/audience";
import { UNGROUPED_LABEL } from "./groups";

type Item = { name: string; group: string; private: boolean; audience?: Board["audience"]; onBoards?: boolean; url?: string };
type Source = {
  boards: readonly Pick<Board, "id" | "name" | "visibility" | "audience" | "layout">[];
  widgets: readonly WidgetInstance[];
  apps: readonly Item[];
  bookmarks: readonly Item[];
  groups: readonly { id: string; name: string }[];
};

// Something they don't get, and who it's for instead (#958): "admins only",
// or "for family, sam", the groups and accounts it names.
export type Hidden = { name: string; why: string };
// One group's share: how many of its items they get, of how many.
// `hidden` names the ones they don't get.
export type GroupShare = { id: string; name: string; shown: number; total: number; hidden: Hidden[] };
export type Share = { shown: number; total: number; groups: GroupShare[] };
export type WhatTheySee =
  | { admin: true }
  | { admin: false; boards: { id: string; name: string }[]; boardTotal: number; hiddenBoards: Hidden[]; apps: Share; bookmarks: Share };

// Who a private item is for, when it isn't them. Hidden from a member, it
// names neither every member nor them.
export function whoFor(audience: Audience | undefined): string {
  const named = [...(audience?.groups ?? []), ...(audience?.users ?? [])];
  return named.length ? `for ${named.join(", ")}` : "admins only";
}

export function whatTheySee(source: Source, account: { id: string; role: "admin" | "member"; groups: readonly string[] }): WhatTheySee {
  if (account.role === "admin") return { admin: true };
  const viewer: Viewing = { account: { id: account.id, groups: account.groups }, isAdmin: false };
  const theirs = new Set(visibleTo(source.boards, viewer));
  // Less the ones with nothing on them yet (#1193), or nothing for them (#1235).
  const boards = new Set(boardsWithCards(source.boards, source.widgets, viewer).filter((b) => theirs.has(b)));
  return {
    admin: false,
    boards: source.boards.filter((b) => boards.has(b)).map((b) => ({ id: b.id, name: boardName(b) })),
    boardTotal: source.boards.length,
    // Named, as hidden apps and bookmarks are (#958).
    hiddenBoards: source.boards.filter((b) => !boards.has(b)).map((b) => ({ name: boardName(b), why: !theirs.has(b) ? whoFor(b.audience) : hasCards(b, source.widgets) ? "no card on it is for them" : "nothing on it yet" })),
    // Apps kept off the boards (#758's count leaves them out too) are
    // nowhere for them to see.
    apps: share(boardApps([...source.apps]), source.groups, viewer),
    bookmarks: share(source.bookmarks, source.groups, viewer),
  };
}

function share(items: readonly Item[], groups: Source["groups"], viewer: Viewing): Share {
  const seen = new Set(visibleTo(items, viewer));
  const named = new Map(groups.map((g) => [g.id, g.name]));
  // In the site's group order; an item whose group is gone comes last, as
  // the boards show it.
  const order = [...groups.map((g) => g.id), ...new Set(items.map((i) => i.group).filter((g) => !named.has(g)))];
  const rows = order
    .map((id) => {
      const mine = items.filter((i) => i.group === id);
      const hidden = mine.filter((i) => !seen.has(i)).map((i) => ({ name: i.name, why: whoFor(i.audience) }));
      // Items in no group are headed as the boards head them: "Other", where
      // "No Ungrouped heading" named a heading nobody has (#958).
      return { id, name: named.get(id) ?? (id || UNGROUPED_LABEL), shown: mine.length - hidden.length, total: mine.length, hidden };
    })
    .filter((g) => g.total > 0);
  return { shown: seen.size, total: items.length, groups: rows };
}

// View as (#786) keeps the site's own addresses under its own: their home
// board at /admin/view-as/<account>, another at …/b/<id>, and the
// calendar, weather and status pages (#948) at …/calendar and so on.
const VIEW_AS = "/admin/view-as/";

// Someone who isn't signed in, in an account's place there (#1206): no
// account can have the name, a sign-in name starting with a letter or digit.
export const VISITOR_ID = "~visitor";

// The same pages as permissions the admin hasn't saved would make them
// (#1404) are at an address of their own, so what's stored and what would be
// are never taken for each other. No account can have this name either.
const UNSAVED = "~unsaved-";
export const withUnsaved = (account: string): string => `${UNSAVED}${account}`;
export const NOT_SAVED = "with permissions not saved yet";
// Whose pages an address under View as means, and whether with those.
export const readPlace = (place: string): { account: string; unsaved: boolean } =>
  place.startsWith(UNSAVED) ? { account: place.slice(UNSAVED.length), unsaved: true } : { account: place, unsaved: false };
// Permissions as a look from there left it, which Done goes back to: whom it
// was as, and that there are changes to have again.
export const LOOKED_AS_PARAM = "as";
export const UNSAVED_PARAM = "unsaved";
export const permissionsHref = ({ account, unsaved }: { account: string; unsaved: boolean }): string =>
  `/admin/people?${new URLSearchParams({ view: "permissions", [LOOKED_AS_PARAM]: account, ...(unsaved ? { [UNSAVED_PARAM]: "1" } : {}) })}`;

// Whose pages View as shows, from the viewer it reads them for: an account,
// or a visitor, who has none. `label` as it's said in a sentence; `place`,
// whose they are in an address there.
export type ViewedAs = { id: string; name: string; label: string; enabled: boolean; visitor: boolean; unsaved: boolean; place: string };
export function viewedAs(viewer: { account: { id: string; name: string; enabled: boolean } } | null, unsaved = false): ViewedAs {
  const at = (id: string) => ({ unsaved, place: unsaved ? withUnsaved(id) : id });
  if (!viewer) return { id: VISITOR_ID, name: "", label: "a visitor", enabled: true, visitor: true, ...at(VISITOR_ID) };
  const { id, name, enabled } = viewer.account;
  return { id, name, label: name || id, enabled, visitor: false, ...at(id) };
}

// `account`: an account's name or VISITOR_ID, or a `place`.
export function viewAsHref(account: string, path = "/"): string {
  const base = `${VIEW_AS}${encodeURIComponent(account)}`;
  return path === "/" ? base : `${base}${path}`;
}

// The site's address a View as address stands for, and whose it is; null
// for any other address.
export function viewAsPath(pathname: string | null | undefined): { account: string; path: string } | null {
  if (!pathname?.startsWith(VIEW_AS)) return null;
  const rest = pathname.slice(VIEW_AS.length).replace(/\/+$/, "");
  const slash = rest.indexOf("/");
  const account = slash === -1 ? rest : rest.slice(0, slash);
  if (!account) return null;
  try {
    return { account: decodeURIComponent(account), path: slash === -1 ? "/" : rest.slice(slash) };
  } catch {
    return null;
  }
}

// The page that opened View as in this tab, for Done to go back to: a board's
// editor (#1206), or Permissions (#1183). For whom it did, a `place`, and how
// far down it was: opened from somewhere else since, Done goes where it would
// without this, as it does without storage.
const VIEW_AS_FROM = "ctrlcenter:view-as-from";
type From = { href: string; place: string; y: number };

export function rememberViewAsFrom(href: string, place = VISITOR_ID): void {
  try {
    window.sessionStorage.setItem(VIEW_AS_FROM, JSON.stringify({ href, place, y: window.scrollY } satisfies From));
  } catch {}
}
export function forgetViewAsFrom(): void {
  try {
    window.sessionStorage.removeItem(VIEW_AS_FROM);
  } catch {}
}

function lastFrom(): Partial<From> | null {
  try {
    return JSON.parse(window.sessionStorage.getItem(VIEW_AS_FROM) ?? "null") as Partial<From> | null;
  } catch {
    return null;
  }
}
export function viewAsFrom(place: string): string | null {
  const from = lastFrom();
  // An address of this site's, and nothing else.
  return from?.place === place && typeof from.href === "string" && /^\/(?!\/)/.test(from.href) ? from.href : null;
}
// How far down that page was, for it to be there again.
export function viewAsFromAt(): number {
  const y = lastFrom()?.y;
  return typeof y === "number" ? y : 0;
}
