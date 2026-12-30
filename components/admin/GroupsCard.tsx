"use client";

import { useId, useState } from "react";
import type { WidgetInstance } from "@/lib/schema";
import { GROUP_COLORS, MAX_GROUP_NAME, type GroupColor } from "@/lib/schema";
import { findGroupByName, groupUsage } from "@/lib/groups";
import { EmptyState } from "@/components/kit/states";
import IconChooser from "./IconChooser";
import { useConfirm } from "./Confirm";
import { useToast } from "./Toast";
import type { GroupsState } from "./useGroups";
import type { ItemsState } from "./useAdminData";
import { Card, ListPanel, MaxLengthNote, MoveButtons, RemoveButton, controlClasses } from "./ui";

const COLOR_LABELS: Record<GroupColor, string> = {
  violet: "Violet",
  sky: "Sky",
  emerald: "Emerald",
  amber: "Amber",
  rose: "Rose",
};

// The groups apps and bookmarks belong to (#299): rename (onto another
// group's name merges the two), reorder (the bookmarks widgets' order), and
// delete once nothing uses a group. Groups are made by naming one in an app
// or bookmark form.
export default function GroupsCard({
  groupsState,
  items,
  widgets,
}: {
  groupsState: GroupsState;
  items: ItemsState;
  // For the usage counts: a widget filtered to a group uses it too (#398).
  widgets: WidgetInstance[];
}) {
  const { groups, save } = groupsState;
  // Names being typed, by group id, until committed on blur or Enter.
  const [names, setNames] = useState<Record<string, string>>({});
  // Each row's limit note, which describes its name's box.
  const noteId = useId();
  const dropName = (id: string) =>
    setNames((n) => Object.fromEntries(Object.entries(n).filter(([k]) => k !== id)));
  const confirm = useConfirm();
  const toast = useToast();
  const usage = groupUsage(items.apps, items.bookmarks, widgets);
  // The list with one group's icon or color changed; "" or undefined drops it.
  const withStyle = (id: string, patch: { icon?: string; color?: GroupColor }) =>
    groups.map((g) => {
      if (g.id !== id) return g;
      const next = { ...g, ...patch };
      if (!next.icon) delete next.icon;
      if (!next.color) delete next.color;
      return next;
    });
  const persist = async (next: typeof groups, done: string) => {
    try {
      // The items' groups, for the usage counts; a merge moves some.
      const moved = await save(next);
      items.setApps(moved.apps);
      items.setBookmarks(moved.bookmarks);
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the groups", "error");
    }
  };
  const commitName = async (id: string) => {
    const typed = names[id];
    dropName(id);
    const current = groups.find((g) => g.id === id);
    const to = typed?.trim();
    if (!current || !to || to === current.name) return;
    const other = findGroupByName(groups, to);
    if (other && other.id !== id) {
      const ok = await confirm({
        title: `Merge “${current.name}” into “${other.name}”?`,
        message: `Every app and bookmark in “${current.name}” moves into “${other.name}”.`,
        confirmLabel: "Merge",
      });
      if (!ok) return;
    }
    await persist(
      groups.map((g) => (g.id === id ? { ...g, name: other && other.id !== id ? other.name : to } : g)),
      other && other.id !== id ? "Groups merged" : "Group renamed"
    );
  };
  return (
    <Card
      title="Groups"
      intro="The groups apps and bookmarks belong to. Bookmarks widgets list them in this order, and an Applications widget can show one. Start a group by choosing New group in an app or a bookmark. An icon and a color mark a group's bookmark card and its app tags."
    >
      {groups.length === 0 ? (
        <EmptyState inset title="No groups yet" />
      ) : (
        <ListPanel>
          {groups.map((g, i) => {
            const u = usage.get(g.id);
            const count = u
              ? [
                  u.apps && `${u.apps} app${u.apps === 1 ? "" : "s"}`,
                  u.bookmarks && `${u.bookmarks} bookmark${u.bookmarks === 1 ? "" : "s"}`,
                  u.widgets && `${u.widgets} widget${u.widgets === 1 ? "" : "s"}`,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Unused";
            return (
              <div key={g.id} className="flex flex-wrap items-center gap-2">
                {groups.length > 1 && (
                  <MoveButtons
                    index={i}
                    count={groups.length}
                    label={`group ${g.name}`}
                    onMove={(from, to) => {
                      const next = [...groups];
                      const [moved] = next.splice(from, 1);
                      next.splice(to, 0, moved);
                      void persist(next, "Group order saved");
                    }}
                  />
                )}
                <IconChooser
                  value={g.icon ?? ""}
                  onChange={(icon) => void persist(withStyle(g.id, { icon }), "Group icon saved")}
                  label={`Icon for the ${g.name} group`}
                  name={g.name}
                />
                {/* Says so at its limit, which it stopped at without a word. */}
                <span className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
                  <input
                    value={names[g.id] ?? g.name}
                    maxLength={MAX_GROUP_NAME}
                    onChange={(e) => setNames((n) => ({ ...n, [g.id]: e.target.value }))}
                    onBlur={() => void commitName(g.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") dropName(g.id);
                    }}
                    aria-label={`Name of the ${g.name} group`}
                    aria-describedby={`${noteId}-${g.id}`}
                    className={`${controlClasses} min-w-0`}
                  />
                  <MaxLengthNote id={`${noteId}-${g.id}`} value={names[g.id] ?? g.name} max={MAX_GROUP_NAME} />
                </span>
                <select
                  value={g.color ?? ""}
                  onChange={(e) =>
                    void persist(
                      withStyle(g.id, { color: (e.target.value || undefined) as GroupColor | undefined }),
                      "Group color saved"
                    )
                  }
                  aria-label={`Color of the ${g.name} group`}
                  className={`${controlClasses} ${g.color ? `group-color-${g.color}` : ""}`}
                >
                  <option value="">No color</option>
                  {GROUP_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {COLOR_LABELS[c]}
                    </option>
                  ))}
                </select>
                <span className="w-32 shrink-0 text-right text-xs text-ink-55">{count}</span>
                {!u && (
                  <RemoveButton
                    label={`Delete the group “${g.name}”`}
                    onClick={() => void persist(groups.filter((x) => x.id !== g.id), "Group deleted")}
                  />
                )}
              </div>
            );
          })}
        </ListPanel>
      )}
    </Card>
  );
}
