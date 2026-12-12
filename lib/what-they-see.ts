// What an account sees (#786): the boards it can open and the apps and
// bookmarks it gets, by group, worked out with the same rule the pages use
// (lib/visibility). Shown on the account's editor in Accounts & groups, from
// the admin's copy of the config, so it follows a change of groups or role
// before it's saved.
import { boardApps, boardName, type Board } from "./schema";
import { visibleTo, type Viewing } from "./visibility";

type Item = { name: string; group: string; private: boolean; audience?: Board["audience"]; onBoards?: boolean };
type Source = {
  boards: readonly Pick<Board, "id" | "name" | "visibility" | "audience">[];
  apps: readonly Item[];
  bookmarks: readonly Item[];
  groups: readonly { id: string; name: string }[];
};

// One group's share: how many of its items they get, of how many.
// `hidden` names the ones they don't get.
export type GroupShare = { id: string; name: string; shown: number; total: number; hidden: string[] };
export type Share = { shown: number; total: number; groups: GroupShare[] };
export type WhatTheySee =
  | { admin: true }
  | { admin: false; boards: { id: string; name: string }[]; boardTotal: number; apps: Share; bookmarks: Share };

export function whatTheySee(source: Source, account: { id: string; role: "admin" | "member"; groups: readonly string[] }): WhatTheySee {
  if (account.role === "admin") return { admin: true };
  const viewer: Viewing = { account: { id: account.id, groups: account.groups }, isAdmin: false };
  return {
    admin: false,
    boards: visibleTo(source.boards, viewer).map((b) => ({ id: b.id, name: boardName(b) })),
    boardTotal: source.boards.length,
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
      const hidden = mine.filter((i) => !seen.has(i)).map((i) => i.name);
      return { id, name: named.get(id) ?? (id || "Ungrouped"), shown: mine.length - hidden.length, total: mine.length, hidden };
    })
    .filter((g) => g.total > 0);
  return { shown: seen.size, total: items.length, groups: rows };
}

// View as (#786) keeps the site's own addresses under its own: their home
// board at /admin/view-as/<account>, another at …/b/<id>, and the
// calendar, weather and status pages (#948) at …/calendar and so on.
const VIEW_AS = "/admin/view-as/";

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
