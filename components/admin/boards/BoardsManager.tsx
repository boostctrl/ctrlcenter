"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { boardNote, nothingOnWall } from "@/lib/board-notes";
import { isBlank } from "@/lib/board-rows";
import { andList } from "@/lib/format";
import { waitsForCards } from "@/lib/nav";
import { replaceAddress } from "@/lib/replace-address";
import { MAX_BOARDS, MAX_BOARD_NAME, MEMBERS, boardApps, boardName, capReached, monitoredApps, newBoardId, placeChosen, type Board, type CardAudience, type KioskView, type WidgetInstance } from "@/lib/schema";
import { ambientPlan } from "@/lib/ambient";
import { MAX_AREAS, newAreaId } from "@/lib/areas";
import { templateLooks } from "@/lib/board-template-plan";
import { BOARD_TEMPLATES, TILE_VIEWERS, nameForTemplate, templateOf, type BoardTemplateId } from "@/lib/board-templates";
import { defaultSpanFor, putBack, withWidgetsBack, withoutWidgets, type LayoutWidget, type WidgetType } from "@/lib/layout";
import { WIDGET_DEFS } from "@/lib/widgets/defs";
import { isMediaCard, mediaCardAudiences, mediaKinds } from "@/lib/media-access";
import { othersOf } from "@/lib/permissions";
import { boardOpeners } from "@/lib/visibility";
import { instanceLabels, shownFirst } from "@/lib/widgets/labels";
import { CUT_IDS, SERVICE_META, integrationLabels, tileChoices } from "@/lib/services/ids";
import { EmptyState } from "@/components/kit/states";
import Icon from "@/components/Icon";
import { focusLost, handFocus } from "@/components/handFocus";
import TemplateLook from "@/components/TemplateLook";
import { allTags } from "@/lib/groups";
import { packByRef, packKey } from "@/lib/theme";
import { VISITOR_ID, rememberViewAsFrom, viewAsHref } from "@/lib/what-they-see";
import { buttonClasses } from "@/lib/buttons";
import { ChipGroup } from "@/components/ChipGroup";
import { useAdmin } from "../AdminContext";
import AudiencePicker from "../AudiencePicker";
import IconChooser from "../IconChooser";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { useFeedHealth } from "../FeedHealth";
import { createBoard as storeBoard, createWidget, deleteWidget, saveWidget, undoRemove } from "../settingsApi";
import { DragGrip, Hint, MaxLengthNote, SelectField, Switch, ToggleRow, controlClasses, fieldLabelClasses } from "../ui";
import { INSTANCE_GROUPS } from "../settings/widgets";
import CardLookPreview from "../settings/widgets/CardLookPreview";
import CardLookSettings, { lookSummary } from "../settings/widgets/CardLookSettings";
import WhoSeesCard from "../settings/widgets/WhoSeesCard";
import { asEdited } from "../settings/useSettingsDraft";
import { applyInstancePatch, type InstancePatch } from "../settings/instancePatch";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { editInAddress, useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import { LIST_SPAN } from "@/lib/widgets/list-span";
import { SectionHeading, SectionTitleField } from "./SectionParts";
import { canMoveSection, placeAtEnd, placeBeside, sectionsShown, withNewSection, withPlaced, withSection, withSectionBack, withSectionClosed, withSectionMoved, withSectionTitle, withoutSection, type Place } from "./sections";
import { useRowDrag } from "./useRowDrag";
import { WIDTHS, boardRows, fewerThanOpen, listShows, listTooNarrow, rowLine, shownElsewhere, typeLabel, statusShows, visibilityOf, visitorsHome, weatherAhead, widthLabel, withHeading, withShown, withSpan } from "./boardView";

// The Boards & widgets page (#588): a board at a time, as a small picture of
// its layout over its widgets in page order. A widget's row opens into the
// shared in-place editor, which hosts the same per-type editor the panel on
// the board does and stores the widget the same way, one at a time
// (PUT /api/widgets/[id]). Whether a widget shows on the board, how wide it
// is and where it sits are the board's, and save with the boards.
//
// It replaces the Home layout and Widgets sections, which listed every
// widget's whole editor at once and saved the list through the settings
// draft, racing the panel.

// A card of the Media page's (#1202) has the page's settings.
const MEDIA_PAGES = "A wide card is a row of posters and a narrow one a list. What feeds it, and who can see it at all, are the Media page's, on General.";
// What a widget with no settings of its own says in their place.
const NOTHING: Partial<Record<WidgetType, string>> = {
  mediaAdded: MEDIA_PAGES,
  mediaEpisodes: MEDIA_PAGES,
  mediaFilms: MEDIA_PAGES,
};

const BASE = "/admin/boards";
// The Section choice's own, which no section's id is.
const NEW_SECTION = "+";
// The keyboard to a part of the list, once what had it has gone from there.
const handBack = (to: string): boolean => focusLost() && handFocus(document.querySelector<HTMLElement>(to));
const rowButton = (id: string) => `[data-row="${CSS.escape(id)}"] [data-row-open]`;
type Layout = Board["layout"];
// What's said of sections (their titles) left with no widget.
const areGone = (titles: string[]) => `${andList(titles.map((t) => `“${t}”`))} had no other widget, and ${titles.length > 1 ? "are" : "is"} gone`;

export default function BoardsManager({ initialEdit, initialBoard }: { initialEdit?: string; initialBoard?: string }) {
  const { draft: d, groupsState, items, themePacks, permissions } = useAdmin();
  const { boards, widgets, savedBoardIds, updateBoardRows, updateBoardLayout, updateBoard, moveBoard, removeBoard, addBoard, adoptWidgets, adoptBoards, holdBoards } = d;
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();

  const rowOn = (id: string, widget: string) => boards.some((b) => b.id === id && b.layout.sections.some((r) => r.widget === widget && !r.hidden));
  const showing = (widget: string) => boards.find((b) => rowOn(b.id, widget));
  // The board the address names; else, for a link to one widget, the first
  // board that shows it; else the home board.
  const boardOf = (named: string | null | undefined, edit: string | null | undefined) =>
    (boards.find((b) => b.id === named) ?? (edit ? showing(edit) : undefined) ?? boards[0]).id;
  const [boardId, setBoardId] = useState(() => boardOf(initialBoard, initialEdit));
  // Back to this page, the address says which was last open on it, and the page
  // comes as it was first asked for (#1374).
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, as the page opens
    setBoardId(boardOf(new URLSearchParams(window.location.search).get("board"), editInAddress()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the page opens
  }, []);
  const boardIndex = Math.max(0, boards.findIndex((b) => b.id === boardId));
  const board = boards[boardIndex];
  const name = boardName(board);
  const href = boardIndex === 0 ? "/" : `/b/${board.id}`;
  const rows = boardRows(board, widgets);
  const shown = rows.filter((r) => !r.hidden);
  // The others: on another board, or on none, as a board deleted leaves its
  // cards (#1294).
  const rest = rows.filter((r) => r.hidden && shownElsewhere(r.id, boards, "").length > 0);
  const spare = rows.filter((r) => r.hidden && shownElsewhere(r.id, boards, "").length === 0);
  // Health covers every URL the boards have fetched; each feed reads its own
  // rows out of it. Polls while any feed card exists.
  const feedHealth = useFeedHealth(widgets.some((w) => w.type === "feed"));
  const labels = integrationLabels(d.integrations);
  const integrationOptions = tileChoices(d.integrations);
  // Who the Media page's cards are for (#1202).
  const mediaCards = mediaCardAudiences(d.settings.media, d.integrations);

  // The board that's open is in the address, so a reload stays on it (#1313),
  // but for one it would open at anyway.
  const addressOf = (edit: string | null) => {
    const asks = new URLSearchParams({ ...(boardOf(null, edit) !== board.id && { board: board.id }), ...(edit !== null && { edit }) }).toString();
    return asks ? `${BASE}?${asks}` : BASE;
  };
  const editor = useItemEditor<WidgetInstance>({
    basePath: BASE,
    addressOf,
    initialEdit,
    draftOf: (target) => (target.kind === "item" ? (widgets.find((w) => w.id === target.id) ?? null) : null),
    stored: (w) => w,
    // The server says what is wrong with a widget; nothing here can tell.
    validate: () => null,
    save: async (id, w, opts) => {
      await saveWidget(w, { keepalive: opts?.keepalive });
      adoptWidgets((list) => list.map((x) => (x.id === id ? w : x)));
    },
    // A widget is made by Add widget, which stores it at once.
    add: async () => Promise.reject(new Error("Use Add widget.")),
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const editing = target !== null;
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });
  // The open widget's name follows its title as it is typed.
  // The widgets as edited: an open editor's draft in its place.
  const editedWidgets = draft && openId ? widgets.map((w) => (w.id === openId ? draft : w)) : widgets;
  const widgetLabels = instanceLabels(shownFirst(editedWidgets, shown), labels);

  // Another board, once the open editor has let go (rule 2 of #585: leaving
  // saves first, and asks when it can't).
  const wanted = useRef<string | null>(null);
  function switchBoard(id: string) {
    if (id === boardId) return;
    if (!editing) {
      setBoardId(id);
      return;
    }
    wanted.current = id;
    editor.requestClose();
  }
  useEffect(() => {
    if (!editing && wanted.current) {
      setBoardId(wanted.current);
      wanted.current = null;
    }
  }, [editing]);
  // In place, so Back goes where it did. An open widget's is the editor's, and
  // closing one goes Back, to the board as it was then.
  const address = addressOf(null);
  useEffect(() => {
    const follow = () => {
      if (window.location.pathname === BASE && editInAddress() === null && BASE + window.location.search !== address) replaceAddress(address);
    };
    follow();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [address]);

  // A change to which section a widget is in, or to whether it shows. A section
  // left with none goes, with its title (#1313): said, and there to have back,
  // once `undone` has what else the change did.
  const regroup = (change: (l: Layout) => Layout, said = (title: string) => areGone([title]), undone = (l: Layout) => l) => {
    const was = board.layout;
    const left = sectionsShown(change(was));
    updateBoardLayout(board.id, change);
    for (const { id, title } of sectionsShown(was)) {
      if (left.some((a) => a.id === id)) continue;
      const undo = () => {
        flushSync(() => updateBoardLayout(board.id, (l) => withSectionBack(undone(l), was, id)));
        // By Ctrl+Z what had the keyboard keeps it, though it may have moved,
        // and the section may be out of sight. Undo itself is gone: to the
        // section then, in sight however it was pressed.
        if (!focusLost()) {
          handFocus(document.activeElement as HTMLElement);
          toast(`“${title}” is back`);
        } else if (handBack(`[data-section="${CSS.escape(id)}"] button`)) document.activeElement?.scrollIntoView?.({ block: "nearest" });
      };
      toast(said(title), "success", { label: "Undo", onClick: undo, keys: true });
    }
  };
  // The keyboard stays on what was pressed, wherever its row goes.
  const setShown = (w: LayoutWidget, on: boolean) => {
    const pressed = document.activeElement as HTMLElement | null;
    const switched = (to: boolean) => (l: Layout): Layout => ({ ...l, sections: withShown(l.sections, w.id, w.type, to) });
    flushSync(() => regroup(switched(on), undefined, switched(true)));
    handFocus(pressed);
  };
  // Its menu goes with it, so the keyboard goes to the first of its rows, or
  // of the list's where its one row is open.
  const ungroup = (id: string) => {
    flushSync(() => regroup((l) => withoutSection(l, id), (title) => `Ungrouped “${title}”`));
    const its = shown.filter((w) => w.area === id).map((w) => rowButton(w.id));
    if (!its.some(handBack)) handBack("[data-row-open]");
  };
  const place = (id: string, to: Place) => regroup((l) => withPlaced(l, shown, id, to));
  const drag = useRowDrag(shown, (from, to) => place(shown[from].id, to));
  const dragging = drag.from !== null;
  useEffect(() => holdBoards(dragging), [dragging, holdBoards]);

  async function add(type: WidgetType) {
    try {
      const fresh = await createWidget(type);
      adoptWidgets((list) => [...list, fresh]);
      // It joins the end of this board, and opens to be set up.
      updateBoardRows(board.id, (list) => [...list.filter((r) => r.widget !== fresh.id), { widget: fresh.id, span: defaultSpanFor(type), hidden: false }]);
      editor.requestOpen({ kind: "item", id: fresh.id }, { seed: fresh });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add the widget", "error");
    }
  }

  // Widgets that were removed, off this page: the server took them off every
  // board. What had the keyboard goes with one, so it's for the row after, or
  // for the last.
  const dropped = (gone: ReadonlySet<string>) => {
    const all = [...shown, ...rest, ...spare].map((w) => w.id);
    flushSync(() => {
      for (const id of gone) editor.dropIfOpen(id);
      adoptWidgets((list) => list.filter((w) => !gone.has(w.id)));
      adoptBoards((list) => list.map((b) => ({ ...b, layout: withoutWidgets(b.layout, gone) })));
    });
    const stays = (id: string) => !gone.has(id);
    const next = all.slice(all.findIndex((id) => gone.has(id))).find(stays) ?? all.findLast(stays);
    if (!next || !handBack(rowButton(next))) handBack('[role="tab"][aria-selected="true"]');
  };
  // And back (#1527), as the server has them: their settings, who sees them and
  // their places on every board. What's changed here since stays changed.
  const undoFor = (undo: string, gone: ReadonlySet<string>, what: string) => ({
    label: "Undo",
    keys: true as const,
    onClick: async () => {
      let now: Awaited<ReturnType<typeof undoRemove>>;
      try {
        now = await undoRemove(undo);
      } catch (e) {
        toast(`${what} couldn't be put back: ${(e as Error).message}`, "error");
        return;
      }
      const layouts = new Map(now.boards.map((b) => [b.id, b.layout]));
      flushSync(() => {
        adoptWidgets((list) => putBack(list, now.widgets.map(asEdited), (w) => w.id, gone));
        adoptBoards((list) => list.map((b) => ({ ...b, layout: withWidgetsBack(b.layout, layouts.get(b.id) ?? b.layout, gone) })));
      });
      const first = now.widgets.find((w) => gone.has(w.id));
      if (first) handBack(rowButton(first.id));
      toast(gone.size === 1 ? `${what} is back` : `${what} are back`);
    },
  });
  const removalName = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

  async function remove(id: string) {
    const label = widgetLabels[id] ?? "this widget";
    const isOn = (b: (typeof boards)[number]) => b.layout.sections.some((r) => r.widget === id && !r.hidden);
    const on = boards.filter(isOn).map((b) => boardName(b));
    const where =
      on.length === 0 ? "It isn't on any board right now." : `It comes off ${on.length === 1 ? `the ${on[0]} board` : `these boards: ${on.join(", ")}`}.`;
    // Sections it's the only one in go with it.
    const only = boards.flatMap(({ layout }) => sectionsShown(layout).filter((a) => !sectionsShown(withoutWidgets(layout, new Set([id]))).some((x) => x.id === a.id))).map((a) => a.title);
    const sections = only.length === 0 ? "" : ` So ${only.length > 1 ? "do the sections" : "does the section"} ${andList(only.map((t) => `“${t}”`))}, which ${only.length > 1 ? "have" : "has"} no other widget.`;
    const ok = await confirm({
      title: `Remove ${label}?`,
      // Switching off Shown only where it's on a board (#1159).
      message: `${where} Its settings and content go with it.${sections}${on.length === 0 ? "" : isOn(board) ? " To take it off this board only, switch off Shown." : " To keep it and take it off a board, open that board here and switch off Shown."}`,
      confirmLabel: "Remove widget",
      danger: true,
    });
    if (!ok) return;
    const undo = removalName();
    try {
      await deleteWidget(id, { undo });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove the widget", "error");
      return;
    }
    const gone = new Set([id]);
    dropped(gone);
    toast(`Removed ${label}${only.length > 0 ? `. ${areGone(only)}` : ""}`, "success", undoFor(undo, gone, label));
  }

  // All those on no board at once: a board deleted without its cards left them
  // to be removed one at a time (#1294). One put on a board meanwhile, in
  // another tab, stays.
  async function removeSpare() {
    const ids = spare.map((w) => w.id);
    const ok = await confirm({
      title: `Remove the ${ids.length} widgets on no board?`,
      message: `${ids.map((id) => widgetLabels[id]).join(", ")}. Their settings and content go with them.`,
      confirmLabel: `Remove ${ids.length} widgets`,
      danger: true,
    });
    if (!ok) return;
    const gone = new Set<string>();
    const undo = removalName();
    let why = "";
    for (const id of ids) {
      try {
        await deleteWidget(id, { onlyOn: "", undo });
        gone.add(id);
      } catch (e) {
        why ||= e instanceof Error ? e.message : "Couldn't remove the widget";
      }
    }
    dropped(gone);
    const left = ids.length - gone.size;
    const back = gone.size > 0 ? undoFor(undo, gone, gone.size === 1 ? "It" : `The ${gone.size} widgets`) : undefined;
    if (left > 0) toast(`${gone.size === 0 ? "None were removed" : `Removed ${gone.size}, and ${left} stayed`}: ${why}`, "error", back);
    else toast(`Removed ${gone.size} widgets`, "success", back);
  }

  const [settingsOpen, setSettingsOpen] = useState(false);
  // The name fields' limit notes, which describe them (MaxLengthNote).
  const newNameNote = useId();
  const templateNote = useId();
  const nameNote = useId();
  const [newName, setNewName] = useState<string | null>(null);
  const [template, setTemplate] = useState<BoardTemplateId>("empty");
  // What each would make here (#1294), while a board is being started.
  const looks = newName === null ? null : templateLooks({ apps: items.apps, boards, bookmarks: items.bookmarks, groups: groupsState.groups, integrations: d.integrations, settings: d.settings, widgets });
  const [newTiles, setNewTiles] = useState<CardAudience>("admin");
  const [making, setMaking] = useState(false);
  // Why the last try was refused, in the form until the next.
  const [makeError, setMakeError] = useState<string | null>(null);
  // A board just added: its tab takes the focus, which fell to the page as
  // Add board went with its form (#940).
  const tabsRef = useRef<HTMLDivElement>(null);
  const focusTab = useRef<string | null>(null);
  useEffect(() => {
    if (focusTab.current !== board.id) return;
    focusTab.current = null;
    tabsRef.current?.querySelector<HTMLElement>("[aria-selected='true']")?.focus();
  }, [board.id]);
  async function createBoard() {
    const typed = (newName ?? "").trim();
    if (!typed || making) return;
    // From a template (#827) the server makes the board and its cards in one
    // go, and it opens in the layout editor.
    if (template !== "empty") {
      setMaking(true);
      setMakeError(null);
      try {
        const made = await storeBoard(typed, template, looks?.[template].tiles ? newTiles : undefined);
        adoptWidgets((list) => [...list, ...made.widgets]);
        adoptBoards((list) => [...list, made.board]);
        setNewName(null);
        router.push(`/b/${encodeURIComponent(made.board.id)}?edit=1`);
      } catch (e) {
        setMakeError(e instanceof Error ? e.message : "Couldn't add the board");
      } finally {
        setMaking(false);
      }
      return;
    }
    const id = newBoardId(
      typed,
      boards.map((b) => b.id)
    );
    addBoard(typed);
    setNewName(null);
    wanted.current = null;
    focusTab.current = id;
    setBoardId(id);
  }

  // Who one is for, in the preview: a visitor's board hasn't got it (#1235).
  const forFewer = (id: string) => fewerThanOpen(visibilityOf(editedWidgets.find((i) => i.id === id), mediaCards, permissions), boardOpeners(board));
  const areas = board.layout.areas ?? [];
  const sectionOf = (w: LayoutWidget) => areas.find((a) => a.id === w.area);
  const nameSection = (id: string) => (title: string) => updateBoardLayout(board.id, (l) => withSectionTitle(l, id, title));
  // The one just made, whose title takes the keyboard.
  const [madeSection, setMadeSection] = useState<string | null>(null);
  const sectionNamed = useCallback(() => setMadeSection(null), []);
  const putIn = (id: string, area: string) => {
    const made = newAreaId(areas);
    if (area === NEW_SECTION) setMadeSection(made);
    regroup((l) => (area === NEW_SECTION ? withNewSection(l, id, made) : withSection(l, id, area || null)));
  };
  // In the list, a section's own heading says that it starts closed.
  const lineOf = (w: LayoutWidget, listed = false) => {
    const section = sectionOf(w);
    const instance = editedWidgets.find((i) => i.id === w.id);
    return rowLine(
      w,
      widgetLabels[w.id] ?? typeLabel(w.type),
      shownElsewhere(w.id, boards, board.id),
      visibilityOf(instance, mediaCards, permissions),
      weatherAhead(instance) ?? statusShows(instance, groupsState.groups) ?? listShows(instance, w),
      board.layout.phone?.some((r) => r.widget === w.id && r.hidden),
      section && `${section.title}${section.collapsed && !listed ? ", which starts closed" : ""}`,
      instance !== undefined && isBlank(instance, items.apps, items.bookmarks)
    );
  };
  // What the board's ambient view makes of each widget it shows (#847), for
  // its settings to say: a widget dropped without a word looks like a bug.
  const ambient =
    board.visibility === "public" && board.kiosk === "ambient"
      ? ambientPlan(
          shown,
          editedWidgets,
          widgetLabels,
          {
            weather: d.settings.weather.enabled,
            // A kiosk shows a visitor's status: private apps aren't in it.
            status: d.settings.statusChecks ? monitoredApps(items.apps.filter((a) => !a.private)) : [],
            media: mediaCards,
            holidays: d.settings.calendarPage.holidays !== "",
            counts: permissions?.everyone.includes("counts"),
            cuts: d.integrations.filter((i) => CUT_IDS.includes(i.type)).map((i) => i.id),
          },
          // A tile by its service's name, as the view has it.
          labels
        )
      : null;
  // With nothing for it to show, it says so (#1343).
  const wallEmpty =
    ambient !== null &&
    nothingOnWall(
      shown,
      editedWidgets,
      { apps: items.apps.filter((a) => !a.private), bookmarks: items.bookmarks.filter((b) => !b.private) },
      { who: "visitor", can: new Set(permissions?.everyone) },
      mediaCards
    );
  // Which boards are empty and which only admins see, as the menu says (#1477).
  const others = permissions ? othersOf(permissions) : null;
  const noteOf = (b: (typeof boards)[number]) => (others ? boardNote(b, { widgets: editedWidgets, apps: items.apps, bookmarks: items.bookmarks, others, mediaCards })?.note : undefined);
  // A board with nothing on it isn't there for anyone but an admin (#1193).
  const unseen = waitsForCards(board, boards, editedWidgets);
  const openRow = openId ? rows.find((r) => r.id === openId) : undefined;
  const editorNode = target && draft && openRow ? renderEditor(draft, openRow) : null;

  function renderEditor(w: WidgetInstance, row: LayoutWidget) {
    const label = widgetLabels[w.id] ?? typeLabel(w.type);
    const group = INSTANCE_GROUPS.find((g) => g.type === w.type);
    // By the latest draft, so an editor's batched row changes compose (#163).
    const patch = (p: InstancePatch<WidgetInstance>) => editor.update((prev) => applyInstancePatch(prev, p));
    const custom = !WIDTHS.some((x) => x.span === row.span);
    const section = sectionOf(row);
    const service = w.type === "integration" ? d.integrations.find((i) => i.id === w.integration) : undefined;
    const whoSees = <WhoSeesCard w={w} boards={shownElsewhere(w.id, boards, "")} onChange={(visibility) => patch({ visibility })} />;
    return (
      <InPlaceEditor
        label={`Edit ${label}`}
        icon={
          // An integration's tile by its service's icon, as on Admin →
          // Integrations, not "I" for Integration (#1173).
          service ? (
            <Icon icon={SERVICE_META[service.type].icon} name={label} size={24} />
          ) : (
            <span aria-hidden className="text-sm font-bold text-ink-70">
              {typeLabel(w.type).slice(0, 1)}
            </span>
          )
        }
        title={label}
        statusLine={lineOf(row)}
        listName="Boards & widgets"
        noun="widget"
        deleteLabel="Remove widget"
        state={state}
        adding={false}
        section={editor.section || "settings"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={() => undefined}
        onDelete={() => void remove(w.id)}
        onKeepEditing={() => {
          wanted.current = null;
          editor.keepEditing();
        }}
        onDiscard={editor.discard}
        sections={[
          {
            id: "settings",
            label: "Settings",
            summary: group ? "What it shows" : "Who sees it",
            content: group ? (
              <>
                <Hint>{group.intro}</Hint>
                {w.type === "weather" && !d.settings.weather.enabled && (
                  <p className="text-sm text-ink-70">
                    The weather is off for the site, so this card doesn&apos;t show. Turn it on in{" "}
                    <Link href="/admin/general" className="underline underline-offset-2 hover:text-fg">
                      General
                    </Link>
                    .
                  </p>
                )}
                <group.Editor
                  w={w as never}
                  label={label}
                  onChange={(p) => patch(p as InstancePatch<WidgetInstance>)}
                  feedHealth={feedHealth}
                  groups={groupsState.groups}
                  tags={allTags(items.apps)}
                  apps={monitoredApps(items.apps)}
                  tiles={boardApps(items.apps)}
                  checksOn={d.settings.statusChecks}
                  holidaysOn={d.settings.calendarPage.holidays !== ""}
                  placeOn={placeChosen(d.settings.weather)}
                  mediaOn={d.settings.media.enabled}
                  mediaFrom={mediaKinds(d.settings.media, d.integrations)}
                  integrations={integrationOptions}
                  permissions={permissions}
                  boards={shownElsewhere(w.id, boards, "")}
                />
                {listTooNarrow(w, row) && (
                  <p className="text-sm text-ink-70">
                    On {name} it&apos;s too narrow for a list, so it shows its tile there, and the list on a phone.{" "}
                    <button
                      type="button"
                      onClick={() => updateBoardRows(board.id, (list) => withSpan(list, row.id, row.type, LIST_SPAN))}
                      className="underline underline-offset-2 hover:text-fg pointer-coarse:min-h-11"
                    >
                      Make it a third wide
                    </button>
                  </p>
                )}
                {whoSees}
              </>
            ) : (
              <>
                <p className="text-sm text-ink-70">
                  {isMediaCard(w.type) && mediaCards[w.type] === "off" && "The Media page is off, so only admins see this card. "}
                  {isMediaCard(w.type) && mediaCards[w.type] === "unfed" && "Nothing feeds this card, so only admins see it. "}
                  {NOTHING[w.type] ?? "This widget has nothing to set up but its look and who sees it: it shows what it shows."}{" "}
                  {isMediaCard(w.type) && (
                    <Link href="/admin/general#settings-card-media-page" className="underline underline-offset-2 hover:text-fg">
                      Media page
                    </Link>
                  )}
                </p>
                {whoSees}
              </>
            ),
          },
          // Its own look (#831), on whichever board. Its heading is this
          // board's to hide, where it's on it.
          {
            id: "look",
            label: "Look",
            summary: lookSummary(w, !row.hidden && Boolean(row.hideLabel)),
            content: (
              <>
                <CardLookPreview w={w} headingHidden={!row.hidden && Boolean(row.hideLabel)} />
                <CardLookSettings
                  w={w}
                  heading={
                    row.hidden
                      ? undefined
                      : { hidden: Boolean(row.hideLabel), setHidden: (hidden) => updateBoardRows(board.id, (list) => withHeading(list, row.id, !hidden)) }
                  }
                  onChange={(look) => patch({ look })}
                />
              </>
            ),
          },
          {
            id: "placement",
            label: "Placement",
            summary: row.hidden ? `Not on ${name}` : `${widthLabel(row.span)} width${section ? `, in ${section.title}` : ""}`,
            content: (
              <>
                <ToggleRow
                  label={`Shown on the ${name} board`}
                  hint="A widget that isn't shown keeps its settings, and can be on another board."
                  checked={!row.hidden}
                  onChange={(on) => setShown(row, on)}
                />
                <div className="flex flex-col gap-2">
                  <span className={fieldLabelClasses}>Width</span>
                  <ChipGroup
                    label="Width"
                    equal
                    options={[
                      ...WIDTHS.map((x) => ({
                        value: String(x.span),
                        // The five in words, and Custom, run off a phone's row.
                        label:
                          x.short === x.label ? (
                            x.label
                          ) : (
                            <>
                              <span aria-hidden className="sm:hidden">
                                {x.short}
                              </span>
                              <span className="max-sm:sr-only">{x.label}</span>
                            </>
                          ),
                      })),
                      ...(custom ? [{ value: String(row.span), label: "Custom" }] : []),
                    ]}
                    value={String(row.span)}
                    onChange={(span) => updateBoardRows(board.id, (list) => withSpan(list, row.id, row.type, Number(span)))}
                  />
                  <Hint>
                    {custom ? `${widthLabel(row.span)}, set on the board. ` : ""}For its exact size, height and place, use{" "}
                    <Link href={`${href}?edit=1`} className="underline underline-offset-2 hover:text-ink-80">
                      Arrange on the board
                    </Link>
                    .
                  </Hint>
                </div>
                {!row.hidden && (
                  <SelectField
                    label="Section"
                    hint="A title over some of the board's widgets, which then move, hide and fold as one."
                    value={row.area ?? ""}
                    onChange={(e) => putIn(row.id, e.target.value)}
                  >
                    <option value="">None</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}
                      </option>
                    ))}
                    {/* Not "New section", which is what one is called until it's named. */}
                    {areas.length < MAX_AREAS && <option value={NEW_SECTION}>Make a new section</option>}
                  </SelectField>
                )}
                {!row.hidden && section && <SectionTitleField key={section.id} section={section} onTitle={nameSection(section.id)} made={madeSection === section.id} onMade={sectionNamed} />}
              </>
            ),
          },
        ]}
      />
    );
  }

  // A widget in the list, and over the first of a section its title. One this
  // board doesn't show can't be moved. All in one list with what's between them
  // (a "+" is in no widget's id), so that a row which goes to another part of
  // it, as Shown does, is moved there and not made anew.
  const inList = (w: LayoutWidget, index: number) => {
    const on = !w.hidden;
    const section = on && w.area !== shown[index - 1]?.area ? sectionOf(w) : undefined;
    const move = (label: string, to: Place | null) => ({ label, onSelect: () => to && place(w.id, to), disabled: editing || !to });
    return [
      section && (
        <SectionHeading
          key={`+${section.id}`}
          section={section}
          onTitle={nameSection(section.id)}
          dragProps={drag.title(section.id)}
          indicator={drag.line({ title: section.id })}
          actions={[
            { label: "Move up", onSelect: () => updateBoardLayout(board.id, (l) => withSectionMoved(l, shown, section.id, -1)), disabled: editing || !canMoveSection(shown, section.id, -1) },
            { label: "Move down", onSelect: () => updateBoardLayout(board.id, (l) => withSectionMoved(l, shown, section.id, 1)), disabled: editing || !canMoveSection(shown, section.id, 1) },
            { label: section.collapsed ? "Start open" : "Start closed", onSelect: () => updateBoardLayout(board.id, (l) => withSectionClosed(l, section.id, !section.collapsed)) },
            { label: "Ungroup", onSelect: () => ungroup(section.id) },
          ]}
        />
      ),
      <div key={w.id} {...(on && w.id !== openId ? drag.over(index) : {})}>
        {w.id === openId ? (
          editorNode
        ) : (
          <WidgetRow
            w={w}
            label={widgetLabels[w.id]}
            line={lineOf(w, on)}
            boardName={name}
            flash={editor.flashId === w.id}
            dragProps={on && !editing ? drag.row(index) : {}}
            gripProps={on && !editing ? drag.grip(index) : null}
            // Those of a section in under its title.
            indicator={on ? `${drag.line(index)} ${drag.from === index ? "opacity-50" : ""} ${w.area ? "ml-6" : ""}` : ""}
            onOpen={(anchor) => open({ kind: "item", id: w.id }, anchor)}
            onShown={(shows) => setShown(w, shows)}
            actions={[
              { label: "Edit", onSelect: () => open({ kind: "item", id: w.id }) },
              ...(on
                ? [
                    move("Move up", placeBeside(shown, index, -1)),
                    move("Move down", placeBeside(shown, index, 1)),
                    move(w.area ? "Move to section top" : "Move to top", placeAtEnd(shown, index, "top")),
                    move(w.area ? "Move to section end" : "Move to end", placeAtEnd(shown, index, "end")),
                  ]
                : []),
              { label: "Remove widget", onSelect: () => void remove(w.id), danger: true },
            ]}
          />
        )}
      </div>,
    ];
  };

  return (
    <div className="flex flex-col gap-4">
      <div data-steps-aside className="flex flex-wrap items-center gap-2">
        <div ref={tabsRef} role="tablist" aria-label="Boards" className="flex min-w-0 flex-wrap gap-1">
          {boards.map((b, at) => (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={b.id === board.id}
              // One Tab stop, and the arrows between them, as tabs do (#1174).
              tabIndex={b.id === board.id ? 0 : -1}
              onKeyDown={(e) => {
                const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                const to = e.key === "Home" ? 0 : e.key === "End" ? boards.length - 1 : step ? (at + step + boards.length) % boards.length : -1;
                if (to < 0) return;
                e.preventDefault();
                e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role='tab']")[to]?.focus();
                // An open editor may have something to ask first: Enter then.
                if (!editing) switchBoard(boards[to].id);
              }}
              onClick={() => switchBoard(b.id)}
              // 44px tall on a phone, where they were 32 (#1074).
              className={`marks-chosen min-h-11 max-w-full rounded-lg px-3 py-1.5 text-left text-sm [overflow-wrap:anywhere] transition-colors md:not-pointer-coarse:min-h-0 ${
                b.id === board.id ? "bg-fg/10 font-semibold text-fg" : "text-ink-70 hover:bg-fg/5 hover:text-fg"
              }`}
            >
              {boardName(b)}
              <TabNote note={noteOf(b)} />
            </button>
          ))}
        </div>
        {boards.length < MAX_BOARDS && newName === null && (
          <button type="button" onClick={() => { setTemplate("empty"); setNewTiles("admin"); setMakeError(null); setNewName(""); }} className={buttonClasses("ghost", "sm")}>
            New board
          </button>
        )}
        {boards.length >= MAX_BOARDS && <span className="text-xs text-ink-60">A site can have {MAX_BOARDS} boards.</span>}
        {/* Together, so none of them ends up on a line by itself. */}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:justify-end">
          <button type="button" aria-expanded={settingsOpen} aria-controls="board-settings" onClick={() => setSettingsOpen((o) => !o)} className={buttonClasses("ghost", "sm")}>
            Board settings
          </button>
          {savedBoardIds.has(board.id) && (
            <Link href={`${href}?edit=1`} className={buttonClasses("ghost", "sm")}>
              Arrange on the board
            </Link>
          )}
          {/* The board on a wall tablet (#548): its address to open there,
              and only a public board, since a kiosk shows what a visitor sees. */}
          {savedBoardIds.has(board.id) && board.visibility === "public" && (
            <>
              <a href={`${href}?kiosk`} target="_blank" rel="noreferrer" className={buttonClasses("ghost", "sm")}>
                Open as a kiosk
              </a>
              {/* Looked for beside it too (#1250); Done there comes back here. */}
              <Link href={viewAsHref(VISITOR_ID, href)} onClick={() => rememberViewAsFrom(`/admin/boards?board=${encodeURIComponent(board.id)}`)} className={buttonClasses("ghost", "sm")}>
                View as a visitor
              </Link>
            </>
          )}
          <RowMenu
            text="Add widget"
            label="Add a widget to this board"
            actions={WIDGET_DEFS.filter((def) => d.settings.media.enabled || !isMediaCard(def.id)).map((def) => {
              const full = capReached(widgets, def.id);
              return { label: def.label, hint: full ?? def.blurb, disabled: full !== null, onSelect: () => void add(def.id as WidgetType) };
            })}
          />
        </div>
      </div>

      {newName !== null && (
        <form
          data-steps-aside
          className="glass-card flex flex-wrap items-end gap-2 p-3 [--surface-lift:0px]"
          onSubmit={(e) => {
            e.preventDefault();
            void createBoard();
          }}
        >
          <label className="flex w-full flex-col gap-1.5 text-sm sm:w-40">
            <span className={fieldLabelClasses}>Start from</span>
            <select
              value={template}
              aria-describedby={templateNote}
              onChange={(e) => {
                const next = templateOf(e.target.value).id;
                setNewName((n) => nameForTemplate(n ?? "", template, next, boards.map(boardName)));
                setTemplate(next);
              }}
              className={controlClasses}
            >
              {BOARD_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {/* Under the list it's about, where a phone's bottom bar hid it at
              the form's foot (#1294); wider, under the whole row. */}
          <TemplateLook
            id={templateNote}
            template={template}
            look={looks?.[template]}
            mediaPage={d.settings.media.enabled}
            more={
              template === "empty"
                ? " Widgets are shared, so the same notes card can sit on two boards."
                : ` It opens in the layout editor. Its cards are its own, and your other boards stay as they are.${
                    (template === "media" || template === "lab") && d.integrations.length === 0 ? " No service is connected yet, so its first tile waits for one (Integrations)." : ""
                  }`
            }
            className="basis-full sm:order-last"
          />
          {(looks?.[template].tiles ?? 0) > 0 && (
            <label className="flex w-full flex-col gap-1.5 text-sm sm:w-40">
              <span className={fieldLabelClasses}>Who sees its tiles</span>
              <select value={newTiles} onChange={(e) => setNewTiles(TILE_VIEWERS.find((v) => v.who === e.target.value)?.who ?? "admin")} className={controlClasses}>
                {TILE_VIEWERS.map(({ who, label }) => (
                  <option key={who} value={who}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5 text-sm">
            <label className="contents">
              <span className={fieldLabelClasses}>New board&apos;s name</span>
              <input
                autoFocus
                value={newName}
                maxLength={MAX_BOARD_NAME}
                aria-describedby={newNameNote}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Media, Infra, Family…"
                className={controlClasses}
              />
            </label>
            <MaxLengthNote id={newNameNote} value={newName} max={MAX_BOARD_NAME} />
          </div>
          <button type="submit" aria-disabled={making || undefined} disabled={!newName.trim()} className={buttonClasses("primary", "sm")}>
            Add board
          </button>
          <button type="button" disabled={making} onClick={() => setNewName(null)} className={buttonClasses("ghost", "sm")}>
            Cancel
          </button>
          {makeError && (
            <p role="alert" className="basis-full text-sm text-status-down">
              {makeError}
            </p>
          )}
        </form>
      )}

      {settingsOpen && (
        <section
          id="board-settings"
          data-steps-aside
          aria-label={`${name} board settings`}
          className="glass-card @container flex flex-col gap-3 p-4 [--surface-lift:0px]"
        >
          <div className="grid grid-cols-1 items-end gap-3 @[40rem]:grid-cols-[auto_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-1.5 text-sm">
              <span className={fieldLabelClasses}>Icon</span>
              <IconChooser value={board.icon ?? ""} onChange={(icon) => updateBoard(board.id, { icon })} label={`Icon for the ${name} board`} name={name} />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5 text-sm">
              <label className="contents">
                <span className={fieldLabelClasses}>Name</span>
                <input
                  value={board.name}
                  maxLength={MAX_BOARD_NAME}
                  aria-describedby={nameNote}
                  onChange={(e) => updateBoard(board.id, { name: e.target.value })}
                  placeholder={board.id}
                  className={controlClasses}
                />
              </label>
              <MaxLengthNote id={nameNote} value={board.name} max={MAX_BOARD_NAME} />
            </div>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className={fieldLabelClasses}>Who can open it</span>
              {/* Members (#720): every signed-in account, stored as a
                  private board for members. */}
              <select
                value={board.visibility === "public" ? "public" : board.audience?.members ? "members" : "private"}
                onChange={(e) =>
                  updateBoard(
                    board.id,
                    e.target.value === "members"
                      ? { visibility: "private", audience: MEMBERS }
                      : e.target.value === "private"
                        ? { visibility: "private", ...(board.audience?.members ? { audience: null } : {}) }
                        : { visibility: "public" }
                  )
                }
                className={controlClasses}
              >
                {/* Narrowest first, as every Who sees it runs (#1173). */}
                <option value="private">Private</option>
                <option value="members">Members</option>
                <option value="public">Everyone</option>
              </select>
            </label>
            {/* A pinned theme is stored by the pack's gallery key, so a
                rename keeps the pin (#395); a pin saved by name still selects
                its pack. */}
            <label className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className={fieldLabelClasses}>Theme</span>
              <select
                value={(() => {
                  const pack = packByRef(themePacks, board.theme);
                  return pack ? packKey(pack) : "";
                })()}
                onChange={(e) => updateBoard(board.id, { theme: e.target.value })}
                className={controlClasses}
              >
                <option value="">Site theme</option>
                {themePacks.map((p) => (
                  <option key={packKey(p)} value={packKey(p)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {board.visibility === "private" && !board.audience?.members && (
            <AudiencePicker idPrefix={`board-${board.id}-audience`} value={board.audience} onChange={(audience) => updateBoard(board.id, { audience })} />
          )}
          {/* How it opens as a kiosk (#649); only a public board does. */}
          {board.visibility === "public" && (
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <label className="flex w-full min-w-0 flex-col gap-1.5 text-sm @[40rem]:w-56">
                <span className={fieldLabelClasses}>On a kiosk</span>
                <select
                  value={board.kiosk ?? "layout"}
                  onChange={(e) => updateBoard(board.id, { kiosk: e.target.value as KioskView })}
                  className={controlClasses}
                >
                  <option value="layout">As laid out</option>
                  <option value="ambient">Ambient</option>
                </select>
              </label>
              <p className="min-w-0 flex-1 basis-60 pb-2 text-xs text-ink-50">
                {board.kiosk === "ambient"
                  ? "To read from across a room: a large clock, the week as seven days, and the rest of this board in panels that take turns when there are more than fit."
                  : "The board as you lay it out, with no site bar."}
              </p>
            </div>
          )}
          {ambient && (
            <div data-ambient-plan className="flex flex-col gap-3 rounded-lg border border-fg/10 p-3 text-sm">
              {/* Two columns only where there are two lists (#892: with
                  nothing left out, the first wrapped at half the width
                  beside an empty one). */}
              <div className={`grid grid-cols-1 gap-x-6 gap-y-3 ${ambient.leavesOut.length > 0 ? "@[40rem]:grid-cols-2" : ""}`}>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <p id={`ambient-shows-${board.id}`} className={fieldLabelClasses}>
                    Ambient shows
                  </p>
                  {ambient.shows.length > 0 ? (
                    <ul aria-labelledby={`ambient-shows-${board.id}`} className="flex flex-col gap-1">
                      {/* Drawn whatever the board shows: said here where no
                          card of the board's says it (#905). */}
                      {ambient.clockUnsaid && (
                        <li className="text-ink-60">
                          <span className="font-medium text-ink-90">The clock and the date.</span> Always, large, whatever the board shows.
                        </li>
                      )}
                      {ambient.shows.map((s) => (
                        <li key={s.id} className="text-ink-60">
                          <span className="font-medium text-ink-90">{s.label}.</span> {s.how}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-ink-60">
                      {wallEmpty ? "The clock and the date, and a line under them that says there's nothing to show." : "The clock and the date alone: nothing this board shows is drawn."}
                    </p>
                  )}
                </div>
                {ambient.leavesOut.length > 0 && (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <p id={`ambient-leaves-${board.id}`} className={fieldLabelClasses}>
                      It leaves out
                    </p>
                    <ul aria-labelledby={`ambient-leaves-${board.id}`} className="flex flex-col gap-1">
                      {ambient.leavesOut.map((o) => (
                        <li key={o.id} className="text-ink-60">
                          <span className="font-medium text-ink-90">{o.label}.</span> {o.why}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {savedBoardIds.has(board.id) && (
                  <a href={`${href}?kiosk`} target="_blank" rel="noreferrer" className={buttonClasses("ghost", "sm")}>
                    See the ambient view
                  </a>
                )}
                <p className="min-w-0 flex-1 basis-60 text-xs text-ink-50">
                  A kiosk is signed out, so it shows what a visitor would see. Favorites are the apps pinned in the tablet&apos;s own browser.
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 basis-60 text-xs text-ink-50">
              {boardIndex === 0 ? "The home page, at /." : `At ${href}.`} Boards are offered in the corner menu in this order, and with the 1–9, [ and ] keys.
              {board.visibility === "private" && boardIndex === 0 && ` ${visitorsHome(boards)}`}
            </p>
            {boards.length > 1 && (
              <>
                <button type="button" disabled={boardIndex === 0} onClick={() => moveBoard(boardIndex, boardIndex - 1)} className={buttonClasses("ghost", "sm")}>
                  Move earlier
                </button>
                <button
                  type="button"
                  disabled={boardIndex === boards.length - 1}
                  onClick={() => moveBoard(boardIndex, boardIndex + 1)}
                  className={buttonClasses("ghost", "sm")}
                >
                  Move later
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fallback = boards[boardIndex === 0 ? 1 : 0].id;
                    removeBoard(board.id, name).then(
                      (gone) => {
                        // An editor open on one would save it back.
                        for (const id of gone) editor.dropIfOpen(id);
                        setBoardId((cur) => (cur === board.id ? fallback : cur));
                      },
                      (e: Error) => toast(e.message, "error")
                    );
                  }}
                  className={buttonClasses("danger", "sm")}
                >
                  Delete board
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {/* The board in small: each shown widget at its width, in page order.
          A block opens that widget's row below. Not under a template's own
          (TemplateLook), where it read as part of it (#1527). */}
      <section data-steps-aside hidden={newName !== null && template !== "empty"} aria-label="Layout preview" className="glass-card flex flex-col gap-2 p-3 [--surface-lift:0px]">
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-xs text-ink-50">
          <span className="font-semibold tracking-wider text-ink-70 section-label">Layout preview</span>
          {shown.length > 0 && <span>Press a widget to open it below.</span>}
        </p>
        {shown.length === 0 ? (
          <EmptyState inset title="Nothing is shown on this board yet">{unseen && "Until something is, only admins see it."}</EmptyState>
        ) : (
          <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1.5">
            {shown.map((w, i) => (
              <Fragment key={w.id}>
                {/* A section's title (#829), which each of its rows below has. */}
                {w.area && w.area !== shown[i - 1]?.area && (
                  <span aria-hidden data-block-area className="col-span-full truncate px-1 pt-1 text-xs text-ink-60">
                    {sectionOf(w)?.title}
                    {sectionOf(w)?.collapsed && " · starts closed"}
                  </span>
                )}
                <button
                  type="button"
                  data-block={w.id}
                  onClick={(e) => open({ kind: "item", id: w.id }, e.currentTarget)}
                  // A section (#829) has rows of its own.
                  style={{ gridColumn: `${i > 0 && w.area !== shown[i - 1].area ? 1 : `span ${w.span}`} / span ${w.span}` }}
                  className={`flex h-9 min-w-0 items-center rounded-lg border px-2 text-left text-xs transition-colors ${
                    w.id === openId ? "border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)] bg-fg/10" : "border-fg/10 bg-fg/[0.04] hover:bg-fg/10"
                  }`}
                >
                  {/* On a phone, who it's for has a line of its own: after the
                      name, a third of the board had room for "· f…". */}
                  <span className="min-w-0 font-medium text-ink-90 max-sm:leading-tight sm:truncate">
                    <span className="max-sm:block max-sm:truncate">
                      <span className="sr-only">Edit</span> {widgetLabels[w.id]}
                    </span>
                    {forFewer(w.id) && (
                      <span className="font-normal text-ink-60 max-sm:block max-sm:truncate max-sm:text-[length:calc(11px*var(--text-grow))]">
                        <span className="max-sm:hidden"> · </span>
                        {forFewer(w.id)}
                      </span>
                    )}
                  </span>
                </button>
              </Fragment>
            ))}
          </div>
        )}
        {(board.layout.phone?.length ?? 0) > 0 && shown.length > 0 && (
          <p className="text-xs text-ink-60">Phones and most upright tablets have their own order: press Arrange on the board, then Phone.</p>
        )}
      </section>

      <section aria-label="Widgets" data-editor-host {...drag.list} className="glass-card @container flex flex-col p-2 [--surface-lift:0px]">
        {[
          ...shown.flatMap(inList),
          // Under a section that's last, where no row is to hold one over.
          dragging && shown.at(-1)?.area && (
            <div key="+end" data-drop-end {...drag.end} className={`flex min-h-11 items-center rounded-xl px-2 text-xs text-ink-60 ${drag.line("end")}`}>
              Drop it here to put it after {sectionOf(shown.at(-1)!)?.title}
            </div>
          ),
          rest.length > 0 && <ListHeading key="+rest">Not on this board</ListHeading>,
          ...rest.flatMap(inList),
          spare.length > 0 && (
            <ListHeading
              key="+spare"
              action={
                spare.length > 1 && (
                  <button type="button" onClick={() => void removeSpare()} className={buttonClasses("ghost", "sm")}>
                    Remove all {spare.length}
                  </button>
                )
              }
            >
              On no board
            </ListHeading>
          ),
          ...spare.flatMap(inList),
        ]}
      </section>
    </div>
  );
}

// Over the widgets that aren't on the board, with what can be done to them all.
function ListHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div data-steps-aside className="flex min-h-11 flex-wrap items-end justify-between gap-x-3 px-2 pt-3 pb-1">
      <h2 className="text-xs font-semibold tracking-[0.18em] text-ink-50 section-label">{children}</h2>
      {action}
    </div>
  );
}

// One widget of the board: its name (the button that opens it), whether it
// shows there, and its menu.
function WidgetRow({
  w,
  label,
  line,
  boardName,
  flash,
  dragProps,
  gripProps,
  indicator,
  onOpen,
  onShown,
  actions,
}: {
  w: LayoutWidget;
  label: string;
  line: string;
  boardName: string;
  flash: boolean;
  dragProps: object;
  gripProps: object | null;
  indicator: string;
  onOpen: (anchor: Element | null) => void;
  onShown: (on: boolean) => void;
  actions: React.ComponentProps<typeof RowMenu>["actions"];
}) {
  return (
    <div
      data-row={w.id}
      data-steps-aside
      {...dragProps}
      className={`flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-fg/[0.04] ${indicator}`}
    >
      {/* No room for the grip on a phone, which has none: with it, a row after
          a section was in as far as the section's own. */}
      <span className={`flex w-5 shrink-0 justify-center max-sm:hidden ${gripProps ? "" : "invisible"}`}>
        <DragGrip {...(gripProps ?? {})} />
      </span>
      <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-medium">
            <button
              type="button"
              data-row-open
              aria-label={`Edit ${label}`}
              onClick={(e) => onOpen(e.currentTarget.closest("[data-row]"))}
              className={`row-open min-w-0 text-left font-medium [overflow-wrap:anywhere] ${w.hidden ? "text-ink-70" : ""}`}
            >
              {label}
            </button>
            {flash && (
              <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                Saved
              </span>
            )}
          </span>
          <span className="line-clamp-2 text-xs break-words text-ink-50 @[30rem]:line-clamp-1">{line}</span>
        </span>
      </div>
      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-ink-70">
        <span className="hidden @[30rem]:inline">Shown</span>
        <Switch checked={!w.hidden} onChange={onShown} label={`Show ${label} on the ${boardName} board`} />
      </label>
      <RowMenu label={`More for ${label}`} actions={actions} />
    </div>
  );
}

// A board's note after its name in its tab, read as "Lab, Empty".
function TabNote({ note }: { note: string | undefined }) {
  return note ? (
    <span className="ml-2 text-xs font-normal text-ink-60">
      <span className="sr-only">, </span>
      {note}
    </span>
  ) : null;
}
