// Who can see a board, an app, a bookmark or a card as this version reads it:
// what a misspelled setting on it comes to (#1459). By the rules the pages go
// by, for a visitor, a member, and whoever it's shared with. Pure.
import { accountsOf } from "../accounts";
import { mediaCardAudiences } from "../media-access";
import { shownOn } from "../my-board";
import { boardsWithCards } from "../nav";
import { accessOf } from "../permissions";
import { boardApps, monitoredApps, type Config } from "../schema";
import { canSee, visibleTo, type Viewing } from "../visibility";
import type { UnknownKey } from "./unknown";

// The lists an item that's shown to people is in, and what one is called.
const ITEMS = { boards: "board", apps: "app", bookmarks: "bookmark", widgets: "card" } as const;
type List = keyof typeof ITEMS;

function sees(config: Config, list: List, id: string, viewer: Viewing | null): boolean {
  const { settings } = config;
  switch (list) {
    case "bookmarks":
      return visibleTo(config.bookmarks, viewer).some((b) => b.id === id);
    case "apps": {
      const theirs = visibleTo(config.apps, viewer).filter((a) => a.id === id);
      return boardApps(theirs).length > 0 || (settings.statusChecks && monitoredApps(theirs).length > 0);
    }
    case "boards":
      return boardsWithCards(config.boards, config.widgets, viewer).some((b) => b.id === id && canSee(b, viewer));
    case "widgets": {
      const site = { widgets: config.widgets, mediaCards: mediaCardAudiences(settings.media, config.integrations) };
      const access = accessOf(config, viewer);
      return visibleTo(config.boards, viewer).some((b) => shownOn(b, site, visibleTo(config.apps, viewer), access).some((w) => w.id === id));
    }
  }
}

// "everyone can see this board", or null where it's the admins' alone.
function shownTo(config: Config, list: List, id: string): string | null {
  const as = (account: Viewing["account"]): Viewing => ({ account, isAdmin: false });
  const who = sees(config, list, id, null)
    ? "everyone"
    : sees(config, list, id, as({ id: "", groups: [] }))
      ? "every member"
      : accountsOf(config.auth).some((u) => u.role !== "admin" && sees(config, list, id, as(u)))
        ? "whoever it's shared with"
        : null;
  return who && `${who} can see this ${ITEMS[list]}`;
}

// `keys` with what each misspelled `visibility` or `private` leaves its item
// as. `file` is what they were read from.
export function withShownTo(keys: UnknownKey[], file: unknown, config: Config): UnknownKey[] {
  return keys.map((k) => {
    const [list, i] = k.at;
    if (k.at.length !== 3 || (k.like !== "visibility" && k.like !== "private") || !Object.hasOwn(ITEMS, list)) return k;
    const id = (file as Record<string, { id?: unknown }[]>)[list][Number(i)].id;
    const seen = typeof id === "string" ? shownTo(config, list as List, id) : null;
    return seen ? { ...k, seen } : k;
  });
}
