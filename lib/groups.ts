// Groups (#299): the pure helpers shared by the dashboard, the admin and the
// server. Items store a group's id; the `groups` list gives names and order.
import type { AppItem, BookmarkItem, Group, InstanceOf, WidgetInstance } from "./schema";

// The heading for bookmarks with no (or a since-removed) group.
export const UNGROUPED_LABEL = "Other";

// A group's display name: its name, else the id itself for one the list
// doesn't carry (a hand edit), else "Other" for none.
export function groupName(groups: readonly Group[], id: string): string {
  if (!id) return UNGROUPED_LABEL;
  return groups.find((g) => g.id === id)?.name ?? id;
}

// The existing group a typed name means: same name, any case, ignoring
// surrounding spaces.
export function findGroupByName(groups: readonly Group[], name: string): Group | undefined {
  const key = name.trim().toLowerCase();
  return key ? groups.find((g) => g.name.trim().toLowerCase() === key) : undefined;
}

// `icon` and `color` are the group's own (#316), absent when it has none.
export type BookmarkGroupView = { id: string; name: string; items: BookmarkItem[] } & Pick<Group, "icon" | "color">;

// Bookmarks under their groups: groups in list order, then any group id the
// list doesn't carry in first-seen order, each keeping the bookmarks' own
// order. Only groups with bookmarks appear.
export function groupBookmarks(
  bookmarks: readonly BookmarkItem[],
  groups: readonly Group[]
): BookmarkGroupView[] {
  const byGroup = new Map<string, BookmarkItem[]>();
  for (const b of bookmarks) {
    const list = byGroup.get(b.group) ?? [];
    list.push(b);
    byGroup.set(b.group, list);
  }
  const order = [...groups.map((g) => g.id), ...byGroup.keys()];
  const out: BookmarkGroupView[] = [];
  const done = new Set<string>();
  for (const id of order) {
    const items = byGroup.get(id);
    if (!items || done.has(id)) continue;
    done.add(id);
    const group = groups.find((g) => g.id === id);
    out.push({
      id,
      name: groupName(groups, id),
      items,
      ...(group?.icon ? { icon: group.icon } : {}),
      ...(group?.color ? { color: group.color } : {}),
    });
  }
  return out;
}

// Whether an apps widget's filter (#299) takes this app. Tags match in any
// case.
export function appMatches(app: AppItem, filter: InstanceOf<"apps">["filter"]): boolean {
  // A check alone (#662) is on no card.
  if (app.onBoards === false) return false;
  if (filter.group && app.group !== filter.group) return false;
  if (filter.tag) {
    const tag = filter.tag.toLowerCase();
    if (!app.tags.some((t) => t.toLowerCase() === tag)) return false;
  }
  if (filter.private === "hide" && app.private) return false;
  if (filter.private === "only" && !app.private) return false;
  return true;
}

// Every tag in use, in first-seen order (case-insensitive), for pickers.
export function allTags(apps: readonly Pick<AppItem, "tags">[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of apps)
    for (const t of a.tags) {
      if (seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(t);
    }
  return out;
}

// How many apps and bookmarks each group holds, by id.
export function groupUsage(
  apps: readonly Pick<AppItem, "group">[],
  bookmarks: readonly Pick<BookmarkItem, "group">[],
  // The apps and bookmarks widgets filtered to a group count as a use too
  // (#398): deleting the group would leave such a widget empty for good.
  widgets: readonly WidgetInstance[] = []
): Map<string, { apps: number; bookmarks: number; widgets: number }> {
  const out = new Map<string, { apps: number; bookmarks: number; widgets: number }>();
  const bump = (id: string, key: "apps" | "bookmarks" | "widgets") => {
    if (!id) return;
    const u = out.get(id) ?? { apps: 0, bookmarks: 0, widgets: 0 };
    u[key]++;
    out.set(id, u);
  };
  for (const a of apps) bump(a.group, "apps");
  for (const b of bookmarks) bump(b.group, "bookmarks");
  for (const w of widgets) bump(widgetGroupFilter(w), "widgets");
  return out;
}

// The group an apps or bookmarks widget is filtered to, "" for none or for
// any other widget.
export function widgetGroupFilter(w: WidgetInstance): string {
  return (w.type === "apps" || w.type === "bookmarks") && w.filter.group ? w.filter.group : "";
}

// The widgets with their group filters moved as a merge moved them (#398):
// `merged` maps each merged-away group id to the one it merged into.
export function remapWidgetGroups(widgets: WidgetInstance[], merged: Record<string, string>): WidgetInstance[] {
  if (Object.keys(merged).length === 0) return widgets;
  return widgets.map((w) => {
    const from = widgetGroupFilter(w);
    const to = merged[from];
    if (!to || !(w.type === "apps" || w.type === "bookmarks")) return w;
    return { ...w, filter: { ...w.filter, group: to } } as WidgetInstance;
  });
}
