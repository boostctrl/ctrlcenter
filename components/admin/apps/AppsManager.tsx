"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { onABoard, type AppItem, type Board, type Group, type Integration, type WidgetInstance } from "@/lib/schema";
import type { ResolvedSets } from "@/lib/permissions";
import { tileChoices } from "@/lib/services/ids";
import { checkSignature, tookWords } from "@/lib/status";
import { EmptyState } from "@/components/kit/states";
import Icon from "@/components/Icon";
import { StateDot } from "@/components/StatusTimeline";
import { buttonClasses } from "@/lib/buttons";
import { allTags, groupName } from "@/lib/groups";
import { DragGrip, NoCardChip, OffBoardsChip, RowChip, ToggleRow, UnmonitoredChip, controlClasses } from "../ui";
import { useReorder, dropIndicatorClass, reorder } from "../useReorder";
import { useToast } from "../Toast";
import { useAsked } from "../useAsked";
import { fetchWithReauth } from "../reauth";
import { useConfirm } from "../Confirm";
import { apiErrorMessage } from "../apiError";
import GroupsCard from "../GroupsCard";
import { withOwnIcon } from "../ownIcon";
import type { GroupsState } from "../useGroups";
import type { ItemsState } from "../useAdminData";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { appForm } from "../editor/itemForm";
import { useItemEditor } from "../editor/useItemEditor";
import { useSharedItem } from "../editor/useSharedItem";
import { useOnBoards } from "../editor/useOnBoards";
import { useLiveAppStatuses } from "./useAppStatuses";
import { BulkBar, useBulkSelect } from "../bulk";
import { VisibilityFields } from "../editor/fields";
import { finds, visibilityOf, visibilitySummary } from "../editor/visibility";
import type { Target } from "../editor/editorMachine";
import { AppDetails, AppMonitoring, AppWake } from "./AppPanes";
import AppFiguresPane from "./AppFiguresPane";
import { BLANK_APP, appPayload, appSummaries, draftOfApp, draftOfFound, isBare, stateWord, tagsOf, validateApp, whereabouts, type AppDraft } from "./appDraft";
import FoundCard from "./FoundCard";
import { APP_FIELDS } from "@/lib/item-merge";
import { useRovingFocus } from "@/components/useRovingFocus";
import { isAdded, type FoundService } from "@/lib/discovery";

// The Apps page (#585): the list, and the editor a row opens into, in place.
// An app saves as it is changed; a new one is added at the end of the list,
// where its editor opened. The list, its order and the groups are the admin
// frame's (AdminContext), so they outlast this page.

const NO_GROUP = "\u0000none";
// What's sent of an app that's there already.
const appSent = (d: AppDraft) => appPayload(d, true);
// ?group= and ?groups= (useAsked).
const ASKED = ["group", "groups"];
const APP_NOUNS = { one: "app", many: "apps" };

// Whether an app has per-check overrides, which is when its editor opens
// with "Advanced check settings" showing (#495).
const hasCheckOverrides = (d: AppDraft) =>
  d.checkType !== "push" && Boolean(d.interval || d.timeout || d.retries || (d.certWarnDays && d.checkType !== "tls"));

export default function AppsManager({
  items,
  groupsState,
  statusChecksEnabled,
  statusInterval,
  confirmations,
  widgets = [],
  boards = [],
  integrations = [],
  permissions,
  initialEdit,
  initialSection,
  initialAdd,
  initialFilter = "",
}: {
  // The shared app list (#317) and group list (#299).
  items: ItemsState;
  groupsState: GroupsState;
  // Whether status checks are on, and their interval (minutes): the default
  // an app's own interval overrides.
  statusChecksEnabled: boolean;
  statusInterval: number;
  // How many failed checks in a row send an alert, or null with alerts off.
  confirmations: number | null;
  // For the groups' usage counts under Manage groups (#398).
  widgets?: WidgetInstance[];
  // The boards those are on, for an app none of them shows (#1521).
  boards?: Board[];
  // The integrations set up, so the services found aren't offered one twice
  // (#543).
  integrations?: Integration[];
  // What everyone, members and each group see (#1183), for who gets an
  // app's figures (#1231).
  permissions?: ResolvedSets | null;
  // The app the address named (?edit=<id>), and the section to open it on
  // (?section=, from the Checks page).
  initialEdit?: string;
  initialSection?: string;
  // ?add= (#735): the editor of a new one opens; ?add=check, on how it's
  // checked, from Monitors (#1359).
  initialAdd?: string;
  // ?filter= (#1101): what the filter starts at.
  initialFilter?: string;
}) {
  const { apps, setApps } = items;
  const { groups, setGroups } = groupsState;
  const toast = useToast();
  const confirm = useConfirm();
  const placement = useOnBoards("apps", { boards, widgets, groups });

  // Each app's live state, for its row and its editor.
  const { statuses, loaded: statusesLoaded, recheck } = useLiveAppStatuses(statusChecksEnabled, apps.some((a) => a.monitor && a.checkType === "push"));

  const [advancedOpen, setAdvancedOpen] = useState(false);
  // The app last opened or added stays in the list whatever the filter says
  // (rule 5), until the filter is changed.
  const [pinned, setPinned] = useState<string | null>(null);
  // An ignored service opened in a new app's editor (#663), till it's saved
  // or another editor opens.
  const fromFound = useRef<{ f: FoundService; added: () => void } | null>(null);

  const choices = useMemo(() => tileChoices(integrations), [integrations]);
  const shared = useSharedItem<AppItem, AppDraft>({
    url: "/api/apps",
    list: apps,
    setList: setApps,
    fields: APP_FIELDS,
    form: useMemo(() => appForm(choices), [choices]),
    draftOf: draftOfApp,
    sent: appSent,
    groupsState,
  });

  const editor = useItemEditor<AppDraft, AppItem>({
    basePath: "/admin/apps",
    initialEdit,
    initialSection,
    initialAdd: initialAdd ? (initialAdd === "check" ? { section: "monitoring" } : {}) : undefined,
    draftOf: (target) => {
      if (target.kind === "new") return BLANK_APP;
      const app = apps.find((a) => a.id === target.id);
      return app ? draftOfApp(app, groups) : null;
    },
    stored: appSent,
    shared,
    validate: validateApp,
    askedOn: (d) => (!d.name.trim() || (!d.url.trim() && d.checkType !== "push") ? "details" : null),
    save: async (id, d, opts) => {
      const before = apps.find((a) => a.id === id);
      const saved = await shared.save(id, d, opts);
      // A change to how it's checked: the state shown was the old check's
      // (#895), so it waits for, and fetches, the new one's.
      if (before && checkSignature(before) !== checkSignature(saved)) recheck(id);
      return saved;
    },
    add: async (typed) => {
      const d = await withOwnIcon(typed);
      const saved = await shared.add(appPayload(d, false));
      setApps((prev) => [...prev, saved]);
      setPinned(saved.id);
      // An ignored service, opened from the ignored list and saved as itself,
      // is taken off that list (#663).
      const found = fromFound.current;
      fromFound.current = null;
      if (found && isAdded(found.f, [saved])) found.added();
      if (saved.checkType === "push") {
        // Its editor stays open on the app as stored, so the push URL the
        // server just minted is there to copy (#294).
        placement.added("Application added", saved, d.groupName.trim(), "Copy its push URL for your job to call");
        return { id: saved.id, reopen: { section: "monitoring", draft: { ...d, iconChosen: true } } };
      }
      placement.added("Application added", saved, d.groupName.trim());
      return { id: saved.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const editing = target !== null;

  function open(next: Target, anchor?: Element | null, seed?: AppDraft) {
    fromFound.current = null;
    const d = next.kind === "item" ? apps.find((a) => a.id === next.id) : null;
    setAdvancedOpen(d ? hasCheckOverrides(draftOfApp(d, groups)) : false);
    if (next.kind === "item") setPinned(next.id);
    editor.requestOpen(next, { anchor, seed });
  }

  // A service found on a server (#542), added as it was found.
  async function addFound(f: FoundService) {
    try {
      const d = draftOfFound(f);
      const saved = await shared.add(appPayload(d, false));
      setApps((prev) => [...prev, saved]);
      setPinned(saved.id);
      placement.added(`Added ${saved.name}`, saved, d.groupName.trim());
    } catch (e) {
      toast(`Couldn't add ${f.name}: ${e instanceof Error ? e.message : "the server turned it down."}`, "error");
      throw e;
    }
  }

  async function handleDelete(id: string) {
    const listed = apps.find((a) => a.id === id);
    const ok = await confirm({
      title: listed ? `Delete “${listed.name}”?` : "Delete this application?",
      message: "It's removed from the dashboard, search, and the status page.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    let removed: { item: AppItem; index: number } | null | undefined;
    try {
      const res = await fetch(`/api/apps/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      removed = data?.removed;
      if (!res.ok) {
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
    // match) at its old position (#307), as it was stored: this page's may be
    // from before somebody else changed it (#1529's try-out).
    const { item, index } = removed;
    toast(`Deleted “${item.name}”`, "success", {
      label: "Undo",
      onClick: () => void undoDelete(item, index),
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

  // Select mode (#299, #594): tick apps to move, tag, share or delete them.
  const bulk = useBulkSelect({
    kind: "apps",
    noun: APP_NOUNS,
    items: apps,
    setItems: setApps,
    setGroups,
    deleteMessage: (n) => `${n === 1 ? "It's" : "They're"} removed from the dashboard, search, and the status page.`,
  });
  const { selecting } = bulk;

  // The filter: text, who sees one included, and one group. The open app stays in the list whatever
  // the filter says (rule 5).
  const [query, setQuery] = useState(initialFilter);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const filtering = query.trim() !== "" || groupFilter !== null;
  const found = useMemo(() => finds(apps, query, (a) => [a.name, a.subtitle, a.url, ...a.tags]), [apps, query]);
  const shown = useMemo(() => {
    return apps.filter((a) => {
      if (a.id === openId || a.id === pinned) return true;
      if (groupFilter !== null && (groupFilter === NO_GROUP ? a.group : a.group !== groupFilter)) return false;
      return found(a);
    });
  }, [apps, found, groupFilter, openId, pinned]);
  // How many of each group the words typed find: "All 17" stood over two.
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of apps) counts.set(a.group || NO_GROUP, (counts.get(a.group || NO_GROUP) ?? 0) + (found(a) ? 1 : 0));
    return counts;
  }, [apps, found]);
  const usedGroups = groups.filter((g) => groupCounts.has(g.id));
  // One Tab stop for the groups' row, on the one shown, and the arrows
  // within it (#1087), as ChipGroup's: each group was a stop of its own.
  const groupRove = useRovingFocus();

  const [managingGroups, setManagingGroups] = useState(false);
  // One group's apps, or what's done to the groups, for the search (#1536).
  useAsked(ASKED, (asked) => {
    const group = asked.get("group");
    if (group === null) return setManagingGroups(true);
    setQuery("");
    setPinned(null);
    setGroupFilter(groups.some((g) => g.id === group) ? group : null);
  });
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
              {statusChecksEnabled && draft.monitor && (
                <span className="flex h-4 shrink-0 items-center self-start">
                  <StateDot status={statuses.get(target.id)} />
                </span>
              )}
              {/* Up to three lines on a phone, as a line of words has: it
                  was cut before the address it's checked at (#1474). */}
              <span className="min-w-0 max-sm:line-clamp-3 max-sm:[overflow-wrap:anywhere] max-sm:whitespace-normal sm:truncate">
                {statusChecksEnabled && draft.monitor ? `${stateWord(statuses.get(target.id), statusesLoaded)} · ` : ""}
                {whereabouts(draft.url)}
                {draft.monitor && draft.checkType !== "push" && draft.checkUrl.trim() && whereabouts(draft.checkUrl) !== whereabouts(draft.url) ? `, checked at ${whereabouts(draft.checkUrl)}` : ""}
              </span>
            </>
          )
        }
        listName="Apps"
        noun="app"
        state={state}
        elsewhere={editor.elsewhere}
        adding={editor.adding}
        section={editor.section || "details"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onDoneTyping={editor.doneTyping}
        onAdd={() => void editor.addNow()}
        onDelete={target.kind === "item" ? () => void handleDelete(target.id) : undefined}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={[
          {
            id: "details",
            label: "Details",
            summary: appSummaries(draft, statusChecksEnabled, undefined).details,
            content: (
              <AppDetails
                d={draft}
                set={set}
                groups={groups}
                tags={allTags(apps)}
                groupNote={placement.note({ ...draft, tags: tagsOf(draft), onBoards: draft.onBoards && !isBare(draft) })}
              />
            ),
          },
          {
            id: "visibility",
            label: "Visibility",
            summary: draft.onBoards && !isBare(draft) ? visibilitySummary(draft) : `${visibilitySummary(draft)} · not on boards`,
            content: (
              <>
                <VisibilityFields
                  idPrefix="app-audience"
                  noun="app"
                  value={draft}
                  onChange={(v) => set({ ...draft, ...v })}
                  note="A hidden app is still checked and alerted on. It’s off the boards and the Status page, but a card of its service’s stays: that card has its own Who sees it."
                />
                {/* A check alone (#662): a router's ping, a DNS server. */}
                <ToggleRow
                  label="On boards"
                  hint={
                    `${isBare(draft) ? "It has no URL to open, so" : "Off,"} no Applications card shows it, nor a favorite or the search. It's still checked, alerted on, and listed on the status page and on Monitors.`
                  }
                  checked={draft.onBoards && !isBare(draft)}
                  disabled={isBare(draft)}
                  onChange={(onBoards) => set({ ...draft, onBoards })}
                />
              </>
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            summary: appSummaries(draft, statusChecksEnabled, openId ? statuses.get(openId) : undefined, statusesLoaded).monitoring,
            content: (
              <AppMonitoring
                d={draft}
                set={set}
                id={openId}
                asks={openApp ? checkSignature(openApp) : undefined}
                status={openId ? statuses.get(openId) : undefined}
                statusLoaded={statusesLoaded}
                pushToken={openApp?.pushToken ?? ""}
                checksOn={statusChecksEnabled}
                defaultInterval={statusInterval}
                confirmations={confirmations}
                advancedOpen={advancedOpen}
                onAdvancedOpen={setAdvancedOpen}
              />
            ),
          },
          {
            id: "figures",
            label: "Figures",
            summary: appSummaries(draft, statusChecksEnabled, undefined, false, choices).figures,
            content: (
              <AppFiguresPane
                d={draft}
                set={set}
                integrations={integrations}
                choices={choices}
                others={apps.filter((a) => a.id !== openId)}
                checksOn={statusChecksEnabled}
                response={openId && statuses.has(openId) ? (tookWords(statuses.get(openId)) ?? "–") : null}
                permissions={permissions}
              />
            ),
          },
          {
            id: "wake",
            label: "Wake-on-LAN",
            summary: appSummaries(draft, statusChecksEnabled, undefined).wake,
            content: <AppWake d={draft} set={set} />,
          },
        ]}
      />
    ) : null;

  const newApp = (
    <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
      New app
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <FoundCard
        apps={apps}
        integrations={integrations}
        onAdd={addFound}
        onEdit={(f, anchor, added) => {
          open({ kind: "new", at: f.key }, anchor, draftOfFound(f));
          if (added) fromFound.current = { f, added };
        }}
        skipTo="your-apps"
      />
      {/* Keeps the heading outline h1 → h2 → h3 for screen readers (#274),
          and where the found services' Skip to your apps lands (#794), and
          the security checklist's signed-out visitors (#1101). It's hidden
          in its place, a pixel high: `sr-only` puts it at the top of the
          page, where neither scrolled to the list. */}
      <h2 id="your-apps" tabIndex={-1} className="-mb-[17px] h-px scroll-mt-20 overflow-hidden outline-none">
        Your applications
      </h2>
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
          className={buttonClasses("ghost", "sm", { onPage: true })}
        >
          Manage groups
        </button>
        <button
          type="button"
          aria-pressed={selecting}
          disabled={editing || apps.length === 0}
          onClick={() => bulk.setSelecting(!selecting)}
          className={`marks-chosen ${buttonClasses("ghost", "sm", { onPage: true })}`}
        >
          Select
        </button>
        {/* With none yet it's in the card that says so (#1427). */}
        {apps.length > 0 && newApp}
      </div>

      {(usedGroups.length > 0 || statusChecksEnabled) && (
        <div data-steps-aside className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {usedGroups.length > 0 && (
            <div role="group" aria-label="Show one group" {...groupRove.props} className="flex flex-wrap gap-1">
              {groupRove.hint}
              {[
                { id: null as string | null, label: "All", count: apps.filter(found).length },
                ...usedGroups.map((g) => ({ id: g.id as string | null, label: g.name, count: groupCounts.get(g.id) ?? 0 })),
                ...(groupCounts.has(NO_GROUP) ? [{ id: NO_GROUP as string | null, label: "No group", count: groupCounts.get(NO_GROUP) ?? 0 }] : []),
              ].map((f) => (
                <button
                  key={f.id ?? "all"}
                  type="button"
                  data-rove-item
                  aria-pressed={groupFilter === f.id}
                  onClick={() => {
                    setGroupFilter(f.id);
                    setPinned(null);
                  }}
                  className={`page-control marks-chosen min-h-11 min-w-11 rounded-full border px-2.5 py-1 text-xs transition-colors md:not-pointer-coarse:min-h-0 md:not-pointer-coarse:min-w-0 ${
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
          <p className="on-page flex items-center gap-2 text-xs text-ink-50">
            {statusChecksEnabled ? (
              <>
                <span aria-hidden className="h-2 w-2 rounded-full bg-status-up" />
                Checks on, every {statusInterval} min
              </>
            ) : (
              <>
                Status checks are off.{" "}
                <Link href="/admin/checks" className="underline underline-offset-2 hover:text-ink-80">
                  Monitors
                </Link>
              </>
            )}
          </p>
        </div>
      )}

      {managingGroups && (
        <div id="apps-groups" data-steps-aside>
          <GroupsCard groupsState={groupsState} items={items} widgets={widgets} />
        </div>
      )}

      {selecting && <BulkBar kind="apps" noun={APP_NOUNS} bulk={bulk} shown={shown} groups={groups} tags={allTags(apps)} boards />}

      <section aria-label="Apps" data-editor-host className="glass-card @container p-2 [--surface-lift:0px]">
        {apps.length > 0 && (
          <div
            data-steps-aside
            aria-hidden
            className="flex items-center gap-3 border-b border-fg/10 px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wider text-ink-50 section-label"
          >
            {selecting && <span className="w-4 shrink-0 pointer-coarse:w-5" />}
            <span className="w-5 shrink-0" />
            <span className="min-w-0 flex-1">App</span>
            {usedGroups.length > 0 && <span className="hidden w-32 shrink-0 @[46rem]:block">Group</span>}
            <span className="hidden w-36 shrink-0 @[46rem]:block">Who sees it</span>
            {statusChecksEnabled && (
              // A dot alone has no room for its heading (#1302).
              <span className="w-6 shrink-0 @[30rem]:w-28">
                <span className="hidden @[30rem]:inline">Status</span>
              </span>
            )}
            <span className="w-11 shrink-0" />
          </div>
        )}
        {apps.length === 0 && target?.kind !== "new" && (
          <EmptyState inset title="No apps yet" action={newApp}>
            An app is a tile on your boards that opens something you run, and says whether it&apos;s up.
          </EmptyState>
        )}
        {apps.length > 0 && shown.length === 0 && <EmptyState inset title="No apps match the filter" />}
        {shown.map((app) => {
          const index = apps.indexOf(app);
          if (app.id === openId) return <div key={app.id}>{editorNode}</div>;
          const status = statuses.get(app.id);
          const group = app.group ? groups.find((g) => g.id === app.group) : undefined;
          const noCard = placement.chip(app);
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
                  checked={bulk.isSelected(app.id)}
                  onChange={() => bulk.toggle(app.id)}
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
                {/* A letter in an icon's place shrank beside the chips on a
                    phone, and its name began left of the others'. */}
                <Icon icon={app.icon} name={app.name} size={24} className="shrink-0" />
                <span className="min-w-0">
                  {/* Wraps, so on a phone the chips go under the name rather
                      than squeezing it out of sight. */}
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                    {/* min-w-0: a flex item won't shrink below its content,
                        so truncate can't clip without it */}
                    <button
                      type="button"
                      data-row-open
                      aria-label={selecting ? `Select ${app.name}` : `Edit ${app.name}`}
                      aria-pressed={selecting ? bulk.isSelected(app.id) : undefined}
                      aria-describedby={noCard ? `no-card-${app.id}` : undefined}
                      onClick={(e) =>
                        selecting ? bulk.toggle(app.id) : open({ kind: "item", id: app.id }, e.currentTarget.closest("[data-row]"))
                      }
                      className="row-open max-w-full min-w-0 truncate text-left font-medium"
                    >
                      {app.name}
                    </button>
                    {app.private && (
                      <span className="@[46rem]:hidden">
                        {/* Who, as the column says it where there's one. */}
                        <RowChip>{visibilitySummary(visibilityOf(app))}</RowChip>
                      </span>
                    )}
                    {/* Where the status column says "Not checked", the chip
                        would say it twice (#934). */}
                    {statusChecksEnabled && app.monitor === false && (
                      <span className="@[30rem]:hidden">
                        <UnmonitoredChip />
                      </span>
                    )}
                    {!onABoard(app) && <OffBoardsChip />}
                    {noCard && <NoCardChip id={`no-card-${app.id}`} title={noCard} />}
                    {editor.flashId === app.id && (
                      <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                        Saved
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-ink-50">
                    {[app.subtitle, whereabouts(app.url)].filter(Boolean).join(" · ")}
                    {app.tags.length > 0 && <span className="text-ink-45"> · {app.tags.map((t) => `#${t}`).join(" ")}</span>}
                  </span>
                </span>
              </div>
              {usedGroups.length > 0 && (
                <span className="hidden w-32 shrink-0 text-xs @[46rem]:block">
                  {/* As the filter's chip names it (#934). */}
                  {app.group ? <GroupChip group={group} name={groupName(groups, app.group)} /> : <span className="text-ink-45">No group</span>}
                </span>
              )}
              <span className="hidden w-36 shrink-0 truncate text-xs text-ink-70 @[46rem]:block">
                {visibilitySummary(visibilityOf(app))}
              </span>
              {statusChecksEnabled && (
                <span className="flex w-6 shrink-0 items-center gap-2 text-xs text-ink-70 @[30rem]:w-28">
                  {app.monitor === false ? (
                    <span className="hidden text-ink-45 @[30rem]:inline">Not checked</span>
                  ) : (
                    <>
                      <StateDot status={status} />
                      {/* Wraps: "Waiting for its first check" was cut short (#934). */}
                      <span className="hidden min-w-0 leading-tight @[30rem]:inline">{stateWord(status, statusesLoaded)}</span>
                      <span className="sr-only @[30rem]:hidden">{stateWord(status, statusesLoaded)}</span>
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
