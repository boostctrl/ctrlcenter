// What an account sees (#786): the boards it can open and the apps and
// bookmarks it gets, by group, worked out with the same rule the pages use
// (lib/visibility). Shown on the account's editor in Accounts & groups, from
// the admin's copy of the config, so it follows a change of groups or role
// before it's saved.
import { boardApps, boardName, type Board } from "./schema";
import { visibleTo, type Viewing } from "./visibility";

type Item = { group: string; private: boolean; audience?: Board["audience"]; onBoards?: boolean };
type Source = {
  boards: readonly Pick<Board, "id" | "name" | "visibility" | "audience">[];
  apps: readonly Item[];
  bookmarks: readonly Item[];
  groups: readonly { id: string; name: string }[];
};

// One group's share: how many of its items they get, of how many.
export type GroupShare = { id: string; name: string; shown: number; total: number };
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
      return { id, name: named.get(id) ?? (id || "Ungrouped"), shown: mine.filter((i) => seen.has(i)).length, total: mine.length };
    })
    .filter((g) => g.total > 0);
  return { shown: seen.size, total: items.length, groups: rows };
}

// The address of View as (#786): their home board, or another they can open.
export function viewAsHref(account: string, board?: string): string {
  const base = `/admin/view-as/${encodeURIComponent(account)}`;
  return board ? `${base}/${encodeURIComponent(board)}` : base;
}
