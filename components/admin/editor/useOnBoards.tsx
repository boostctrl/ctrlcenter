"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { adminPage } from "@/lib/admin-nav";
import { findGroupByName, groupName } from "@/lib/groups";
import { offBoards, offBoardsWords, type ItemKind, type OffBoards, type Placed } from "@/lib/on-boards";
import type { AppItem, Board, BookmarkItem, Group, WidgetInstance } from "@/lib/schema";
import { useFollow } from "../AdminContext";
import { useToast } from "../Toast";
import { Hint } from "../ui";
import { storedAudience, type Visibility } from "./visibility";

const BOARDS = adminPage("boards");
const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

// What the Apps and Bookmarks pages say of one that no card shows to the
// people it's for (#1521): as it's added, in its editor for as long as that's
// so, and on its row.
export function useOnBoards(kind: ItemKind, { boards, widgets, groups }: { boards: Board[]; widgets: WidgetInstance[]; groups: Group[] }) {
  const toast = useToast();
  const follow = useFollow();
  const why = (item: Placed) => offBoards(kind, item, { boards, widgets });
  // In no group, where one of them would put it on a board.
  const wantsGroup = (item: Placed, off: OffBoards) => off === "group" && !item.group && groups.some((g) => why({ ...item, group: g.id }) === null);

  return {
    // "Application added", and when no card shows it, that, with where to see
    // to it. `group` is its group's name, which the list may not have yet;
    // `then`, what else there is to do.
    added(done: string, item: AppItem | BookmarkItem, group: string, then?: string) {
      const off = why(item);
      const said = off ? `${done}${off === "admins" ? ", but" : ","} ${offBoardsWords(off, kind, group)}` : done;
      const words = then ? `${said}. ${then}` : said;
      if (!off) return toast(words);
      // By address: the message outlasts the page, and the item may be open.
      const [label, href] = wantsGroup(item, off)
        ? ["Choose a group", `${adminPage(kind).href}?edit=${encodeURIComponent(item.id)}&section=details&field=group`]
        : [BOARDS.label, BOARDS.href];
      toast(words, "success", { label, onClick: () => follow(href) });
    },

    // Under the editor's Group, for the draft as it stands, its address typed
    // yet or not. A new group's name is no card's yet.
    note(d: Visibility & Pick<Placed, "tags" | "onBoards"> & { groupName: string }): ReactNode {
      const name = d.groupName.trim();
      const { private: hidden, tags, onBoards } = d;
      const item: Placed = { group: findGroupByName(groups, name)?.id ?? name, private: hidden, audience: storedAudience(d) ?? undefined, tags, onBoards };
      const off = why(item);
      if (!off) return null;
      const fix = wantsGroup(item, off) ? "Choose a group that has one, or add a card" : off === "group" || off === "cards" ? "Add one" : "Change that";
      return (
        <Hint>
          <span className="text-status-warning">{sentence(offBoardsWords(off, kind, name))}.</span> {fix} under{" "}
          <Link href={BOARDS.href} className="underline underline-offset-2 hover:text-ink-80">
            {BOARDS.label}
          </Link>
          .
        </Hint>
      );
    },

    // What its row's chip says when it's pointed at, or null for no chip: with
    // no card of the kind anywhere every row would have one, and what only
    // admins get is on a board.
    chip(item: AppItem | BookmarkItem): string | null {
      const off = why(item);
      return off === "group" || off === "filters" ? sentence(offBoardsWords(off, kind, item.group && groupName(groups, item.group))) : null;
    },
  };
}
