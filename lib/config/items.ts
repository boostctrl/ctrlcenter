// Apps and bookmarks: create, update, delete, restore, reorder, and the bulk
// group/tag assignment (#290 split). Forms name a group by name; the stored
// item carries the group's id (#299), created on first use.
import type { z } from "zod";
import type { AppItem, BookmarkItem, Group, Audience } from "../schema";
import { NEEDS_URL, appItemSchema, bookmarkItemSchema, cleanTags, needsUrl } from "../schema";
import { newPushToken } from "../push";
import { isSealed } from "../config-crypto";
import { findGroupByName } from "../groups";
import { APP_FIELDS, BOOKMARK_FIELDS, whoChanged, type Fields } from "../item-merge";
import { mutate, readConfigInternal, InvalidItemError, NotFoundError } from "./store";
import { resolveGroupName } from "./groups";

// zod's .partial() can produce own keys with an explicit `undefined` value
// for omitted fields, which would otherwise clobber existing values when
// spread (and then get silently replaced by schema defaults on write).
function withoutUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined)
  ) as Partial<T>;
}

// A new item stores no key for a cleared optional (an `audience: null`,
// #423); an update's null means "drop the stored value" (see updateApp).
function withoutNulls<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== null)) as Partial<T>;
}

// What a change was made from (#1529): the item as whoever sends it had it,
// and where in the list to put it back, for one deleted since that's wanted
// all the same.
export type SentFrom = { was?: Record<string, unknown>; restoreAt?: number };

// Fields changed both here and elsewhere since (lib/item-merge.ts names them),
// and the item as it's stored, but for a push check's token. Nothing is
// written.
export class ItemChangedError extends Error {
  readonly now: object;
  constructor(readonly fields: string[], item: object) {
    super("Changed elsewhere");
    this.now = { ...item, pushToken: undefined };
  }
}

// The item of `list` a change goes into, and what of the change does: with
// `was`, only the fields it changed, so what was changed elsewhere since stays.
// `mine` is the item as the change would have made it.
function takenIn<T extends { id: string; group: string }, I extends { groupName?: string }>(
  { schema, fields, missing }: { schema: z.ZodType; fields: Fields; missing: string },
  list: T[],
  groups: Group[],
  id: string,
  input: I,
  { was, restoreAt }: SentFrom
): { at: number; item: T; input: I; mine?: T } {
  const at = list.findIndex((x) => x.id === id);
  if (at === -1) {
    if (!was || restoreAt === undefined) throw new NotFoundError(missing);
    // Admins alone see it where nothing says who does.
    const back = schema.safeParse({ private: true, ...was, id });
    if (!back.success) throw new InvalidItemError("It can't be added again as it was");
    const to = Math.min(restoreAt, list.length);
    list.splice(to, 0, back.data as T);
    return { at: to, item: list[to], input };
  }
  const item = list[at];
  if (!was) return { at, item, input };
  const { groupName, ...rest } = input;
  const had = (schema.safeParse({ ...was, id }).data ?? was) as T;
  // A group by its id, so one that was renamed is no other. One there's no
  // group of yet is none of them.
  const group = groupName === undefined ? had.group : (findGroupByName(groups, groupName)?.id ?? (groupName.trim() && `new ${groupName}`));
  const mine: T = { ...had, ...withoutUndefined(rest), group };
  const { here, elsewhere, both } = whoChanged(fields, had, mine, item);
  if (both.length > 0) throw new ItemChangedError(both, item);
  const changed = fields.filter((f) => here.includes(f.id));
  const keys = new Set(changed.flatMap((f) => f.keys));
  const taken = Object.fromEntries(Object.entries(input).filter(([k]) => keys.has(k === "groupName" ? "group" : k)));
  // One that has room for both of two changes.
  const joined = changed.filter((f) => elsewhere.includes(f.id)).map((f) => f.join?.(had, mine, item));
  return { at, item, mine, input: Object.assign(taken, ...joined) as I };
}

export async function listApps(): Promise<AppItem[]> {
  return (await readConfigInternal()).apps;
}

// A push-checked app needs its secret URL token (#294); mint one the first
// time it's set to push, and keep it after (so a cron job's URL survives
// edits and switching away and back). One the key can't open (#889) is
// replaced when the app is saved: it accepts no reports, and can't be typed.
export function withPushToken(app: AppItem): AppItem {
  return app.checkType === "push" && (!app.pushToken || isSealed(app.pushToken)) ? { ...app, pushToken: newPushToken() } : app;
}

export type AppInput = Omit<AppItem, "id" | "pushToken" | "group" | "audience"> & {
  groupName: string;
  // null: no audience (#423).
  audience?: Audience | null;
};

export async function createApp(input: AppInput): Promise<AppItem> {
  return mutate((config) => {
    const { groupName, ...rest } = input;
    const group = resolveGroupName(config, groupName);
    const item = withPushToken({ ...withoutNulls(rest), group, id: crypto.randomUUID(), pushToken: "" } as AppItem);
    config.apps.push(item);
    return item;
  });
}

// The optional app fields an update can clear by sending null.
type Clearable = "port" | "interval" | "timeout" | "retries" | "certWarnDays" | "integration" | "figures" | "figuresFor";
export type AppUpdate = Partial<Omit<AppItem, "id" | "pushToken" | "group" | "audience" | Clearable>> & {
  [K in Clearable]?: AppItem[K] | null;
} & { groupName?: string; audience?: Audience | null };

const APPS = { schema: appItemSchema, fields: APP_FIELDS, missing: "App not found" };

export async function updateApp(id: string, sent: AppUpdate, from: SentFrom = {}): Promise<AppItem> {
  return mutate((config) => {
    const { at, item, input, mine } = takenIn(APPS, config.apps, config.groups, id, sent, from);
    const { groupName, ...rest } = input;
    const next: Record<string, unknown> = { ...item, ...withoutUndefined(rest) };
    if (groupName !== undefined) next.group = resolveGroupName(config, groupName);
    // null means "back to the default": drop the key.
    for (const [k, v] of Object.entries(next)) if (v === null) delete next[k];
    // Its address taken away, or its push check, with the other gone (#775).
    if (needsUrl(next as AppItem)) {
      // One here and the other elsewhere.
      if (mine && !needsUrl(mine)) throw new ItemChangedError(["url"], item);
      throw new InvalidItemError(NEEDS_URL);
    }
    config.apps[at] = withPushToken(next as AppItem);
    return config.apps[at];
  });
}

// Answers with it as it was stored, and the index it had, or null for one
// that's gone already.
export async function deleteApp(id: string): Promise<{ item: AppItem; index: number } | null> {
  return (await deleteApps([id]))[0] ?? null;
}

// Re-inserts a deleted row at `index` (clamped), for undo (#307). Idempotent:
// if the id is already back (a double-clicked Undo), nothing changes.
function restoreAt<T extends { id: string }>(items: T[], item: T, index: number): T[] {
  if (items.some((existing) => existing.id === item.id)) return items;
  const at = Math.min(Math.max(0, index), items.length);
  return [...items.slice(0, at), item, ...items.slice(at)];
}

export async function restoreApp(item: AppItem, index: number): Promise<AppItem[]> {
  return mutate((config) => {
    config.apps = restoreAt(config.apps, item, index);
    return config.apps;
  });
}

export async function restoreBookmark(
  item: BookmarkItem,
  index: number
): Promise<BookmarkItem[]> {
  return mutate((config) => {
    config.bookmarks = restoreAt(config.bookmarks, item, index);
    return config.bookmarks;
  });
}

// Reorders `items` to match the order of `ids`. Ids not present in `items`
// are ignored; items whose id isn't listed are kept and appended in their
// existing order, so a stale or partial id list can never drop data.
function applyOrder<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) {
      ordered.push(item);
      byId.delete(id);
    }
  }
  for (const remaining of byId.values()) ordered.push(remaining);
  return ordered;
}

export async function reorderApps(ids: string[]): Promise<AppItem[]> {
  return mutate((config) => {
    config.apps = applyOrder(config.apps, ids);
    return config.apps;
  });
}

// Who sees several items, changed at once (#594), as one item's editor
// changes it: an item that isn't private has no audience, and null clears
// a stored one.
type BulkVisibility = { private?: boolean; audience?: Audience | null };
function applyVisibility(item: { private: boolean; audience?: Audience }, v: BulkVisibility): void {
  if (v.private !== undefined) item.private = v.private;
  if (v.audience === null || v.private === false) delete item.audience;
  else if (v.audience !== undefined) item.audience = v.audience;
}

// Bulk-assign (#299): move the listed apps to a group ("" for none), add
// tags to each, change who sees them (#594), and/or put them on boards or
// take them off (#662). Unknown ids are skipped.
export async function bulkUpdateApps(
  input: { ids: string[]; groupName?: string; addTags?: string[]; onBoards?: boolean } & BulkVisibility
): Promise<{ apps: AppItem[]; groups: Group[] }> {
  return mutate((config) => {
    const ids = new Set(input.ids);
    const group = input.groupName === undefined ? undefined : resolveGroupName(config, input.groupName);
    for (const app of config.apps) {
      if (!ids.has(app.id)) continue;
      if (group !== undefined) app.group = group;
      if (input.addTags?.length) app.tags = cleanTags([...app.tags, ...input.addTags]);
      if (input.onBoards !== undefined) app.onBoards = input.onBoards;
      applyVisibility(app, input);
    }
    return { apps: config.apps, groups: config.groups };
  });
}

// The same for bookmarks (#594): a group and who sees them.
export async function bulkUpdateBookmarks(
  input: { ids: string[]; groupName?: string } & BulkVisibility
): Promise<{ bookmarks: BookmarkItem[]; groups: Group[] }> {
  return mutate((config) => {
    const ids = new Set(input.ids);
    const group = input.groupName === undefined ? undefined : resolveGroupName(config, input.groupName);
    for (const b of config.bookmarks) {
      if (!ids.has(b.id)) continue;
      if (group !== undefined) b.group = group;
      applyVisibility(b, input);
    }
    return { bookmarks: config.bookmarks, groups: config.groups };
  });
}

// Delete several rows at once (#594), answering with each one and the index
// it had, oldest place first, for an Undo that puts them all back.
function removeAll<T extends { id: string }>(items: T[], ids: string[]): { kept: T[]; removed: { item: T; index: number }[] } {
  const drop = new Set(ids);
  return {
    kept: items.filter((x) => !drop.has(x.id)),
    removed: items.flatMap((item, index) => (drop.has(item.id) ? [{ item, index }] : [])),
  };
}

export async function deleteApps(ids: string[]): Promise<{ item: AppItem; index: number }[]> {
  return mutate((config) => {
    const { kept, removed } = removeAll(config.apps, ids);
    config.apps = kept;
    return removed;
  });
}

export async function deleteBookmarks(ids: string[]): Promise<{ item: BookmarkItem; index: number }[]> {
  return mutate((config) => {
    const { kept, removed } = removeAll(config.bookmarks, ids);
    config.bookmarks = kept;
    return removed;
  });
}

// Put several deleted rows back, each at its old index (#594). In order of
// index, so each lands where it was among the others; idempotent like
// restoreAt.
function restoreAllAt<T extends { id: string }>(items: T[], entries: { item: T; index: number }[]): T[] {
  return [...entries].sort((a, b) => a.index - b.index).reduce((list, { item, index }) => restoreAt(list, item, index), items);
}

export async function restoreApps(entries: { item: AppItem; index: number }[]): Promise<AppItem[]> {
  return mutate((config) => {
    config.apps = restoreAllAt(config.apps, entries);
    return config.apps;
  });
}

export async function restoreBookmarks(entries: { item: BookmarkItem; index: number }[]): Promise<BookmarkItem[]> {
  return mutate((config) => {
    config.bookmarks = restoreAllAt(config.bookmarks, entries);
    return config.bookmarks;
  });
}

export async function listBookmarks(): Promise<BookmarkItem[]> {
  return (await readConfigInternal()).bookmarks;
}

export type BookmarkInput = Omit<BookmarkItem, "id" | "group" | "audience"> & {
  groupName: string;
  audience?: Audience | null;
};

export async function createBookmark(input: BookmarkInput): Promise<BookmarkItem> {
  return mutate((config) => {
    const { groupName, ...rest } = input;
    const item = {
      ...withoutNulls(rest),
      group: resolveGroupName(config, groupName),
      id: crypto.randomUUID(),
    } as BookmarkItem;
    config.bookmarks.push(item);
    return item;
  });
}

export type BookmarkUpdate = Partial<Omit<BookmarkInput, "groupName">> & { groupName?: string };

const BOOKMARKS = { schema: bookmarkItemSchema, fields: BOOKMARK_FIELDS, missing: "Bookmark not found" };

export async function updateBookmark(id: string, sent: BookmarkUpdate, from: SentFrom = {}): Promise<BookmarkItem> {
  return mutate((config) => {
    const { at, item, input } = takenIn(BOOKMARKS, config.bookmarks, config.groups, id, sent, from);
    const { groupName, ...rest } = input;
    const next: Record<string, unknown> = {
      ...item,
      ...withoutUndefined(rest),
      ...(groupName !== undefined ? { group: resolveGroupName(config, groupName) } : {}),
    };
    // null means "back to the default": drop the key (the audience, #423).
    for (const [k, v] of Object.entries(next)) if (v === null) delete next[k];
    config.bookmarks[at] = next as BookmarkItem;
    return config.bookmarks[at];
  });
}

export async function deleteBookmark(id: string): Promise<{ item: BookmarkItem; index: number } | null> {
  return (await deleteBookmarks([id]))[0] ?? null;
}

export async function reorderBookmarks(ids: string[]): Promise<BookmarkItem[]> {
  return mutate((config) => {
    config.bookmarks = applyOrder(config.bookmarks, ids);
    return config.bookmarks;
  });
}
