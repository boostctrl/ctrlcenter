"use client";

import { useMemo, useState } from "react";
import type { Board, BookmarkItem, Group, WidgetInstance } from "@/lib/schema";
import { findGroupByName, groupBookmarks, groupName } from "@/lib/groups";
import { EmptyState } from "@/components/kit/states";
import Icon from "@/components/Icon";
import { RenameButton, RenameField } from "@/components/InlineRename";
import { focusWhereLost } from "@/components/focusWhereLost";
import { buttonClasses } from "@/lib/buttons";
import { BOOKMARK_FIELDS } from "@/lib/item-merge";
import { bookmarkGroupId } from "@/lib/nav";
import { landOn } from "@/components/landOn";
import { withHttpScheme } from "@/lib/urls";
import { DragGrip, MoveButtons, NoCardChip, TextField, controlClasses } from "../ui";
import { useReorder, dropIndicatorClass, reorder } from "../useReorder";
import { useToast } from "../Toast";
import { useAsked } from "../useAsked";
import { fetchWithReauth } from "../reauth";
import { useConfirm } from "../Confirm";
import { apiErrorMessage } from "../apiError";
import GroupsCard from "../GroupsCard";
import type { GroupsState } from "../useGroups";
import type { ItemsState } from "../useAdminData";
import IconField from "../IconField";
import { withOwnIcon } from "../ownIcon";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { BOOKMARK_FORM } from "../editor/itemForm";
import { useItemEditor } from "../editor/useItemEditor";
import { useSharedItem } from "../editor/useSharedItem";
import { useOnBoards } from "../editor/useOnBoards";
import { AddressField, GroupField, VisibilityFields } from "../editor/fields";
import { finds, visibilityOf, visibilitySummary } from "../editor/visibility";
import type { Target } from "../editor/editorMachine";
import { host } from "../apps/appDraft";
import { BulkBar, useBulkSelect } from "../bulk";
import { blankBookmark, bookmarkPayload, draftOfBookmark, validateBookmark, type BookmarkDraft } from "./bookmarkDraft";

// The Bookmarks page (#585): bookmarks under their groups, each opening into
// the same in-place editor Apps uses. A new bookmark's editor opens at the
// end of the group it was started from (each group ends with its own Add),
// or at the end of the list.

// ?at= names a group to land on (useAsked).
const ASKED = ["at"];
const BOOKMARK_NOUNS = { one: "bookmark", many: "bookmarks" };
// The pencil of a group heading.
const renameId = (group: string) => `rename-group-${group}`;

export default function BookmarksManager({
  items,
  groupsState,
  widgets = [],
  boards = [],
  initialEdit,
  initialAdd,
  initialFilter = "",
}: {
  // The shared bookmark list (#317).
  items: ItemsState;
  // The shared group list (#299): bookmarks are listed under their groups,
  // in its order.
  groupsState: GroupsState;
  // For the groups' usage counts under Manage groups (#398).
  widgets?: WidgetInstance[];
  // The boards those are on, for a bookmark none of them shows (#1521).
  boards?: Board[];
  // The bookmark the address named (?edit=<id>).
  initialEdit?: string;
  // ?add= (#735): the editor of a new one opens.
  initialAdd?: string;
  // ?filter= (#1101): what the filter starts at.
  initialFilter?: string;
}) {
  const { bookmarks, setBookmarks } = items;
  const { groups, setGroups, save: saveGroups } = groupsState;
  // Which group heading is showing its inline rename field, by id.
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const placement = useOnBoards("bookmarks", { boards, widgets, groups });

  const shared = useSharedItem<BookmarkItem, BookmarkDraft>({
    url: "/api/bookmarks",
    list: bookmarks,
    setList: setBookmarks,
    fields: BOOKMARK_FIELDS,
    form: BOOKMARK_FORM,
    draftOf: draftOfBookmark,
    sent: bookmarkPayload,
    groupsState,
  });

  // The group the open bookmark was under when its editor opened. The editor
  // stays there while the bookmark is edited, though a save may have moved
  // the bookmark to another group: it shows up there once the editor closes.
  const [openedIn, setOpenedIn] = useState<string | null>(null);
  // The bookmark last opened or added stays in the list whatever the filter
  // says (rule 5), until the filter is changed.
  const [pinned, setPinned] = useState<string | null>(null);

  const editor = useItemEditor<BookmarkDraft, BookmarkItem>({
    basePath: "/admin/bookmarks",
    initialEdit,
    initialAdd: initialAdd ? {} : undefined,
    draftOf: (target) => {
      if (target.kind === "new") {
        setOpenedIn(target.at ?? null);
        return blankBookmark(target.at ? groupName(groups, target.at) : "");
      }
      const b = bookmarks.find((x) => x.id === target.id);
      setOpenedIn(b?.group ?? null);
      return b ? draftOfBookmark(b, groups) : null;
    },
    stored: bookmarkPayload,
    shared,
    validate: validateBookmark,
    save: shared.save,
    add: async (d) => {
      const saved = await shared.add(bookmarkPayload(await withOwnIcon(d)));
      setBookmarks((prev) => [...prev, saved]);
      setPinned(saved.id);
      placement.added("Bookmark added", saved, d.groupName.trim());
      return { id: saved.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const editing = target !== null;
  const open = (next: Target, anchor?: Element | null) => {
    if (next.kind === "item") setPinned(next.id);
    editor.requestOpen(next, { anchor });
  };

  async function handleDelete(id: string) {
    const listed = bookmarks.find((b) => b.id === id);
    const ok = await confirm({
      title: listed ? `Delete “${listed.name}”?` : "Delete this bookmark?",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    let removed: { item: BookmarkItem; index: number } | null | undefined;
    try {
      const res = await fetch(`/api/bookmarks/${id}`, { method: "DELETE" });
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
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    if (!removed) {
      toast("Bookmark deleted");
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

  async function undoDelete(item: BookmarkItem, index: number) {
    try {
      const res = await fetch("/api/bookmarks/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item, index }),
      });
      if (!res.ok) throw new Error();
      setBookmarks(await res.json());
      toast(`Restored “${item.name}”`);
    } catch {
      toast("Couldn't undo the delete", "error");
    }
  }

  async function persistOrder(next: BookmarkItem[]) {
    const previous = bookmarks;
    setBookmarks(next); // optimistic
    // A network failure counts as a failure too (#399).
    let ok = false;
    try {
      const res = await fetchWithReauth("/api/bookmarks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: next.map((b) => b.id) }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      setBookmarks(previous);
      toast("Couldn't save the new order", "error");
    }
  }

  // Commit a group's newly ordered bookmarks, rebuilding the flat list while
  // leaving other groups' positions untouched. Shared by drag-and-drop and
  // the row menu's moves.
  function commitGroup(groupId: string, reordered: BookmarkItem[]) {
    let gi = 0;
    void persistOrder(bookmarks.map((b) => (b.group === groupId ? reordered[gi++] : b)));
  }

  async function persistGroups(next: Group[], done: string) {
    try {
      const moved = await saveGroups(next);
      setBookmarks(moved.bookmarks);
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the groups", "error");
    }
  }

  // The group headings shown here are the groups with bookmarks; reordering
  // them moves them within the full list (apps' groups keep their places).
  async function persistGroupOrder(orderedIds: string[]) {
    const shown = new Set(orderedIds);
    let i = 0;
    const next = groups.map((g) => (shown.has(g.id) ? groups.find((x) => x.id === orderedIds[i++])! : g));
    await persistGroups(next, "Group order saved");
  }

  // Commit an inline group rename. An empty/unchanged field leaves everything
  // untouched. Renaming onto another group's name merges the two, gated
  // behind a confirm; the server moves every affected app and bookmark in one
  // write. `to` comes trimmed from RenameField. Answers with the group it's
  // now, another's where it was merged.
  async function commitRename(id: string, to: string): Promise<string> {
    const current = groups.find((g) => g.id === id);
    if (!current || !to || to === current.name) {
      setRenamingGroup(null);
      return id;
    }
    const other = findGroupByName(groups, to);
    if (other && other.id !== id) {
      const ok = await confirm({
        title: `Merge “${current.name}” into “${other.name}”?`,
        message: `Every app and bookmark in “${current.name}” moves into “${other.name}”.`,
        confirmLabel: "Merge",
      });
      if (!ok) {
        setRenamingGroup(null);
        return id;
      }
    }
    await persistGroups(
      groups.map((g) => (g.id === id ? { ...g, name: other && other.id !== id ? other.name : to } : g)),
      other && other.id !== id ? "Groups merged" : "Group renamed"
    );
    // Only close OUR rename field: the save yielded, and the user may have
    // already opened a rename on another group in the meantime.
    setRenamingGroup((cur) => (cur === id ? null : cur));
    return other?.id ?? id;
  }

  // Select mode (#594): tick bookmarks to move, share or delete them.
  const bulk = useBulkSelect({
    kind: "bookmarks",
    noun: BOOKMARK_NOUNS,
    items: bookmarks,
    setItems: setBookmarks,
    setGroups,
    deleteMessage: (n) => `${n === 1 ? "It's" : "They're"} removed from the dashboard and search.`,
  });
  const { selecting } = bulk;

  const [query, setQuery] = useState(initialFilter);
  const filtering = query.trim() !== "";
  // A group found by its name in the search (#1536), which a filter here may
  // have been keeping out.
  useAsked(ASKED, (asked) => {
    setQuery("");
    landOn(bookmarkGroupId(asked.get("at")!));
  });
  const [managingGroups, setManagingGroups] = useState(false);

  // Bookmarks under their groups, in the group list's order. A bookmark whose
  // group the list doesn't carry (a hand edit) shows under its id, or
  // "Other", and can't be renamed or reordered from here. The open bookmark
  // is listed where its editor opened.
  const views = useMemo(() => {
    const placed = bookmarks.map((b) => (b.id === openId && openedIn !== null ? { ...b, group: openedIn } : b));
    return groupBookmarks(placed, groups);
  }, [bookmarks, groups, openId, openedIn]);
  const known = new Set(groups.map((g) => g.id));
  const orderedGroupIds = views.filter((v) => known.has(v.id)).map((v) => v.id);
  const found = finds(bookmarks, query, (b) => [b.name, b.url]);
  const matches = (b: BookmarkItem) => b.id === openId || b.id === pinned || found(b);

  // Drag-and-drop for the group headings themselves. The per-group bookmark
  // rows use their own `useReorder` inside `GroupRows` (hooks can't run in a
  // loop). The heading is its own drop zone, so a row drag never bleeds into
  // the group order.
  const {
    handlers: catHandlers,
    grip: catGrip,
    dragIndex: catDragIndex,
    overIndex: catOverIndex,
    dropEdge: catDropEdge,
    move: moveGroup,
  } = useReorder(orderedGroupIds, (ids) => void persistGroupOrder(ids));

  const set = editor.update;
  const editorNode =
    target && draft ? (
      <InPlaceEditor
        label={target.kind === "new" ? "New bookmark" : `Edit ${draft.name.trim() || "bookmark"}`}
        icon={<Icon icon={draft.icon} name={draft.name || "?"} size={24} />}
        title={draft.name.trim() || (target.kind === "new" ? "New bookmark" : "Unnamed bookmark")}
        statusLine={
          target.kind === "new" ? (
            draft.groupName.trim() ? `It joins the end of ${draft.groupName.trim()}.` : "Choose the group it joins."
          ) : (
            <span className="truncate">{host(draft.url)}</span>
          )
        }
        listName="Bookmarks"
        noun="bookmark"
        state={state}
        elsewhere={editor.elsewhere}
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
            summary: [draft.groupName.trim(), host(draft.url)].filter(Boolean).join(" · ") || "Name, group and address",
            content: (
              <>
                <div className="grid gap-4 @[520px]:grid-cols-2">
                  <TextField label="Name" required value={draft.name} onChange={(e) => set({ ...draft, name: e.target.value })} />
                  <GroupField
                    groups={groups}
                    value={draft.groupName}
                    onChange={(name) => set({ ...draft, groupName: name })}
                    note={draft.groupName.trim() ? placement.note(draft) : null}
                  />
                </div>
                <AddressField
                  value={draft.url}
                  onChange={(url) => set({ ...draft, url })}
                  onBlur={(typed) => set({ ...draft, url: withHttpScheme(typed) })}
                />
                <IconField
                  value={draft.icon}
                  onChange={(icon) => set({ ...draft, icon, iconChosen: true })}
                  name={draft.name}
                  own={{ follows: !draft.iconChosen, onFound: (icon) => set((prev) => (prev.iconChosen ? prev : { ...prev, icon })) }}
                />
              </>
            ),
          },
          {
            id: "visibility",
            label: "Visibility",
            summary: visibilitySummary(draft),
            content: (
              <VisibilityFields
                idPrefix="bookmark-audience"
                noun="bookmark"
                value={draft}
                onChange={(v) => set({ ...draft, ...v })}
                note="A group whose bookmarks are all hidden from someone disappears for them too."
              />
            ),
          },
        ]}
      />
    ) : null;

  const newBookmark = (
    <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
      New bookmark
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Keeps the heading outline h1 → h2 → h3 for screen readers (#274). */}
      <h2 className="sr-only">Your bookmarks</h2>
      <div data-steps-aside className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 basis-48 items-center sm:max-w-64">
          <span className="sr-only">Filter bookmarks</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPinned(null);
            }}
            placeholder="Filter bookmarks"
            className={`${controlClasses} w-full py-1.5 text-sm`}
          />
        </label>
        <span className="hidden flex-1 sm:block" />
        <button
          type="button"
          aria-expanded={managingGroups}
          aria-controls="bookmarks-groups"
          onClick={() => setManagingGroups((o) => !o)}
          className={buttonClasses("ghost", "sm", { onPage: true })}
        >
          Manage groups
        </button>
        <button
          type="button"
          aria-pressed={selecting}
          disabled={editing || bookmarks.length === 0}
          onClick={() => bulk.setSelecting(!selecting)}
          className={`marks-chosen ${buttonClasses("ghost", "sm", { onPage: true })}`}
        >
          Select
        </button>
        {/* With none yet it's in the card that says so (#1427). */}
        {bookmarks.length > 0 && newBookmark}
      </div>

      {managingGroups && (
        <div id="bookmarks-groups" data-steps-aside>
          <GroupsCard groupsState={groupsState} items={items} widgets={widgets} />
        </div>
      )}

      {selecting && (
        <BulkBar kind="bookmarks" noun={BOOKMARK_NOUNS} bulk={bulk} shown={bookmarks.filter(matches)} groups={groups} groupRequired />
      )}

      <section aria-label="Bookmarks" data-editor-host className="glass-card @container flex flex-col gap-1 p-2 [--surface-lift:0px]">
        {/* The columns, named as on Apps: each row's grip, name and who
            sees it, and its menu. */}
        {bookmarks.length > 0 && (
          <div
            data-steps-aside
            aria-hidden
            className="flex items-center gap-3 border-b border-fg/10 px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wider text-ink-50 section-label"
          >
            {selecting && <span className="w-4 shrink-0 pointer-coarse:w-5" />}
            <span className="w-5 shrink-0" />
            <span className="min-w-0 flex-1">Bookmark</span>
            <span className="hidden w-40 shrink-0 @[40rem]:block">Who sees it</span>
            <span className="w-11 shrink-0" />
          </div>
        )}
        {bookmarks.length === 0 && target?.kind !== "new" && (
          <EmptyState inset title="No bookmarks yet" action={newBookmark}>
            A bookmark is a link on your boards, in a card with the others of its group.
          </EmptyState>
        )}
        {bookmarks.length > 0 && filtering && !bookmarks.some(matches) && (
          <EmptyState inset title="No bookmarks match the filter" />
        )}
        {views.map(({ id, name, items: all }) => {
          const shown = all.filter(matches);
          const addingHere = target?.kind === "new" && target.at === id;
          if (shown.length === 0 && !addingHere) return null;
          const catIndex = orderedGroupIds.indexOf(id);
          const movable = catIndex !== -1;
          return (
            <div key={id || "ungrouped"} id={bookmarkGroupId(id)} className="flex flex-col rounded-lg outline-none">
              <div
                data-steps-aside
                {...(movable && !editing && !filtering && !selecting ? catHandlers(catIndex) : {})}
                className={`flex items-center gap-2 px-2 pt-3 pb-1 transition-colors ${
                  movable
                    ? dropIndicatorClass(catIndex, { dragIndex: catDragIndex, overIndex: catOverIndex, dropEdge: catDropEdge })
                    : ""
                } ${catDragIndex === catIndex && movable ? "opacity-50" : ""}`}
              >
                {movable && !editing && !filtering && !selecting && (
                  <>
                    <MoveButtons index={catIndex} count={orderedGroupIds.length} label={`group ${name}`} onMove={moveGroup} />
                    <DragGrip {...catGrip(catIndex)} />
                  </>
                )}
                {movable && renamingGroup === id ? (
                  <RenameField
                    initialValue={name}
                    label={`Rename group ${name}`}
                    onCommit={(v, keyed) => {
                      // The field is up until it's saved, so the pencil to go
                      // back to is there only then (#1197).
                      void commitRename(id, v).then((at) => {
                        if (keyed) focusWhereLost(() => document.getElementById(renameId(at)));
                      });
                    }}
                    onCancel={() => setRenamingGroup(null)}
                    className="accent-focus min-w-0 rounded-md border border-fg/15 bg-fg/5 px-1.5 py-0.5 text-xs font-semibold tracking-[0.18em] text-fg section-label outline-none"
                  />
                ) : (
                  <>
                    <h3 className="text-xs font-semibold tracking-[0.18em] text-ink-50 section-label">{name}</h3>
                    {movable && (
                      <RenameButton
                        id={renameId(id)}
                        label={`Rename group ${name}`}
                        onClick={() => setRenamingGroup(id)}
                        className="shrink-0 rounded-md text-ink-40 transition-colors hover:bg-fg/10 hover:text-ink-80 pointer-coarse:h-11 pointer-coarse:w-11"
                      />
                    )}
                  </>
                )}
              </div>
              <GroupRows
                groupId={id}
                all={all}
                shown={shown}
                openId={openId}
                editorNode={editorNode}
                flashId={editor.flashId}
                canReorder={!editing && !filtering && !selecting && movable}
                editing={editing}
                selecting={selecting}
                isSelected={bulk.isSelected}
                onToggle={bulk.toggle}
                onReorder={commitGroup}
                noCard={placement.chip}
                onOpen={open}
                onDelete={handleDelete}
              />
              {addingHere
                ? editorNode
                : movable &&
                  !filtering &&
                  !selecting && (
                    <button
                      type="button"
                      data-steps-aside
                      onClick={(e) => open({ kind: "new", at: id }, e.currentTarget)}
                      className="mx-2 mt-0.5 self-start rounded-lg px-2 py-1.5 text-xs text-ink-50 pointer-coarse:min-h-11 transition-colors hover:bg-fg/5 hover:text-ink-80"
                    >
                      + Add to {name}
                    </button>
                  )}
            </div>
          );
        })}
        {/* Started from the page's own Add: the editor opens at the end. */}
        {target?.kind === "new" && target.at === undefined && editorNode}
      </section>
    </div>
  );
}

// One group's bookmark rows, with drag-reorder scoped to this group (the
// editor's Group field moves a bookmark to another group). Extracted so it
// can own a `useReorder`: hooks can't be called per-iteration in the parent's
// group loop. `onReorder` hands the group's newly ordered items back to the
// parent, which rebuilds the flat bookmark list.
function GroupRows({
  groupId,
  all,
  shown,
  openId,
  editorNode,
  flashId,
  canReorder,
  editing,
  selecting,
  isSelected,
  onToggle,
  onReorder,
  noCard,
  onOpen,
  onDelete,
}: {
  groupId: string;
  // The group's bookmarks, and those of them the filter shows.
  all: BookmarkItem[];
  shown: BookmarkItem[];
  openId: string | null;
  editorNode: React.ReactNode;
  flashId: string | null;
  canReorder: boolean;
  editing: boolean;
  // Select mode (#594): the row's press ticks it instead of opening it.
  selecting: boolean;
  isSelected: (id: string) => boolean;
  onToggle: (id: string) => void;
  onReorder: (groupId: string, next: BookmarkItem[]) => void;
  // What a row says when no card shows its bookmark (#1521), or null.
  noCard: (b: BookmarkItem) => string | null;
  onOpen: (target: Target, anchor?: Element | null) => void;
  onDelete: (id: string) => void;
}) {
  const commit = (next: BookmarkItem[]) => onReorder(groupId, next);
  const { handlers, grip, dragIndex, overIndex, dropEdge } = useReorder(all, commit);
  const moveTo = (from: number, to: number) => {
    if (from !== to && to >= 0 && to < all.length) commit(reorder(all, from, to));
  };

  return (
    <>
      {shown.map((bookmark) => {
        const index = all.indexOf(bookmark);
        if (bookmark.id === openId) return <div key={bookmark.id}>{editorNode}</div>;
        const lone = noCard(bookmark);
        return (
          <div
            key={bookmark.id}
            data-row={bookmark.id}
            data-steps-aside
            {...(canReorder ? handlers(index) : {})}
            className={`flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-fg/[0.04] ${dropIndicatorClass(
              index,
              { dragIndex, overIndex, dropEdge }
            )} ${dragIndex === index ? "opacity-50" : ""}`}
          >
            {selecting && (
              <input
                type="checkbox"
                checked={isSelected(bookmark.id)}
                onChange={() => onToggle(bookmark.id)}
                aria-hidden
                tabIndex={-1}
                className="h-4 w-4 shrink-0 accent-[var(--accent-from)] pointer-coarse:h-5 pointer-coarse:w-5"
              />
            )}
            <span className={`flex w-5 shrink-0 justify-center ${canReorder ? "" : "invisible"}`}>
              <DragGrip {...grip(index)} />
            </span>
            {/* As on Apps: the button is the name, stretched over the cell. */}
            <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
              <Icon icon={bookmark.icon} name={bookmark.name} size={24} className="shrink-0" />
              <span className="min-w-0">
                {/* Wraps, as an app's row does. */}
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                  <button
                    type="button"
                    data-row-open
                    aria-label={selecting ? `Select ${bookmark.name}` : `Edit ${bookmark.name}`}
                    aria-pressed={selecting ? isSelected(bookmark.id) : undefined}
                    aria-describedby={lone ? `no-card-${bookmark.id}` : undefined}
                    onClick={(e) =>
                      selecting ? onToggle(bookmark.id) : onOpen({ kind: "item", id: bookmark.id }, e.currentTarget.closest("[data-row]"))
                    }
                    className="row-open max-w-full min-w-0 truncate text-left font-medium"
                  >
                    {bookmark.name}
                  </button>
                  {lone && <NoCardChip id={`no-card-${bookmark.id}`} title={lone} />}
                  {flashId === bookmark.id && (
                    <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                      Saved
                    </span>
                  )}
                </span>
                <span className="block truncate text-xs text-ink-50">{host(bookmark.url)}</span>
              </span>
            </div>
            <span className="w-auto shrink-0 truncate text-xs text-ink-70 @[40rem]:w-40">
              <span className={bookmark.private ? "" : "hidden @[40rem]:inline"}>
                {visibilitySummary(visibilityOf(bookmark))}
              </span>
            </span>
            <RowMenu
              label={`More for ${bookmark.name}`}
              actions={[
                { label: "Edit", onSelect: () => onOpen({ kind: "item", id: bookmark.id }) },
                { label: "Move up", onSelect: () => moveTo(index, index - 1), disabled: !canReorder || index === 0 },
                { label: "Move down", onSelect: () => moveTo(index, index + 1), disabled: !canReorder || index === all.length - 1 },
                { label: "Move to top", onSelect: () => moveTo(index, 0), disabled: editing || index === 0 },
                { label: "Move to end", onSelect: () => moveTo(index, all.length - 1), disabled: editing || index === all.length - 1 },
                { label: "Delete", onSelect: () => void onDelete(bookmark.id), danger: true },
              ]}
            />
          </div>
        );
      })}
    </>
  );
}
