"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import type { AppItem, Group, WidgetInstance } from "@/lib/schema";
import type { AppStatus, StatusResponse } from "@/lib/status";
import Icon from "@/components/Icon";
import { StateDot } from "@/components/StatusTimeline";
import { usePolling } from "@/components/usePolling";
import { buttonClasses } from "@/lib/buttons";
import { allTags, groupName } from "@/lib/groups";
import { Button, DragGrip, PrivateChip, UnmonitoredChip, controlClasses } from "../ui";
import { useReorder, dropIndicatorClass, reorder } from "../useReorder";
import { useToast } from "../Toast";
import { fetchWithReauth } from "../reauth";
import { useConfirm } from "../Confirm";
import { apiErrorMessage } from "../apiError";
import GroupsCard from "../GroupsCard";
import type { GroupsState } from "../useGroups";
import type { ItemsState } from "../useAdminData";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { useItemEditor } from "../editor/useItemEditor";
import { VisibilityFields, visibilitySummary } from "../editor/fields";
import type { Target } from "../editor/editorMachine";
import { AppDetails, AppMonitoring } from "./AppPanes";
import { BLANK_APP, appPayload, appSummaries, draftOfApp, host, stateWord, validateApp, type AppDraft } from "./appDraft";

// The Apps page (#585): the list, and the editor a row opens into, in place.
// An app saves as it is changed; a new one is added at the end of the list,
// where its editor opened. The list, its order and the groups are the admin
// frame's (AdminContext), so they outlast this page.

const STATUS_POLL_MS = 60_000;
const NO_GROUP = "\u0000none";

// Whether an app has per-check overrides, which is when its editor opens
// with "Advanced check settings" showing (#495).
const hasCheckOverrides = (d: AppDraft) =>
  Boolean(d.interval || d.timeout || d.retries || (d.certWarnDays && d.checkType !== "tls"));

export default function AppsManager({
  items,
  groupsState,
  statusChecksEnabled,
  statusInterval,
  widgets = [],
  initialEdit,
}: {
  // The shared app list (#317) and group list (#299).
  items: ItemsState;
  groupsState: GroupsState;
  // Whether status checks are on, and their interval (minutes): the default
  // an app's own interval overrides.
  statusChecksEnabled: boolean;
  statusInterval: number;
  // For the groups' usage counts under Manage groups (#398).
  widgets?: WidgetInstance[];
  // The app the address named (?edit=<id>).
  initialEdit?: string;
}) {
  const { apps, setApps } = items;
  const { groups, setGroups, refresh: refreshGroups } = groupsState;
  const toast = useToast();
  const confirm = useConfirm();

  // Each app's live state, for its row and its editor.
  const [statuses, setStatuses] = useState<Map<string, AppStatus>>(new Map());
  const loadStatuses = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/status", { cache: "no-store", signal });
      if (!res.ok) return;
      const data = (await res.json()) as StatusResponse;
      if (!signal.aborted && Array.isArray(data?.results)) setStatuses(new Map(data.results.map((r) => [r.id, r])));
    } catch {
      // The next poll tries again.
    }
  }, []);
  usePolling(loadStatuses, STATUS_POLL_MS, { enabled: statusChecksEnabled });

  const [advancedOpen, setAdvancedOpen] = useState(false);
  // The app last opened or added stays in the list whatever the filter says
  // (rule 5), until the filter is changed.
  const [pinned, setPinned] = useState<string | null>(null);

  async function send(url: string, method: "PUT" | "POST", d: AppDraft, keepalive?: boolean): Promise<AppItem> {
    let res: Response;
    try {
      res = await fetchWithReauth(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(appPayload(d, method === "PUT")),
        keepalive,
      });
    } catch {
      throw new Error("the server couldn't be reached.");
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(apiErrorMessage(data, "the server turned it down."));
    }
    const saved = (await res.json()) as AppItem;
    // Naming a group that didn't exist created it server-side.
    if (saved.group && !groups.some((g) => g.id === saved.group)) void refreshGroups();
    return saved;
  }

  const editor = useItemEditor<AppDraft>({
    basePath: "/admin/apps",
    initialEdit,
    draftOf: (target) => {
      if (target.kind === "new") return BLANK_APP;
      const app = apps.find((a) => a.id === target.id);
      return app ? draftOfApp(app, groups) : null;
    },
    stored: (d) => appPayload(d, true),
    validate: validateApp,
    save: async (id, d, opts) => {
      const saved = await send(`/api/apps/${id}`, "PUT", d, opts?.keepalive);
      setApps((prev) => prev.map((a) => (a.id === id ? saved : a)));
    },
    add: async (d) => {
      const saved = await send("/api/apps", "POST", d);
      setApps((prev) => [...prev, saved]);
      setPinned(saved.id);
      if (saved.checkType === "push") {
        // Its editor stays open on the app as stored, so the push URL the
        // server just minted is there to copy (#294).
        toast("Application added — copy its push URL below");
        return { id: saved.id, reopen: { section: "monitoring" } };
      }
      toast("Application added");
      return { id: saved.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const editing = target !== null;

  function open(next: Target, anchor?: Element | null) {
    const d = next.kind === "item" ? apps.find((a) => a.id === next.id) : null;
    setAdvancedOpen(d ? hasCheckOverrides(draftOfApp(d, groups)) : false);
    if (next.kind === "item") setPinned(next.id);
    editor.requestOpen(next, { anchor });
  }

  async function handleDelete(id: string) {
    const index = apps.findIndex((a) => a.id === id);
    const removed = index >= 0 ? apps[index] : undefined;
    const ok = await confirm({
      title: removed ? `Delete “${removed.name}”?` : "Delete this application?",
      message: "It's removed from the dashboard, search, and the status page.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/apps/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast(apiErrorMessage(data, "Failed to delete"), "error");
        return;
      }
    } catch {
      toast("Failed to delete", "error");
      return;
    }
    editor.dropIfOpen(id);
    setApps((prev) => prev.filter((a) => a.id !== id));
    if (!removed) {
      toast("Application deleted");
      return;
    }
    // Undo restores the same row (same id, so history and favorites still
    // match) at its old position (#307).
    toast(`Deleted “${removed.name}”`, "success", {
      label: "Undo",
      onClick: () => void undoDelete(removed, index),
    });
  }

  async function undoDelete(item: AppItem, index: number) {
    try {
      const res = await fetch("/api/apps/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item, index }),
      });
      if (!res.ok) throw new Error();
      setApps(await res.json());
      toast(`Restored “${item.name}”`);
    } catch {
      toast("Couldn't undo the delete", "error");
    }
  }

  async function persistOrder(next: AppItem[]) {
    const previous = apps;
    setApps(next); // optimistic
    // A network failure counts as a failure too (#399): the order goes back
    // and the toast says so, instead of an unhandled rejection.
    let ok = false;
    try {
      const res = await fetchWithReauth("/api/apps", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: next.map((a) => a.id) }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      setApps(previous);
      toast("Couldn't save the new order", "error");
    }
  }
  const { handlers, grip, dragIndex, overIndex, dropEdge } = useReorder(apps, persistOrder);
  const moveTo = (from: number, to: number) => {
    if (from !== to && to >= 0 && to < apps.length) void persistOrder(reorder(apps, from, to));
  };

  // Select mode (#299): tick apps to move them to a group or tag them.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const toggleSelected = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Ticked apps that still exist (one may have been deleted meanwhile).
  const selectedIds = apps.filter((a) => selected.has(a.id)).map((a) => a.id);

  async function bulkUpdate(change: { groupName?: string; addTags?: string[] }) {
    try {
      const res = await fetch("/api/apps/bulk", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, ...change }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast(apiErrorMessage(data, "Couldn't update the apps"), "error");
        return;
      }
      setApps(data.apps);
      setGroups(data.groups);
      const n = selectedIds.length;
      const what = n === 1 ? "1 app" : `${n} apps`;
      toast(
        change.groupName !== undefined
          ? change.groupName.trim()
            ? `Moved ${what} to ${change.groupName.trim()}`
            : `Took ${what} out of their groups`
          : `Tagged ${what}`
      );
      setSelected(new Set());
    } catch {
      toast("Couldn't update the apps", "error");
    }
  }

  // The filter: text, and one group. The open app stays in the list whatever
  // the filter says (rule 5).
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const filtering = query.trim() !== "" || groupFilter !== null;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) => {
      if (a.id === openId || a.id === pinned) return true;
      if (groupFilter !== null && (groupFilter === NO_GROUP ? a.group : a.group !== groupFilter)) return false;
      if (!q) return true;
      return [a.name, a.subtitle, a.url, ...a.tags].some((v) => v.toLowerCase().includes(q));
    });
  }, [apps, query, groupFilter, openId, pinned]);
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of apps) counts.set(a.group || NO_GROUP, (counts.get(a.group || NO_GROUP) ?? 0) + 1);
    return counts;
  }, [apps]);
  const usedGroups = groups.filter((g) => groupCounts.has(g.id));

  const [managingGroups, setManagingGroups] = useState(false);
  // Rows can be dragged when the list is whole and nothing is being edited.
  const canDrag = !filtering && !editing && !selecting;

  const openApp = openId ? apps.find((a) => a.id === openId) : undefined;
  const set = editor.update;

  const editorNode =
    target && draft ? (
      <InPlaceEditor
        label={target.kind === "new" ? "New app" : `Edit ${draft.name.trim() || "app"}`}
        icon={<Icon icon={draft.icon} name={draft.name || "?"} size={24} />}
        title={draft.name.trim() || (target.kind === "new" ? "New app" : "Unnamed app")}
        statusLine={
          target.kind === "new" ? (
            "It joins the end of the list."
          ) : (
            <>
              {statusChecksEnabled && draft.monitor && <StateDot status={statuses.get(target.id)} />}
              <span className="truncate">
                {statusChecksEnabled && draft.monitor ? `${stateWord(statuses.get(target.id))} · ` : ""}
                {host(draft.url)}
              </span>
            </>
          )
        }
        listName="Apps"
        noun="app"
        state={state}
        adding={editor.adding}
        section={editor.section || "details"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={() => void editor.addNow()}
        onDelete={target.kind === "item" ? () => void handleDelete(target.id) : undefined}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={[
          {
            id: "details",
            label: "Details",
            summary: appSummaries(draft, statusChecksEnabled, undefined).details,
            content: <AppDetails d={draft} set={set} groups={groups} tags={allTags(apps)} />,
          },
          {
            id: "visibility",
            label: "Visibility",
            summary: visibilitySummary(draft),
            content: (
              <VisibilityFields
                idPrefix="app-audience"
                noun="app"
                value={draft}
                onChange={(v) => set({ ...draft, ...v })}
                note="A hidden app is still checked and alerted on. It is hidden everywhere, the status page included."
              />
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            summary: appSummaries(draft, statusChecksEnabled, openId ? statuses.get(openId) : undefined).monitoring,
            content: (
              <AppMonitoring
                d={draft}
                set={set}
                id={openId}
                status={openId ? statuses.get(openId) : undefined}
                pushToken={openApp?.pushToken ?? ""}
                checksOn={statusChecksEnabled}
                defaultInterval={statusInterval}
                advancedOpen={advancedOpen}
                onAdvancedOpen={setAdvancedOpen}
              />
            ),
          },
        ]}
      />
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* Keeps the heading outline h1 → h2 → h3 for screen readers (#274). */}
      <h2 className="sr-only">Your applications</h2>
      <div data-steps-aside className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 basis-48 items-center sm:max-w-64">
          <span className="sr-only">Filter apps</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPinned(null);
            }}
            placeholder="Filter apps"
            className={`${controlClasses} w-full py-1.5 text-sm`}
          />
        </label>
        <span className="hidden flex-1 sm:block" />
        <button
          type="button"
          aria-expanded={managingGroups}
          aria-controls="apps-groups"
          onClick={() => setManagingGroups((o) => !o)}
          className={buttonClasses("ghost", "sm")}
        >
          Manage groups
        </button>
        <button
          type="button"
          aria-pressed={selecting}
          disabled={editing || apps.length === 0}
          onClick={() => {
            setSelecting((s) => !s);
            setSelected(new Set());
          }}
          className={buttonClasses("ghost", "sm")}
        >
          Select
        </button>
        <button type="button" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
          Add app
        </button>
      </div>

      {(usedGroups.length > 0 || statusChecksEnabled) && (
        <div data-steps-aside className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {usedGroups.length > 0 && (
            <div role="group" aria-label="Show one group" className="flex flex-wrap gap-1">
              {[
                { id: null as string | null, label: "All", count: apps.length },
                ...usedGroups.map((g) => ({ id: g.id as string | null, label: g.name, count: groupCounts.get(g.id) ?? 0 })),
                ...(groupCounts.has(NO_GROUP) ? [{ id: NO_GROUP as string | null, label: "No group", count: groupCounts.get(NO_GROUP) ?? 0 }] : []),
              ].map((f) => (
                <button
                  key={f.id ?? "all"}
                  type="button"
                  aria-pressed={groupFilter === f.id}
                  onClick={() => {
                    setGroupFilter(f.id);
                    setPinned(null);
                  }}
                  className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    groupFilter === f.id
                      ? "border-fg/25 bg-fg/10 font-medium text-fg"
                      : "border-fg/10 text-ink-70 hover:bg-fg/5 hover:text-fg"
                  }`}
                >
                  {f.label} <span className="text-ink-50">{f.count}</span>
                </button>
              ))}
            </div>
          )}
          <span className="flex-1" />
          <p className="flex items-center gap-2 text-xs text-ink-50">
            {statusChecksEnabled ? (
              <>
                <span aria-hidden className="h-2 w-2 rounded-full bg-status-up" />
                Checks on, every {statusInterval} min
              </>
            ) : (
              <>
                Status checks are off.{" "}
                <Link href="/admin/checks" className="underline underline-offset-2 hover:text-ink-80">
                  Checks
                </Link>
              </>
            )}
          </p>
        </div>
      )}

      {managingGroups && (
        <div id="apps-groups" data-steps-aside className="max-w-3xl">
          <GroupsCard groupsState={groupsState} items={items} widgets={widgets} />
        </div>
      )}

      {selecting && (
        <BulkBar
          count={selectedIds.length}
          groups={groups}
          tags={allTags(apps)}
          onMove={(name) => void bulkUpdate({ groupName: name })}
          onTag={(tag) => void bulkUpdate({ addTags: [tag] })}
          onDone={() => {
            setSelecting(false);
            setSelected(new Set());
          }}
        />
      )}

      <section aria-label="Apps" data-editor-host className="glass-card @container p-2 [--surface-lift:0px]">
        {apps.length > 0 && (
          <div
            data-steps-aside
            aria-hidden
            className="flex items-center gap-3 border-b border-fg/10 px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wider text-ink-50 uppercase"
          >
            {selecting && <span className="w-4 shrink-0 pointer-coarse:w-5" />}
            <span className="w-5 shrink-0" />
            <span className="min-w-0 flex-1">App</span>
            {usedGroups.length > 0 && <span className="hidden w-32 shrink-0 @[46rem]:block">Group</span>}
            <span className="hidden w-36 shrink-0 @[46rem]:block">Who sees it</span>
            {statusChecksEnabled && <span className="w-6 shrink-0 @[30rem]:w-28">Status</span>}
            <span className="w-11 shrink-0" />
          </div>
        )}
        {apps.length === 0 && target?.kind !== "new" && (
          <p className="px-3 py-6 text-sm text-ink-50">No apps yet. Add your first one.</p>
        )}
        {apps.length > 0 && shown.length === 0 && <p className="px-3 py-6 text-sm text-ink-50">No apps match the filter.</p>}
        {shown.map((app) => {
          const index = apps.indexOf(app);
          if (app.id === openId) return <div key={app.id}>{editorNode}</div>;
          const status = statuses.get(app.id);
          const group = app.group ? groups.find((g) => g.id === app.group) : undefined;
          return (
            <div
              key={app.id}
              data-row={app.id}
              data-steps-aside
              {...(canDrag ? handlers(index) : {})}
              className={`flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-fg/[0.04] ${dropIndicatorClass(
                index,
                { dragIndex, overIndex, dropEdge }
              )} ${dragIndex === index ? "opacity-50" : ""}`}
            >
              {/* In Select mode the row itself is the tick (its button says
                  so); the box shows it, and takes a click as well. */}
              {selecting && (
                <input
                  type="checkbox"
                  checked={selected.has(app.id)}
                  onChange={() => toggleSelected(app.id)}
                  aria-hidden
                  tabIndex={-1}
                  className="h-4 w-4 shrink-0 accent-[var(--accent-from)] pointer-coarse:h-5 pointer-coarse:w-5"
                />
              )}
              <span className={`flex w-5 shrink-0 justify-center ${canDrag ? "" : "invisible"}`}>
                <DragGrip {...grip(index)} />
              </span>
              {/* The button is the app's name and stretches over this cell,
                  so its accessible name ("Edit Plex") holds the text it
                  shows, and a press anywhere on the cell opens the app. */}
              <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
                <Icon icon={app.icon} name={app.name} size={24} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">
                    {/* min-w-0: a flex item won't shrink below its content,
                        so truncate can't clip without it */}
                    <button
                      type="button"
                      data-row-open
                      aria-label={selecting ? `Select ${app.name}` : `Edit ${app.name}`}
                      aria-pressed={selecting ? selected.has(app.id) : undefined}
                      onClick={(e) =>
                        selecting ? toggleSelected(app.id) : open({ kind: "item", id: app.id }, e.currentTarget.closest("[data-row]"))
                      }
                      className="row-open min-w-0 truncate text-left font-medium"
                    >
                      {app.name}
                    </button>
                    {app.private && (
                      <span className="@[46rem]:hidden">
                        <PrivateChip />
                      </span>
                    )}
                    {statusChecksEnabled && app.monitor === false && <UnmonitoredChip />}
                    {editor.flashId === app.id && (
                      <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                        Saved
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-ink-50">
                    {app.subtitle ? `${app.subtitle} · ${host(app.url)}` : host(app.url)}
                    {app.tags.length > 0 && <span className="text-ink-45"> · {app.tags.map((t) => `#${t}`).join(" ")}</span>}
                  </span>
                </span>
              </div>
              {usedGroups.length > 0 && (
                <span className="hidden w-32 shrink-0 text-xs @[46rem]:block">
                  {app.group ? <GroupChip group={group} name={groupName(groups, app.group)} /> : <span className="text-ink-45">None</span>}
                </span>
              )}
              <span className="hidden w-36 shrink-0 truncate text-xs text-ink-70 @[46rem]:block">
                {visibilitySummary({ private: app.private, audience: app.audience ?? null, some: true })}
              </span>
              {statusChecksEnabled && (
                <span className="flex w-6 shrink-0 items-center gap-2 text-xs text-ink-70 @[30rem]:w-28">
                  {app.monitor === false ? (
                    <span className="hidden text-ink-45 @[30rem]:inline">Not checked</span>
                  ) : (
                    <>
                      <StateDot status={status} />
                      <span className="hidden truncate @[30rem]:inline">{stateWord(status)}</span>
                      <span className="sr-only @[30rem]:hidden">{stateWord(status)}</span>
                    </>
                  )}
                </span>
              )}
              <RowMenu
                label={`More for ${app.name}`}
                actions={[
                  { label: "Edit", onSelect: () => open({ kind: "item", id: app.id }) },
                  { label: "Move up", onSelect: () => moveTo(index, index - 1), disabled: filtering || editing || index === 0 },
                  { label: "Move down", onSelect: () => moveTo(index, index + 1), disabled: filtering || editing || index === apps.length - 1 },
                  { label: "Move to top", onSelect: () => moveTo(index, 0), disabled: editing || index === 0 },
                  { label: "Move to end", onSelect: () => moveTo(index, apps.length - 1), disabled: editing || index === apps.length - 1 },
                  { label: "Delete", onSelect: () => void handleDelete(app.id), danger: true },
                ]}
              />
            </div>
          );
        })}
        {/* A new app's editor opens at the end, where the app will be. */}
        {target?.kind === "new" && editorNode}
      </section>
    </div>
  );
}

// The bar over the list in Select mode (#299): move the ticked apps to a
// group (an existing one, or a new name; empty takes them out of their
// groups), or add a tag to each.
function BulkBar({
  count,
  groups,
  tags,
  onMove,
  onTag,
  onDone,
}: {
  count: number;
  groups: Group[];
  tags: string[];
  onMove: (groupName: string) => void;
  onTag: (tag: string) => void;
  onDone: () => void;
}) {
  const [group, setGroup] = useState("");
  const [tag, setTag] = useState("");
  return (
    <div
      role="region"
      aria-label="Change the selected apps"
      className="glass-card flex flex-wrap items-end gap-3 px-4 py-3 text-sm [--surface-lift:0px]"
    >
      <span className="self-center font-medium text-ink-80">
        {count === 0 ? "Tick the apps to change" : count === 1 ? "1 app selected" : `${count} apps selected`}
      </span>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onMove(group);
          setGroup("");
        }}
      >
        <input
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          list="bulk-app-groups"
          placeholder="Group (empty for none)"
          aria-label="Group to move the selected apps to"
          className={`${controlClasses} w-48 py-1.5 text-sm`}
        />
        <datalist id="bulk-app-groups">
          {groups.map((g) => (
            <option key={g.id} value={g.name} />
          ))}
        </datalist>
        <Button type="submit" variant="ghost" size="sm" disabled={count === 0}>
          Move
        </Button>
      </form>
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tag.trim()) return;
          onTag(tag);
          setTag("");
        }}
      >
        <input
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          list="bulk-app-tags"
          placeholder="Tag"
          aria-label="Tag to add to the selected apps"
          className={`${controlClasses} w-32 py-1.5 text-sm`}
        />
        <datalist id="bulk-app-tags">
          {tags.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <Button type="submit" variant="ghost" size="sm" disabled={count === 0 || !tag.trim()}>
          Add tag
        </Button>
      </form>
      <Button type="button" variant="ghost" size="sm" onClick={onDone} className="ml-auto">
        Done
      </Button>
    </div>
  );
}

// An app's group, with the group's own icon and color when it has them (#316).
function GroupChip({ group, name }: { group?: Group; name: string }) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full border border-fg/15 px-2 py-0.5 ${
        group?.color ? `group-color-${group.color}` : ""
      }`}
    >
      {group?.icon && <Icon icon={group.icon} name={name} size={12} />}
      <span className="truncate">{name}</span>
    </span>
  );
}
