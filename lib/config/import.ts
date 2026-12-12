// An import's picks merged into the config (#544), in one write: apps and
// bookmarks join the end of their lists, in the groups they name (made when
// new), and integrations and alert channels join theirs. Nothing there is
// replaced. The items come validated as the admin's own forms' would be.
import { randomUUID } from "node:crypto";
import {
  MAX_BOARD_ROWS,
  MAX_GROUPS,
  MAX_INTEGRATIONS,
  MAX_WIDGET_INSTANCES,
  alertChannelSchema,
  integrationSchema,
  newInstance,
  type AlertChannel,
  type AppItem,
  type BookmarkItem,
  type Config,
  type Integration,
  type LayoutSection,
} from "../schema";
import { newPushToken } from "../push";
import { mutate } from "./store";
import { resolveGroupName } from "./groups";
import { slugId } from "../slug";
import { cardGroups } from "../import/types";
import type { AppInput, BookmarkInput } from "./items";

export type ImportMerge = {
  apps: AppInput[];
  bookmarks: BookmarkInput[];
  integrations: Omit<Integration, "id">[];
  channels: Omit<AlertChannel, "id">[];
  // An Applications card per group on the home board (#778).
  layout?: boolean;
  // An Applications card on the home board for this group (#756), unless
  // the home board shows it already.
  card?: string;
};

// `cards`: the Applications cards put on the home board (#778).
// `layoutNote`: why the home page was left as it was, when asked to change.
// `iconNote`: why some icons that came with the files didn't (#756).
export type ImportCounts = { apps: number; bookmarks: number; integrations: number; channels: number; cards: number; layoutNote?: string; iconNote?: string };

// A new integration's id: its type's while that's free, else the type and a
// short suffix, as the Integrations page names one.
function integrationId(type: string, taken: Set<string>): string {
  if (!taken.has(type)) return type;
  let id: string;
  do id = `${type}-${randomUUID().slice(0, 6)}`;
  while (taken.has(id));
  return id;
}

// An import that won't fit, and what to do about it (#657). Nothing is
// written.
export class ImportRoomError extends Error {}

export async function mergeImport(picks: ImportMerge): Promise<ImportCounts> {
  return mutate((config) => {
    // Refused whole rather than cut short: the preview said what fits,
    // and the admin's picks are what they meant to add.
    const room = MAX_INTEGRATIONS - config.integrations.length;
    if (picks.integrations.length > room) {
      throw new ImportRoomError(
        room > 0
          ? `Only ${room} more integration${room === 1 ? "" : "s"} fit: CtrlCenter keeps ${MAX_INTEGRATIONS}. Unpick ${picks.integrations.length - room}.`
          : `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them: unpick the integrations.`
      );
    }
    const key = (g: string) => g.trim().toLowerCase();
    const there = new Set(config.groups.map((g) => key(g.name)));
    const added = new Set([...picks.apps, ...picks.bookmarks].map((i) => key(i.groupName)).filter((g) => g && !there.has(g)));
    if (config.groups.length + added.size > MAX_GROUPS) {
      throw new ImportRoomError(`That would make more than the ${MAX_GROUPS} groups CtrlCenter keeps: read the files again to fit them.`);
    }
    for (const { groupName, ...rest } of picks.apps) {
      const item = { ...rest, group: resolveGroupName(config, groupName), id: randomUUID(), pushToken: "" } as AppItem;
      config.apps.push(item.checkType === "push" ? { ...item, pushToken: newPushToken() } : item);
    }
    for (const { groupName, ...rest } of picks.bookmarks) {
      config.bookmarks.push({ ...rest, group: resolveGroupName(config, groupName), id: randomUUID() } as BookmarkItem);
    }
    const taken = new Set(config.integrations.map((i) => i.id));
    for (const i of picks.integrations) {
      const id = integrationId(i.type, taken);
      taken.add(id);
      config.integrations.push(integrationSchema.parse({ ...i, id }));
    }
    for (const c of picks.channels) {
      config.settings.alerts.channels.push(alertChannelSchema.parse({ ...c, id: randomUUID() }));
    }
    const laid = picks.layout
      ? layOutByGroup(config, cardGroups(picks.apps.map((a) => ({ group: a.groupName, onBoards: a.onBoards }))))
      : picks.card
        ? cardForGroup(config, picks.card)
        : { cards: 0 };
    return {
      cards: laid.cards,
      ...(laid.note ? { layoutNote: laid.note } : {}),
      apps: picks.apps.length,
      bookmarks: picks.bookmarks.length,
      integrations: picks.integrations.length,
      channels: picks.channels.length,
    };
  });
}

// Homepage's layout on the home board (#778), a card per group, done only
// where no app on the boards drops off the page or shows twice; otherwise
// the page stays as it is and the import says why, the rest still added:
// - with one card there showing every group, it gives way to a card for
//   every group with apps on the boards, the file's first, in its order, then
//   the rest. They take its place, size and private filter. An app on the
//   boards in no group would be left without a card, so not then;
// - with none, the file's groups get a card each, at the end;
// - with more than one, which to replace isn't clear, so not then.
// A group with a card of its own on the page keeps it, and one with a card
// elsewhere (another board's) gets that card rather than a copy.
export type LayoutResult = { cards: number; note?: string };
function layOutByGroup(config: Config, groupNames: string[]): LayoutResult {
  const board = config.boards[0];
  if (!board || groupNames.length === 0) return { cards: 0 };
  const byId = new Map(config.widgets.map((w) => [w.id, w]));
  const appsOf = (row: LayoutSection) => {
    const w = byId.get(row.widget);
    return w?.type === "apps" && !row.hidden ? w : null;
  };
  const rows = board.layout.sections;
  const alone = (w: { filter: { group: string; tag: string } }) => !!w.filter.group && !w.filter.tag;
  const own = new Set(
    rows
      .map(appsOf)
      .filter((w) => w && alone(w) && w.filter.private === "any")
      .map((w) => w!.filter.group)
  );
  const everyGroup = rows.map((r, i) => [r, i] as const).filter(([r]) => {
    const w = appsOf(r);
    return !!w && !w.filter.group && !w.filter.tag;
  });
  const left = (why: string): LayoutResult => ({ cards: 0, note: `The home page stays as it was: ${why}` });
  if (everyGroup.length > 1) {
    return left("it has more than one Applications card showing every group, and it isn't clear which a card per group would replace.");
  }
  const imported = groupNames.map((name) => resolveGroupName(config, name));
  let groups: string[];
  let at = rows.length;
  let replace = 0;
  let like: Omit<LayoutSection, "widget"> = {};
  let privacy: "any" | "hide" | "only" = "any";
  if (everyGroup.length === 1) {
    const [row, i] = everyGroup[0];
    const onBoards = config.apps.filter((a) => a.onBoards !== false);
    const loose = onBoards.filter((a) => !a.group);
    if (loose.length > 0) {
      const names = loose.slice(0, 3).map((a) => a.name).join(", ");
      return left(
        `${names}${loose.length > 3 ? ` and ${loose.length - 3} more` : ""} ${loose.length === 1 ? "is" : "are"} in no group, and a card per group would leave ${loose.length === 1 ? "it" : "them"} off it. Put ${loose.length === 1 ? "it" : "them"} in a group, then arrange the cards under Boards & widgets.`
      );
    }
    const used = new Set(onBoards.map((a) => a.group));
    groups = [...new Set([...imported, ...config.groups.map((g) => g.id)])].filter((g) => used.has(g));
    at = i;
    replace = 1;
    like = { span: row.span, cards: row.cards, height: row.height, space: row.space };
    privacy = (byId.get(row.widget) as { filter: { private: "any" | "hide" | "only" } }).filter.private;
  } else groups = imported;
  groups = groups.filter((g) => g && !own.has(g));
  if (groups.length === 0) return left("each of its groups has its own Applications card there already.");
  // A card for the group already made (on another board, or off this one)
  // is used again rather than copied.
  const existing = (group: string) =>
    config.widgets.find((w) => w.type === "apps" && w.filter.group === group && !w.filter.tag && w.filter.private === privacy);
  const fresh = groups.filter((g) => !existing(g)).length;
  if (config.widgets.length + fresh > MAX_WIDGET_INSTANCES) {
    return left(`a card for each group would make more than the ${MAX_WIDGET_INSTANCES} widgets CtrlCenter keeps.`);
  }
  if (rows.length - replace + groups.length > MAX_BOARD_ROWS) {
    return left(`a card for each group would make more than the ${MAX_BOARD_ROWS} cards a page holds.`);
  }
  const placed = Object.fromEntries(Object.entries(like).filter(([, v]) => v !== undefined));
  const added: LayoutSection[] = groups.map((group) => {
    const there = existing(group);
    if (there) return { ...placed, widget: there.id } as LayoutSection;
    const name = config.groups.find((g) => g.id === group)?.name ?? group;
    const id = slugId(`apps-${name}`, config.widgets.map((w) => w.id), "apps");
    config.widgets.push({ ...newInstance("apps", id), title: name, filter: { group, tag: "", private: privacy } });
    return { ...placed, widget: id } as LayoutSection;
  });
  rows.splice(at, replace, ...added);
  return { cards: added.length };
}

// Whether the home board shows a group's apps (#756): an Applications card
// showing every group, or one for that group, not hidden.
export function homeShowsGroup(config: Config, groupName: string): boolean {
  const board = config.boards[0];
  if (!board) return true;
  const group = config.groups.find((g) => g.name.trim().toLowerCase() === groupName.trim().toLowerCase())?.id;
  const byId = new Map(config.widgets.map((w) => [w.id, w]));
  return board.layout.sections.some((row) => {
    const w = byId.get(row.widget);
    return !row.hidden && w?.type === "apps" && !w.filter.tag && w.filter.private !== "only" && (!w.filter.group || (!!group && w.filter.group === group));
  });
}

// An Applications card for one group at the end of the home board (#756),
// for an import whose apps would otherwise be on no card there: Flame's.
// A card for the group already made elsewhere is used again.
function cardForGroup(config: Config, groupName: string): LayoutResult {
  const board = config.boards[0];
  if (!board || homeShowsGroup(config, groupName)) return { cards: 0 };
  const group = resolveGroupName(config, groupName);
  if (!group) return { cards: 0 };
  const rows = board.layout.sections;
  if (rows.length >= MAX_BOARD_ROWS) return { cards: 0, note: `The home page stays as it was: it holds ${MAX_BOARD_ROWS} cards already.` };
  let w = config.widgets.find((x) => x.type === "apps" && x.filter.group === group && !x.filter.tag && x.filter.private === "any");
  if (!w) {
    if (config.widgets.length >= MAX_WIDGET_INSTANCES) return { cards: 0, note: `The home page stays as it was: CtrlCenter keeps ${MAX_WIDGET_INSTANCES} widgets.` };
    const name = config.groups.find((g) => g.id === group)?.name ?? groupName;
    const id = slugId(`apps-${name}`, config.widgets.map((x) => x.id), "apps");
    w = { ...newInstance("apps", id), title: name, filter: { group, tag: "", private: "any" } } as (typeof config.widgets)[number];
    config.widgets.push(w);
  }
  rows.push({ widget: w.id } as LayoutSection);
  return { cards: 1 };
}
