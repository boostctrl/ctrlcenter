// Apps and bookmarks: create, update, delete, restore, reorder, and the bulk
// group/tag assignment (#290 split). Forms name a group by name; the stored
// item carries the group's id (#299), created on first use.
import type { AppItem, BookmarkItem, Group, Audience } from "../schema";
import { NEEDS_URL, cleanTags, needsUrl } from "../schema";
import { newPushToken } from "../push";
import { isSealed } from "../config-crypto";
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

export async function updateApp(id: string, input: AppUpdate): Promise<AppItem> {
  return mutate((config) => {
    const idx = config.apps.findIndex((a) => a.id === id);
    if (idx === -1) throw new NotFoundError("App not found");
    const { groupName, ...rest } = input;
    const next: Record<string, unknown> = { ...config.apps[idx], ...withoutUndefined(rest) };
    if (groupName !== undefined) next.group = resolveGroupName(config, groupName);
    // null means "back to the default": drop the key.
    for (const [k, v] of Object.entries(next)) if (v === null) delete next[k];
    // Its address taken away, or its push check, with the other gone (#775).
    if (needsUrl(next as AppItem)) throw new InvalidItemError(NEEDS_URL);
    config.apps[idx] = withPushToken(next as AppItem);
    return config.apps[idx];
  });
}

export async function deleteApp(id: string): Promise<void> {
  await mutate((config) => {
    config.apps = config.apps.filter((a) => a.id !== id);
  });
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

export async function updateBookmark(
  id: string,
  input: Partial<Omit<BookmarkInput, "groupName">> & { groupName?: string }
): Promise<BookmarkItem> {
  return mutate((config) => {
    const idx = config.bookmarks.findIndex((b) => b.id === id);
    if (idx === -1) throw new NotFoundError("Bookmark not found");
    const { groupName, ...rest } = input;
    const next: Record<string, unknown> = {
      ...config.bookmarks[idx],
      ...withoutUndefined(rest),
      ...(groupName !== undefined ? { group: resolveGroupName(config, groupName) } : {}),
    };
    // null means "back to the default": drop the key (the audience, #423).
    for (const [k, v] of Object.entries(next)) if (v === null) delete next[k];
    config.bookmarks[idx] = next as BookmarkItem;
    return config.bookmarks[idx];
  });
}

export async function deleteBookmark(id: string): Promise<void> {
  await mutate((config) => {
    config.bookmarks = config.bookmarks.filter((b) => b.id !== id);
  });
}

export async function reorderBookmarks(ids: string[]): Promise<BookmarkItem[]> {
  return mutate((config) => {
    config.bookmarks = applyOrder(config.bookmarks, ids);
    return config.bookmarks;
  });
}
