"use client";

import { MY_BOARD_ID } from "@/lib/my-board-ids";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useFavorites, useMyDashboard } from "./PrefsProvider";
import { boardApps, type CardLook } from "@/lib/schema";
import {
  DEFAULT_UI_SCALE,
  DEFAULT_GRID_GAP,
  DEFAULT_TOP_GAP,
  CARD_WIDGET_TYPES,
  GRID_COLUMNS,
  WIDGET_LABELS,
  betweenRows,
  leastSpan,
  phoneWidgets,
  tabletPlaces,
  type LayoutWidget,
  type PhoneRow,
  type WidgetType,
} from "@/lib/layout";
import { focusWhereLost } from "./focusWhereLost";
import { bringIntoSight, showAbove } from "./inSight";
import { isLargeNow, useIsLarge, useIsPhone } from "./useIsLarge";
import { ChipGroup } from "./ChipGroup";
import { useEditMode } from "./EditMode";
import { LIVE_CARD_MS, livePace, useLiveTiles } from "./useLiveTiles";
import { useRedraw } from "./useRedraw";
import { describeChange } from "./layoutChange";
import { focusLost, focusSiteMenu, handFocus } from "./handFocus";
import { CardHide, CustomizeBanner, CustomizeSwitch, HiddenLine, forWhomLine, appsOn, cardHideable, customizingWords, focusCustomizeSwitch, hiddenAppsOn, hiddenCardsOn, hiddenGroupsOn, useCustomize } from "./Customize";
import { ConfirmProvider } from "./admin/Confirm";
import { reorder } from "./admin/useReorder";
import { WidgetFrame, EditToolbar, toolBtn } from "./LayoutEditor";
import { DragGhost } from "./DragGhost";
import EmptyBoard, { SignInHere } from "./EmptyBoard";
import { EmptyState } from "./kit/states";
import { usePointerReorder, type CardDrag } from "./usePointerReorder";
import WidgetPalette from "./WidgetPalette";
import type { TemplateLooks } from "@/lib/board-templates";
import BoardsMenu, { type EditorBoard, type PackChoice } from "./BoardsMenu";
import ViewAsVisitor from "./ViewAsVisitor";
import type { LeaveSettings } from "./WidgetPanel";
import { useViewingAs } from "./SiteHref";
import { VISITOR_ID, readPlace } from "@/lib/what-they-see";
import { createWidget, duplicateWidget } from "./admin/settingsApi";
import { forWhom, keptBack, type Reaches } from "./admin/boards/boardView";
import { gatherAt, placeAmong, stepTogether } from "./moveTogether";
import { MAX_AREAS, flowOf, gathered, inArea, type Area, type FlowItem } from "@/lib/areas";
import { AreaFrame } from "./AreaFrame";
import { AppServices } from "./FoldedApps";
import { BoardSection, type SectionHolds } from "./BoardSection";
import { FOLDS_KEY, foldKey, setFold, useFolds } from "./areaFolds";

// The widget settings panel (#303) loads only once the admin edits, so
// visitors never download the editors. With the first edit and not with the
// first panel: an update meanwhile takes the old one off the server, and the
// board being edited went to the error page (#1468).
const loadPanel = () => import("./WidgetPanel");
const WidgetPanel = dynamic(loadPanel, { ssr: false });
import { PackFirst, useGridLayout } from "./useGridLayout";
import { useKeepPlace } from "./useKeepPlace";
import { PREPACKED_SCRIPT, prepackScript } from "./packGrid";
import { useAnnouncer } from "./useAnnouncer";
import { useCopies } from "./useCopies";
import { useLayoutEditor, type Device } from "./useLayoutEditor";
import { UndoGestureContext } from "./useUndoHistory";
import { emptyReason as widgetEmptyReason, widgetDef } from "@/lib/widgets/defs";
import type { HomeData } from "@/lib/widgets/data";
import { WIDGET_RENDERERS, cardsFor, type WidgetRenderContext } from "./widgets/registry";
import { cellBleed, cellSizing, hasHeading, sizedOnPhones } from "./widgets/sizing";
import { lookClass } from "./widgets/look";
import SizedCell from "./widgets/SizedCell";
import { boardOpeners, type EmptyNote, type ForOthers } from "@/lib/visibility";
import type { PublicApp } from "@/lib/widgets/public";




// How long the layout editor's "Left the layout editor." stays in its live
// region once said (#1087).
const ANNOUNCED_MS = 5_000;

// How many of the 24 columns each widget spans. Complete, static class strings
// (no interpolation) so Tailwind's extractor keeps every variant.
const COL_SPAN: Record<number, string> = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  10: "lg:col-span-10",
  11: "lg:col-span-11",
  12: "lg:col-span-12",
  13: "lg:col-span-13",
  14: "lg:col-span-14",
  15: "lg:col-span-15",
  16: "lg:col-span-16",
  17: "lg:col-span-17",
  18: "lg:col-span-18",
  19: "lg:col-span-19",
  20: "lg:col-span-20",
  21: "lg:col-span-21",
  22: "lg:col-span-22",
  23: "lg:col-span-23",
  24: "lg:col-span-24",
};

// The editor's board with no card on it (#1392): it was blank down to the
// tray, with Add widget only in the bar at the screen's foot, which this is.
function EmptyEditor({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <EmptyState
      data-empty-editor
      inset
      title={title}
      action={
        <button type="button" onClick={() => document.querySelector<HTMLElement>("[data-widget-palette-button]")?.click()} className={buttonClasses("primary", "sm")}>
          Add widget
        </button>
      }
    >
      {children}
    </EmptyState>
  );
}

// Marks a cell as no wider than half the board on a large screen, for a card
// that goes by that too, not by its room alone (the calendar's month, #1476).
const halfBoard = (span: number) => (span <= GRID_COLUMNS / 2 ? "half-board" : "");

const MEMBERS_APPS = "This dashboard's apps are shown only to people who sign in";

// How many of a tablet's two columns, held upright (#1173, lib/layout.ts).
const TABLET_SPAN = { 1: "md:max-lg:col-span-1", 2: "md:max-lg:col-span-2" } as const;

const NOWHERE: Record<string, string[]> = {};

const DEVICES: { value: Device; label: string }[] = [
  { value: "wide", label: "Wide screen" },
  { value: "phone", label: "Phone" },
];

export default function Dashboard({
  boardId,
  isHome,
  ownHome = false,
  homeIsMine = false,
  boardName = "",
  boards = [],
  elsewhere = NOWHERE,
  packs = [],
  full,
  notOffered,
  templates,
  reach,
  widgets,
  phone,
  areas,
  scale = DEFAULT_UI_SCALE,
  gap = DEFAULT_GRID_GAP,
  topGap = DEFAULT_TOP_GAP,
  data,
  empty = "add",
  forOthers = null,
  onlyAdmins = false,
  here = "/",
  kiosk = false,
  nonce,
}: {
  // The page's script nonce, for the grid's first layout (#957).
  nonce?: string;
  // The board shown (#298), and whether it's the first board (Reset's target).
  boardId: string;
  isHome: boolean;
  // The board this account's / opens: its home, where Customize can hide
  // any card (#716).
  ownHome?: boolean;
  // They start on My board (#1219), so no home board has cards to hide.
  homeIsMine?: boolean;
  // Its name: a board other than the first shows it where the greeting goes
  // (#640), the site bar no longer saying which board this is.
  boardName?: string;
  // Every board, for the editor's board menu (#303); empty for visitors.
  boards?: EditorBoard[];
  // The other boards showing each widget, by name, for the editor.
  elsewhere?: Record<string, string[]>;
  // The gallery's packs, for pinning a theme on the board there (#337).
  packs?: PackChoice[];
  // The kinds of widget the site has all it can of (#1241).
  full?: Partial<Record<string, string>>;
  // The kinds Add widget leaves out.
  notOffered?: readonly string[];
  // What each board template would make here (#1294), for the board menu.
  templates?: TemplateLooks;
  // Who gets each card, where that isn't everyone, for the editor's tags.
  reach?: Reaches;
  // The board's resolved widget arrangement (order + span + hidden).
  widgets: LayoutWidget[];
  // A phone's own arrangement of it (#828), of the cards above alone.
  phone?: PhoneRow[];
  // Its sections (#829) that have one of them.
  areas?: Area[];
  // The saved UI scale (percent); SSR already renders it on <html>, this seeds
  // the editor's stepper.
  scale?: number;
  // The saved grid gap (px) between cards; seeds the editor's gap stepper.
  gap?: number;
  // The saved gap (px) above the first widget row; SSR renders it on <main>'s
  // CSS variables, this seeds the editor's stepper.
  topGap?: number;
  // Everything the widgets render, built server-side (lib/widgets/load.tsx).
  data: HomeData;
  // What to say when there's nothing to show (#758), lib/visibility's
  // emptyNote.
  empty?: EmptyNote;
  // Whether its cards are all for someone else (#1172), lib/visibility's
  // forOthers: then it says so, not that the board is empty.
  forOthers?: ForOthers;
  // Whether it's only the admins' to see until it has a card (#1343).
  onlyAdmins?: boolean;
  // This board's address, where Sign in comes back to.
  here?: string;
  // On a wall (#548): its sections stay open (#829).
  kiosk?: boolean;
}) {
  // Search is the site bar's now (#640), not a widget on the board.
  const { apps, bookmarks, statusEnabled, names } = data;
  // A save in the settings panel refreshes the page's data so the card shows
  // it.
  const router = useRouter();
  const gridRef = useRef<HTMLDivElement>(null);
  // The tray of widgets not on the live page (edit mode), a drop target too.
  const trayRef = useRef<HTMLDivElement>(null);
  const { favorites } = useFavorites();
  const { editing, setEditing, isAdmin: canEdit, setDone, setLeaveFor } = useEditMode();
  const { on: customizing, locked, choose, takeSwitched, stay: stayInCustomize } = useCustomize();
  const viewingAs = useViewingAs();
  const { canHide, hiddenApps, hiddenGroups } = useMyDashboard();

  // The widget settings panel (#303): which widget's content is open beside
  // the page, how to leave it, and whether it has something still to save
  // (#1392), which every way out waits for or asks about.
  const [panelId, setPanelId] = useState<string | null>(null);
  useEffect(() => {
    // One that didn't come is asked for again when a panel opens.
    if (editing) loadPanel().catch(() => undefined);
  }, [editing]);
  const leaveRef = useRef<LeaveSettings | null>(null);
  const [panelHeld, setPanelHeld] = useState(false);
  const leavePanel = useCallback<LeaveSettings>((then) => {
    const go = () => {
      setPanelId(null);
      return then();
    };
    return leaveRef.current ? leaveRef.current(go) : go();
  }, []);

  const {
    layout,
    device,
    setDevice,
    cards,
    switchBoard,
    resetPhone,
    placeNew,
    placeCopies,
    setCardsArea,
    makeArea,
    editArea,
    dropArea,
    canUndo,
    canRedo,
    canRevert,
    undoLast,
    redoLast,
    gesture,
    dragging,
    selectedId,
    selection,
    select,
    selectAll,
    toggleSelected,
    doneEditing,
    leaveEditing,
    revertLayout,
    resetLayout,
    mutateSections,
    stepSelected,
    setWidgetSpan,
    setWidgetCards,
    setWidgetHeight,
    setWidgetSpace,
    setScale,
    setGap,
    setTopGap,
    toggleWidgetHidden,
    toggleWidgetLabel,
    adoptWidget,
    forgetWidget,
    saveStatus,
    saveError,
    saveNow,
    failing,
    unsaved,
    stay,
    leaveFor,
    leaveUnsaved,
    newer,
    takeNewer,
    keepMine,
    keepSession,
  } = useLayoutEditor({
    boardId,
    isHome,
    initial: { sections: widgets, phone, areas, scale, gap, topGap },
    canEdit,
    editing,
    setEditing,
    gridRef,
    onStay: stayInCustomize,
    // What an Undo or Redo did, said as a move or a resize is (#1209).
    onHistory: (kind, before, after, back) => {
      hush();
      show(`${kind === "undo" ? "Undid" : "Redid"}: ${describeChange(before, after, labelFor, (w) => !w.hidden && !emptyIds.has(w.id), selection, kind === "redo")}`);
      // The page is where they went to, in the tray: back to where they are.
      if (!back) return;
      landingSeq.current += 1;
      setLanded({ id: back.area ?? back.ids.at(-1)!, area: back.area !== undefined, seq: landingSeq.current, stepped: true });
    },
    onTakenIn: () => announce("This board was changed elsewhere too. That change is here now"),
    leaveSettings: leavePanel,
    settingsHeld: panelHeld,
  });
  // Below lg the board is in a phone's own order where it has one (#828), in
  // two columns on a tablet held upright (#1173) and one on a phone. The
  // server's page is drawn in that order, as phones are what most people open
  // it on, and a wide screen's put right with CSS until this has loaded: from
  // then on the order of the page is the one on screen, for a screen reader
  // and the Tab key.
  const own = (layout.phone?.length ?? 0) > 0;
  const isLarge = useIsLarge(!own);
  // In a phone's view, whether what it leaves out is beside it or under it.
  const trayBeside = !useIsPhone();
  const phoneCards = phoneWidgets(layout.sections, layout.phone);
  // Whether the page is headed with the board's name (BoardPage), as one
  // without a greeting on this screen is.
  const greets = (list: readonly LayoutWidget[]) => list.some((w) => w.type === "greeting" && !w.hidden);
  const EditorHeading = greets(phoneWidgets(widgets, phone)) || (isLarge && greets(widgets)) ? "h1" : "h2";
  // The editor's picture of a phone, a phone's width wide on a larger screen.
  const phoneView = editing && device === "phone";
  // Moving cards by dragging them (#312): nothing changes until the drop. What
  // was dragged has the keyboard then, where a finger's drag gave it none
  // (#1313): the next arrow key took the page back to where that was.
  const focusDropped = (its: string) =>
    requestAnimationFrame(() => {
      const el = gridRef.current?.querySelector<HTMLElement>(its);
      if (!el?.contains(document.activeElement)) el?.focus({ preventScroll: true });
    });
  const pointer = usePointerReorder({
    enabled: editing,
    gridRef,
    trayRef,
    oneColumn: phoneView,
    areaAttr: "data-area-id",
    // What a section holds is the board's, on every screen (#829).
    keepArea: phoneView,
    onMove: (id, from, to, area) => {
      dropAt(from, to, area);
      if (!selection.includes(id)) select(id);
      focusDropped(`[data-widget-id="${CSS.escape(id)}"]`);
    },
    onMoveArea: (id, _from, to) => {
      dropAreaAt(id, to);
      focusDropped(`[data-area-id="${CSS.escape(id)}"]`);
    },
    onHide: (id, kind) => (kind === "area" ? showOrHideArea(id, true) : showOrHide(id)),
    onPlace: (id, to, area) => placeFromTray(id, to, area),
    dragging,
  });
  const cardDrag = pointer.drag;
  const [takenBack, setTakenBack] = useState(0);
  const copies = useCopies({ layout, boardId, editing, forgetWidget, adoptWidget, onStays: () => router.refresh(), onGone: () => setTakenBack((n) => n + 1) });
  // The keyboard goes to the card before it, once Redo is off again.
  useEffect(() => {
    if (takenBack > 0) focusWhereLost(() => gridRef.current?.querySelector<HTMLElement>("[data-selected]") ?? document.querySelector<HTMLElement>("[data-editor-tools]"));
  }, [takenBack]);
  const leave = () => {
    // Coming back, a step can still be to before one was made.
    copies.keepAll();
    keepSession();
  };
  // Which sections are open on this device (#829).
  const isOpen = useFolds(boardId);
  // One with something to pin or hide is open while someone customizes, the
  // others as they were (#1392: one opened with neither, and couldn't be
  // closed), and every one is on a wall screen, where there may be nobody to
  // open it.
  const toCustomize = (area: string) => {
    const inside = layout.sections.filter((w) => w.area === area && !w.hidden);
    return (canHide && ownHome) || inside.some((w) => w.type === "favorites") || appsOn(inside, data.instances, boardApps(apps)).length > 0;
  };
  const heldOpen = (area: string) => kiosk || (customizing && toCustomize(area));
  // Drives the grid's vertical layout: deterministic masonry packing on md+ (in
  // both the editor and the live page, so the preview matches), single-column
  // flow below md — honoring the grid gap, per-widget heights and per-side
  // space. The signature (which includes edit mode, since the editor's frames
  // are taller than live cards) re-runs it when any of those change.
  const gridSignature =
    `${layout.gap}|${editing ? device : 0}|` +
    (editing ? cards : isLarge ? layout.sections : phoneCards)
      .map((w) => {
        const s = w.space ?? {};
        return `${w.area ?? ""}/${w.id}:${w.span}:${w.hidden ? 1 : 0}:${w.height ?? ""}:${s.top ?? ""}.${s.right ?? ""}.${s.bottom ?? ""}.${s.left ?? ""}`;
      })
      .join(",") +
    // And a section folded or opened (#829).
    `|${(layout.areas ?? []).map((a) => (heldOpen(a.id) || isOpen(a) ? 1 : 0)).join("")}`;
  useGridLayout(gridRef, layout.gap, gridSignature, phoneView);
  useKeepPlace(gridRef, editing || kiosk);


  // What a card is called on both of Customize's sides (#1392): the type's
  // name until the page has one just added.
  const labelFor = (widget: LayoutWidget): string =>
    names[widget.id] ?? WIDGET_LABELS[widget.type];


  // Pinned apps, in pin order, dropping any that no longer exist or are
  // checks alone, on no board (#662), and any this person hid, whose pin is
  // kept for when they show it again (#1481).
  const favoriteApps = useMemo(() => {
    const byId = new Map(boardApps(apps).map((a) => [a.id, a]));
    return favorites
      .map((id) => byId.get(id))
      .filter((a): a is PublicApp => a !== undefined && !hiddenApps.has(a.id));
  }, [apps, favorites, hiddenApps]);

  // Whether there's anything configured at all (drives the empty state). A
  // check alone (#662) is nothing to show.
  const hasAnyContent = boardApps(apps).length > 0 || bookmarks.length > 0;

  // Each widget as a node, or null when it has nothing to show right now —
  // see the renderer registry for the contract.
  // On a phone the first apps widget starts unfolded (#642), the first
  // this member hasn't hidden (#643).
  const firstAppsId =
    phoneCards.find((w) => w.type === "apps" && !w.hidden && (customizing || !hiddenGroups.has(w.id)))?.id ?? null;
  const renderContext: WidgetRenderContext = {
    data,
    editing,
    phoneView,
    favoriteApps,
    // Pinning is offered where there's an app to pin: on this board (#819:
    // a board with none said "Press Customize, then the star on an app").
    hasApps: appsOn(layout.sections, data.instances, boardApps(apps)).length > 0,
    boardTitle: isHome ? null : boardName || null,
    firstAppsId,
    customizing: customizing && !editing,
    hiddenApps,
    hiddenGroups,
    // A visitor's board (#1206) is as a new one gets it, with none pinned.
    viewAs: locked === true && readPlace(viewingAs ?? "").account !== VISITOR_ID,
  };
  // What's hidden, for the line under the page (#643): the apps this board
  // would show this member (#1026), and this board's groups.
  const hiddenAppCount = hiddenAppsOn(layout.sections, data.instances, apps, hiddenApps);
  const hiddenGroupCount = hiddenGroupsOn(layout.sections, hiddenGroups);
  const hiddenCardCount = ownHome ? hiddenCardsOn(layout.sections, hiddenGroups) : 0;
  // Any other card this account hid from its home board (#716): gone from
  // the page, and faded with its Show while customizing. Never in the
  // admin's layout editor.
  const cardHidden = (widget: LayoutWidget) => !editing && cardHideable(widget.type, ownHome) && hiddenGroups.has(widget.id);
  const blockFor = (widget: LayoutWidget): React.ReactNode =>
    cardHidden(widget) && !customizing ? null : WIDGET_RENDERERS[widget.type](widget, renderContext);


  // Whether someone who isn't signed in can open this board, for the editor's
  // View as a visitor (#1206).
  const openToVisitors = boards.find((b) => b.id === boardId)?.visibility === "public";
  // Who opens it, whom Customize's side that isn't Just for me is for.
  const editorBoard = boards.find((b) => b.id === boardId);
  const who = editorBoard ? boardOpeners(editorBoard) : undefined;
  const keptOf = ({ id }: LayoutWidget) => (who ? keptBack(data.instances[id], { ...data, checked: data.statusApps[id], reach }, who) : null);

  // Why a widget's cell is empty right now — shown in its edit-mode placeholder.
  const emptyReason = ({ id, type }: LayoutWidget): string => {
    // The admin's instances are whole.
    const set = data.instances[id];
    return widgetEmptyReason(type, { statusEnabled, address: set !== undefined && "url" in set && String(set.url).trim() !== "", beside: set !== undefined && "sources" in set && (set.sources as string[]).length > 0, unanswered: data.unanswered?.includes(id) });
  };

  // Every widget with its rendered node. Only the visible cells — not hidden,
  // with content — enter the grid, in BOTH modes: previously edit mode gave
  // hidden and empty widgets full-size phantom cells, so with anything hidden
  // (a fresh install always has some) the editor's height and row structure
  // stopped matching the live page (#98). They collapse into the tray below
  // the grid instead.
  // The editor's are the cards of the screen it arranges; the page has every
  // card the board shows, as a tablet turned on its side is a wide screen.
  const cells = (editing ? cards : layout.sections).map((widget) => ({
    widget,
    node: blockFor(widget),
  }));
  const liveCells = cells.filter(({ widget, node }) => !widget.hidden && node !== null);
  const trayCells = cells.filter(({ widget, node }) => widget.hidden || node === null);
  const liveWidgets = liveCells.map(({ widget }) => widget);
  // On the board, with nothing to show: a card just added said nothing was
  // on it yet (#1392).
  const waiting = trayCells.filter(({ widget }) => !widget.hidden).map(({ widget }) => widget);
  const waits = waiting.length > 0 && `${waiting.length === 1 ? `${labelFor(waiting[0])} is` : `${waiting.length} cards are`} on ${boardName || "this board"}, waiting for something to show`;
  // Whether there's more on show than what heads every new home, so the page
  // under it isn't one with nothing on it yet (#1294).
  const hasCards = liveWidgets.some((w) => w.type !== "greeting" && w.type !== "headerCard");
  // Whether the board says it has nothing on it. With no apps on the site at
  // all, the line further down says that instead, but on a wall screen. My
  // board has its title all the same, and says so under it (#1343).
  const saysEmpty =
    !editing &&
    hiddenAppCount + hiddenGroupCount + hiddenCardCount === 0 &&
    (liveCells.length === 0 ? Boolean(hasAnyContent || forOthers || kiosk) : boardId === MY_BOARD_ID && hasAnyContent && !hasCards);
  // Which of them a phone has, and in what order; and the page's own order
  // for this screen.
  const onPhone = new Map(phoneCards.map((w, i) => [w.id, { at: i, hidden: w.hidden }]));
  const pageCells = own && !isLarge ? liveCells.toSorted((a, b) => onPhone.get(a.widget.id)!.at - onPhone.get(b.widget.id)!.at) : liveCells;
  const liveIds = liveWidgets.map((w) => w.id);
  const noneOnPhone = own && liveCells.length > 0 && liveCells.every(({ widget }) => onPhone.get(widget.id)?.hidden);
  // Those with nothing to show, which the live page leaves out.
  const emptyIds = new Set(cells.filter(({ node }) => node === null).map(({ widget }) => widget.id));

  // Reorder within the visible flow — MoveButtons and drag both hand in
  // visible indices. Tray widgets keep their slots in the stored order while
  // the visible ones permute through the remaining positions, so a one-step
  // move is always a visible change, never a silent swap with a tray widget.
  // One of several selected takes the others with it (#830).
  const isSelected = (w: LayoutWidget) => selection.includes(w.id);
  const together = (w: LayoutWidget | undefined) => (w && isSelected(w) ? liveWidgets.filter(isSelected).length : 1);
  // What the board has one after another on this screen: cards, and sections
  // with theirs (#829), each of which is one place among them.
  const flow = flowOf(liveWidgets, (w) => w);
  // How wide one is: a section has a row of its own.
  const spanOf = (i: FlowItem<LayoutWidget>) => ({ span: i.area === null ? i.cards[0].span : GRID_COLUMNS });
  const areaOf = new Map((layout.areas ?? []).map((a) => [a.id, a]));
  const titleOf = (area: string) => areaOf.get(area)?.title ?? "";
  // The places a card can step between: its section's, or the board's own.
  const placesIn = (area: string | null | undefined): FlowItem<LayoutWidget>[] =>
    area ? (flow.find((i) => i.area === area)?.cards ?? []).map((w) => ({ area: null, cards: [w] })) : flow;
  // Those places in a new order, `moved` telling the cards that went anywhere.
  function arrange(places: FlowItem<LayoutWidget>[], area: string | null | undefined, moved: (w: LayoutWidget) => boolean) {
    const order = area ? flow.flatMap((i) => (i.area === area ? places : [i])) : places;
    mutateSections(withTheirs(placeAmong(cards, order.flatMap((i) => i.cards), moved)));
  }
  // A list with each section's cards together, where the first one drawn is:
  // one with nothing to show, up in the tray, would hold the section where
  // it was.
  const withTheirs = (list: LayoutWidget[]) => gathered(list, (w) => ({ area: w.area, hidden: w.hidden || emptyIds.has(w.id) }));
  // A card's own controls and keys: a place or more along where it is, by its
  // index there. One in a section stays in it, and one that isn't steps over
  // a section whole.
  function moveCard(card: LayoutWidget, from: number, to: number) {
    const places = placesIn(card.area);
    const where = card.area ? ` in ${titleOf(card.area)}` : "";
    const count = together(card);
    if (count === 1) {
      if (to < 0 || to >= places.length) return;
      announce(`${labelFor(card)} moved to position ${to + 1} of ${places.length}${where}`);
      arrange(reorder(places, from, to), card.area, (w) => w === card);
      return;
    }
    const mine = (i: FlowItem<LayoutWidget>) => i.area === null && isSelected(i.cards[0]);
    const back = to < from;
    // Some in a section and some not come together first, where this one is.
    if (places.filter(mine).length < count) {
      if (phoneView) return moveWithSections(count, back, Math.abs(to - from) > 1);
      const at = liveWidgets.indexOf(card);
      dropAt(at, at, card.area ?? null);
      return;
    }
    const far = Math.abs(to - from) > 1 && places[to] && !mine(places[to]);
    moveTogether(places, far ? gatherAt(places, mine, from, to) : stepTogether(places, mine, back ? -1 : 1), card, back);
  }
  // Those selected with a card, among its places in a new order.
  function moveTogether(places: FlowItem<LayoutWidget>[], next: FlowItem<LayoutWidget>[], card: LayoutWidget, back: boolean) {
    const count = together(card);
    const where = card.area ? ` in ${titleOf(card.area)}` : "";
    if (next.every((i, at) => i === places[at])) {
      announce(`${count} cards are already at the ${back ? "start" : "end"}${where}`);
      return;
    }
    const at = next.findIndex((i) => i.area === null && isSelected(i.cards[0])) + 1;
    announce(`${count} cards moved to positions ${at} to ${at + count - 1} of ${places.length}${where}`);
    arrange(next, card.area, isSelected);
  }
  // Straight to the top or the end (#1313), of its section for one in one.
  function moveToEnd(card: LayoutWidget, end: "top" | "end") {
    const back = end === "top";
    const places = placesIn(card.area);
    const count = together(card);
    if (count === 1) return moveCard(card, places.findIndex((i) => i.cards.includes(card)), back ? 0 : places.length - 1);
    const mine = (i: FlowItem<LayoutWidget>) => i.area === null && isSelected(i.cards[0]);
    const members = places.filter(mine);
    // Some in a section and some not go where this one does.
    if (members.length < count) {
      if (phoneView) return moveWithSections(count, back, true);
      const last = back ? places[0].cards[0] : places.at(-1)!.cards.at(-1)!;
      return dropAt(liveWidgets.indexOf(card), liveWidgets.indexOf(last), card.area ?? null);
    }
    const rest = places.filter((i) => !mine(i));
    moveTogether(places, back ? [...members, ...rest] : [...rest, ...members], card, back);
  }
  // On a phone they can't come together, as what's in a section is the
  // board's to say: each section with one of them goes along whole.
  function moveWithSections(count: number, back: boolean, far: boolean) {
    const mine = (i: FlowItem<LayoutWidget>) => i.cards.some(isSelected);
    const next = far ? gatherAt(flow, mine, flow.findIndex(mine), back ? 0 : flow.length - 1) : stepTogether(flow, mine, back ? -1 : 1);
    if (next.every((i, at) => i === flow[at])) {
      announce(`${count} cards are already at the ${back ? "start" : "end"}, with their sections`);
      return;
    }
    announce(`${count} cards moved ${back ? "up" : "down"}, with their sections`);
    const going = new Set(flow.filter(mine).flatMap((i) => i.cards));
    arrange(next, null, (w) => going.has(w));
  }
  // Which section it's in is the board's to say: a phone's view keeps it.
  const putIn = (w: LayoutWidget, area: string | null) => (phoneView ? w : inArea(w, area));
  // A card let go of among the others, in a section or in none, and any
  // selected with it.
  function dropAt(from: number, to: number, area: string | null) {
    const held = liveWidgets[from];
    const count = together(held);
    const moved = (w: LayoutWidget) => (count > 1 ? isSelected(w) : w === held);
    const next = gatherAt(liveWidgets, moved, from, to);
    const after = (list: LayoutWidget[]) => withTheirs(list.map((w) => (moved(w) ? putIn(w, area) : w)));
    const places = flowOf(after(next), (w) => w).flatMap((i) => (area === null ? [i] : i.area === area ? i.cards.map((w) => ({ area: null, cards: [w] })) : []));
    const at = places.findIndex((i) => i.cards.some((w) => (count > 1 ? isSelected(w) : w.id === held.id))) + 1;
    const all = after(placeAmong(cards, next, moved));
    const who = count > 1 ? `${count} cards` : labelFor(held);
    const place = count > 1 ? `positions ${at} to ${at + count - 1} of ${places.length}` : `position ${at} of ${places.length}`;
    const home = held.area ?? null;
    const gone = (layout.areas ?? []).filter((a) => !all.some((w) => w.area === a.id));
    announce(
      (area === home || phoneView
        ? `${who} moved to ${place}${area ? ` in ${titleOf(area)}` : ""}`
        : area
          ? `${who} moved into ${titleOf(area)}, ${place}`
          : `${who} moved out of ${titleOf(home!)}, to ${place}`) + wentWith(gone)
    );
    mutateSections(all);
  }
  // The sections with no card but these.
  const leftEmpty = (ids: readonly string[]) => (layout.areas ?? []).filter((a) => !cards.some((w) => w.area === a.id && !ids.includes(w.id)));
  const wentWith = (gone: Area[]) => (gone.length === 0 ? "" : `. ${gone.map((a) => a.title).join(" and ")} had no other card, and is gone`);
  // A whole section, by its own buttons or let go of.
  function moveArea(id: string, from: number, to: number) {
    if (to < 0 || to >= flow.length) return;
    announce(`${titleOf(id)} moved to position ${to + 1} of ${flow.length}`);
    arrange(reorder(flow, from, to), null, (w) => w.area === id);
  }
  // By its buttons: past a whole row where cards are side by side, as one put
  // between them leaves a hole over it.
  function stepArea(id: string, from: number, to: number) {
    const rows = isLarge && !phoneView ? betweenRows(flow.filter((i) => i.area !== id).map(spanOf)) : [];
    moveArea(id, from, (to < from ? rows.findLast((at) => at < from) : rows.find((at) => at > from)) ?? to);
  }
  function dropAreaAt(id: string, to: number) {
    const from = flow.findIndex((i) => i.area === id);
    // `to` counts the cards that aren't its own, which are before it then.
    let before = to;
    const at = flow.filter((i) => i.area !== id).findIndex((i) => (before -= i.cards.length) < 0);
    moveArea(id, from, at < 0 ? flow.length - 1 : at);
  }
  // The section just made, whose title takes the keyboard.
  const [naming, setNaming] = useState<string | null>(null);
  const named = useCallback(() => setNaming(null), []);
  function groupCards(ids: readonly string[]) {
    // A section is the board's on every screen, and named on the wide one.
    if (phoneView) flushSync(() => setDevice("wide"));
    announce(`New section with ${ids.length === 1 ? "1 card" : `${ids.length} cards`}${phoneView ? ", under Wide screen" : ""}${wentWith(leftEmpty(ids))}`);
    setAdding(false);
    select(null);
    setNaming(makeArea(ids));
  }
  function sendTo(ids: readonly string[], area: string | null) {
    const from = cards.filter((w) => ids.includes(w.id) && (w.area ?? null) !== area);
    if (from.length === 0) return;
    const who = ids.length > 1 ? `${ids.length} cards` : labelFor(from[0]);
    const gone = leftEmpty(ids).filter((a) => a.id !== area);
    announce((area ? `${who} moved into ${titleOf(area)}` : `${who} moved out of ${[...new Set(from.map((w) => titleOf(w.area!)))].join(" and ")}`) + wentWith(gone));
    setCardsArea(ids, area);
    // The card's in the page anew, so the keyboard's given back to it.
    landingSeq.current += 1;
    setLanded({ id: ids.at(-1)!, seq: landingSeq.current });
  }
  function ungroup(id: string) {
    const first = flow.find((i) => i.area === id)?.cards[0] ?? cards.find((w) => w.area === id);
    announce(`${titleOf(id)} taken apart. Its cards keep their order`);
    dropArea(id);
    if (!first) return;
    landingSeq.current += 1;
    setLanded({ id: first.id, seq: landingSeq.current });
  }
  // Its cards with it, whichever were hidden before.
  function showOrHideArea(id: string, hide: boolean) {
    const count = cards.filter((w) => w.area === id).length;
    announce(`${titleOf(id)} ${hide ? "hidden" : "shown"}${phoneView ? " on phones and most upright tablets" : ""}, with its ${count === 1 ? "card" : `${count} cards`}`);
    setAdding(false);
    select(null);
    mutateSections((list) => list.map((w) => (w.area === id ? { ...w, hidden: hide } : w)));
    // Hidden on a phone, the tray is far below: on with what's next here.
    if (hide && !isLarge) {
      const at = flow.findIndex((i) => i.area === id);
      const next = (flow[at + 1] ?? flow[at - 1])?.cards[0];
      requestAnimationFrame(() => {
        const card = next && gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(next.id)}"]`);
        (card || document.querySelector<HTMLElement>("[data-editor-tools]"))?.focus({ preventScroll: true });
      });
      return;
    }
    landingSeq.current += 1;
    setLanded({ id, area: true, seq: landingSeq.current });
  }

  // Put a tray widget on the page at a visible index (a drag from the tray,
  // #312): shown and placed in one change, so one undo step.
  function placeFromTray(id: string, toV: number, area: string | null) {
    const widget = cards.find((w) => w.id === id);
    if (!widget) return;
    const rest = cards.filter((w) => w.id !== id);
    const anchor = liveWidgets[toV];
    const last = liveWidgets[liveWidgets.length - 1];
    const at = anchor
      ? rest.findIndex((w) => w.id === anchor.id)
      : last
        ? rest.findIndex((w) => w.id === last.id) + 1
        : rest.length;
    rest.splice(at, 0, { ...putIn(widget, area), hidden: false });
    const inIt = area ? rest.filter((w) => w.area === area && !w.hidden && !emptyIds.has(w.id)) : [];
    announce(
      `${labelFor(widget)} placed ${area ? `in ${titleOf(area)}, ` : ""}at position ${area ? inIt.findIndex((w) => w.id === id) + 1 : toV + 1} of ${area ? inIt.length : liveWidgets.length + 1}` +
        wentWith(phoneView ? [] : leftEmpty([id]).filter((a) => a.id !== area))
    );
    mutateSections(withTheirs(rest));
    select(id);
    landingSeq.current += 1;
    setLanded({ id, seq: landingSeq.current });
  }

  // While a card is dragged the grid shows the result (#312): the order a
  // drop would leave, with the dragged card (or the tray widget on its way
  // in) as an invisible placeholder in its slot.
  let displayCells = editing ? liveCells : pageCells;
  if (cardDrag && cardDrag.to !== null) {
    if (cardDrag.kind === "area") {
      const mine = (c: (typeof cells)[number]) => c.widget.area === cardDrag.id;
      const others = liveCells.filter((c) => !mine(c));
      displayCells = [...others.slice(0, cardDrag.to), ...liveCells.filter(mine), ...others.slice(cardDrag.to)];
    } else if (cardDrag.from !== null) {
      displayCells = reorder(liveCells, cardDrag.from, cardDrag.to).map((c) => (c.widget.id === cardDrag.id ? { ...c, widget: putIn(c.widget, cardDrag.area) } : c));
    } else {
      const incoming = cells.find((c) => c.widget.id === cardDrag.id);
      if (incoming?.node)
        displayCells = [
          ...liveCells.slice(0, cardDrag.to),
          { widget: { ...putIn(incoming.widget, cardDrag.area), hidden: false }, node: incoming.node },
          ...liveCells.slice(cardDrag.to),
        ];
    }
  }
  // Held over the tray, where that's beside the cards (#1313): there's no slot
  // for it among them. Under them, the tray would come up from under the
  // pointer as they close up.
  const leaving = phoneView && trayBeside && cardDrag !== null && cardDrag.overTray && cardDrag.from !== null;
  const displayFlow = flowOf(displayCells, (c) => c.widget);
  const draggedCell = cardDrag?.kind === "card" ? cells.find((c) => c.widget.id === cardDrag.id) : undefined;
  // A card held over somewhere its own cell isn't: in another section, or out
  // of one (#829).
  const away = draggedCell && cardDrag?.from !== null && cardDrag?.area !== cardDrag?.home ? draggedCell : undefined;
  // A section whose only card it was stands empty until it's let go of.
  if (away && cardDrag?.home && !displayFlow.some((i) => i.area === cardDrag.home)) {
    const at = flow.findIndex((i) => i.area === cardDrag.home);
    const held = displayFlow.findIndex((i) => i.area === null && i.cards[0].widget.id === cardDrag.id);
    displayFlow.splice(held >= 0 && held <= at ? at + 1 : at, 0, { area: cardDrag.home, cards: [] });
  }
  // The other cards glide to their new places as the preview changes
  // (FLIP), measured in page coordinates so auto-scroll isn't mistaken for
  // movement.
  const flipRects = useRef(new Map<string, { x: number; y: number }>());
  const flipKey = cardDrag ? `${cardDrag.id}:${cardDrag.to}:${cardDrag.area ?? ""}` : "";
  const flipPrevKey = useRef("");
  useLayoutEffect(() => {
    // Only between two previews of one drag: the positions from before it
    // started may be from long ago.
    const animate = flipKey !== "" && flipPrevKey.current.split(":")[0] === flipKey.split(":")[0];
    flipPrevKey.current = flipKey;
    const grid = gridRef.current;
    if (!grid) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { x: number; y: number }>();
    // A section (#829) glides with its cards in it, so each of those only by
    // how far it goes within.
    for (const el of grid.querySelectorAll<HTMLElement>("[data-widget-id], [data-area-id]")) {
      // A section may have the id of a card.
      const id = el.dataset.widgetId === undefined ? `area ${el.dataset.areaId}` : `card ${el.dataset.widgetId}`;
      const r = el.getBoundingClientRect();
      const inside = el.parentElement?.closest<HTMLElement>("[data-area-id]");
      const from = inside?.getBoundingClientRect();
      const at = from ? { x: r.left - from.left, y: r.top - from.top } : { x: r.left + window.scrollX, y: r.top + window.scrollY };
      next.set(id, at);
      const prev = flipRects.current.get(id);
      if (!animate || reduce || !prev || id === `${cardDrag?.kind} ${cardDrag?.id}`) continue;
      const dx = prev.x - at.x;
      const dy = prev.y - at.y;
      if (dx || dy)
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
          duration: 180,
          easing: "ease-out",
        });
    }
    flipRects.current = next;
    // Only when the preview's order changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipKey]);

  // Its integration tiles and the cards that read something on the server
  // drawn again while it's open (#1171, #822), but not under the admin's
  // editor or while someone is customizing it.
  const redraw = useRedraw();
  const pace = livePace(layout.sections.filter((w) => !w.hidden).map((w) => w.type), Object.keys(data.appFigures).length > 0);
  // A wall screen's board is changed from elsewhere, so whatever's on it.
  useLiveTiles(editing || customizing ? null : kiosk ? (pace ?? LIVE_CARD_MS) : pace, redraw);
  // The look being chosen in the settings (#831), which the card wears at
  // once, before the choice is saved and the page's data comes back with it.
  // One that couldn't be saved goes with the panel, as what it says of it
  // does.
  const [choosing, setChoosing] = useState<{ id: string; look: CardLook | undefined; failed?: boolean } | null>(null);
  const lookOf = (widget: LayoutWidget) =>
    editing && choosing?.id === widget.id && !(choosing.failed && panelId !== widget.id)
      ? lookClass(widget.type, data.instances[widget.id], choosing.look ?? {}, widget.span)
      : lookClass(widget.type, data.instances[widget.id], undefined, widget.span);
  // `added`: it was just made, with nothing in it of its own yet.
  const configure = (id: string, added = false) => {
    const open = () => {
      if (!added) copies.keep(id);
      setFresh(added ? id : null);
      setChoosing(null);
      setPanelId(id);
      select(id);
      return true;
    };
    if (id === panelId) open();
    else leavePanel(open);
  };
  // A link can name a widget with ?configure=<id> (edit in place).
  useEffect(() => {
    if (!editing) return;
    const id = new URLSearchParams(window.location.search).get("configure");
    // A one-time read of the address on entering edit mode.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (id && layout.sections.some((w) => w.id === id)) setPanelId(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // Whether a press came last, or a key, for the cards to say what the keys do.
  useEffect(() => {
    if (!editing) return;
    const came = (e: Event) => gridRef.current?.toggleAttribute("data-pressed", e.type === "pointerdown");
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, came, true);
    return () => {
      for (const type of ["pointerdown", "keydown"]) window.removeEventListener(type, came, true);
    };
  }, [editing]);

  const panelWidget = panelId ? layout.sections.find((w) => w.id === panelId) : undefined;
  // Something set up in one just added makes it a card like any other, which
  // Undo leaves in the tray (useCopies).
  const { keep: keepCopy } = copies;
  const heldPanel = useCallback(
    (held: boolean) => {
      setPanelHeld(held);
      if (held && panelId) keepCopy(panelId);
    },
    [panelId, keepCopy]
  );
  // Taken back, one just added goes with its settings.
  if (panelId !== null && !panelWidget) setPanelId(null);
  // The card just added, while its settings are open. It's brought into sight
  // beside them once the page has it, and again when what's picked there takes
  // it from the tray to its place (#1490): on a large screen the page stayed
  // where it was, the card thousands of pixels down.
  const [fresh, setFresh] = useState<string | null>(null);
  const freshAt = fresh === null || panelId !== fresh || data.instances[fresh] === undefined ? null : liveIds.includes(fresh) ? "board" : "tray";
  useEffect(() => {
    if (!fresh || !freshAt) return;
    const card = document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(fresh)}"]`);
    if (!card) return;
    if (isLargeNow()) bringIntoSight(card, true);
    else showAbove(card);
  }, [fresh, freshAt]);

  // The add-widget palette (#303): create the widget, place it after the
  // selected card (or at the end), select it and open its settings. Undo right
  // after deletes it, as it does a copy (useCopies): it was one spare more in
  // every board's tray each time (#1490).
  async function addWidget(type: WidgetType): Promise<string | null> {
    let created;
    try {
      created = await createWidget(type);
    } catch (e) {
      return e instanceof Error ? e.message : "Couldn't add the widget";
    }
    const row: LayoutWidget = { id: created.id, type, span: widgetDef(type).span, hidden: true };
    copies.add(row, created);
    placeNew(row, selectedId);
    announce(`${widgetDef(type).label} added`);
    configure(created.id, true);
    router.refresh();
    return null;
  }

  // A copy of a card, right after it and as large (#830), selected in its
  // place; or of each card selected with it, in their order after the last of
  // them, or of those in its section (#1313). Undo takes them off the board and
  // deletes them (useCopies).
  async function duplicate(id: string) {
    const card = layout.sections.find((w) => w.id === id);
    if (!card || copying) return;
    const of = together(card) > 1 ? selectedLive : [card];
    const made: { row: LayoutWidget; of: string; after: string }[] = [];
    const last = new Map(of.map((w) => [w.area, w.id]));
    let why = "";
    setCopying(true);
    for (const from of of) {
      try {
        const copy = await duplicateWidget(from.id);
        const row: LayoutWidget = { ...from, id: copy.id };
        copies.add(row, copy);
        made.push({ row, of: from.id, after: last.get(from.area)! });
        last.set(from.area, row.id);
      } catch (e) {
        why = e instanceof Error ? e.message : "Couldn't copy the widget";
        break;
      }
    }
    setCopying(false);
    const lead = made.at(-1)?.row.id;
    setCopyError(why ? { id: lead ?? id, why: lead ? `Copied ${made.length} of ${of.length}. ${why}` : why } : null);
    if (!lead) return;
    placeCopies(made);
    announce(of.length === 1 ? `Copy of ${labelFor(card)} added after it` : `Copies of ${made.length} cards added after them`);
    setAdding(false);
    selectAll(made.map(({ row }) => row.id));
    setCopied(lead);
    router.refresh();
  }
  // Whether the widgets on other boards are unfolded, kept while there are none.
  const [othersOpen, setOthersOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState<{ id: string; why: string } | null>(null);
  // The copy takes the focus once the page has what it shows.
  const [copied, setCopied] = useState<string | null>(null);

  // A widget deleted from its settings panel (#318): off the page and out of
  // the undo history, with focus on the card that took its place (or the
  // editor bar's Add widget when there's none).
  function removed(widget: LayoutWidget) {
    // The cards after it, then those before it, nearest first.
    const at = cards.findIndex((w) => w.id === widget.id);
    const near = [...cards.slice(at + 1), ...cards.slice(0, Math.max(at, 0)).reverse()];
    setPanelId(null);
    copies.forget(widget.id);
    forgetWidget(widget.id);
    announce(`${labelFor(widget)} removed`);
    router.refresh();
    requestAnimationFrame(() => {
      // The nearest one still in the grid (an empty one sits in the tray).
      const card = near
        .map((w) => gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(w.id)}"]`))
        .find(Boolean);
      (card ?? document.querySelector<HTMLElement>("[data-widget-palette-button]"))?.focus({ preventScroll: true });
    });
  }

  // The editor's live region (#313): moves, resizes and selection, said out
  // loud. A repeat of the same words still re-announces (the key changes).
  const { said: announcement, shown: words, say, announce, show, hush, clear: clearAnnouncement } = useAnnouncer();
  // Leaving the editor is said (#796): a second Escape left it without a
  // word. Not for Customize's Just for me, whose bar says itself, where this
  // named an editor the switch calls For everyone (#1389's try-out).
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (!editing && !customizing) say("Left the layout editor.");
  }
  // Said, then gone (#1087): it stayed at the end of the board until the
  // page reloaded, for a screen reader reading down the page to come upon.
  useEffect(() => {
    if (editing || !announcement.text) return;
    const timer = setTimeout(clearAnnouncement, ANNOUNCED_MS);
    return () => clearTimeout(timer);
  }, [editing, announcement, clearAnnouncement]);
  // The menu's Customize, and its Just for me, end the editor as Done does
  // (#1389). Just for me keeps Undo, whose steps from before a card was made
  // have it in the tray from then on: undone after it, the card was in neither.
  const { keepAll } = copies;
  useEffect(() => {
    setDone((keep) => {
      if (!keep) return doneEditing();
      keepAll();
      return leaveEditing();
    });
    return () => setDone(null);
  }, [setDone, doneEditing, leaveEditing, keepAll]);
  useEffect(() => {
    setLeaveFor(leaveFor);
    return () => setLeaveFor(null);
  }, [setLeaveFor, leaveFor]);
  // Where the keyboard goes as the editor opens and closes (#794): the menu
  // item that opened it went with the menu, and Done and Escape went with
  // the editor, so the focus fell to the page with no ring anywhere. Opened,
  // it's on Customize's For everyone, whose next Tab stop is Skip to the
  // editor's tools (#1389; it was on the first card, and the skip a Shift
  // Tab back). Closed, on the site's Menu, where the editor is opened, or
  // on Just for me when that's what closed it. Opened by its address
  // (?edit=1), from the search or Admin on another page, it's there too
  // when nothing else has it, as with Just for me's (#1481).
  const editedBefore = useRef(editing);
  const opening = useRef(true);
  useEffect(() => {
    const first = opening.current;
    opening.current = false;
    if (first && editing && focusLost()) focusCustomizeSwitch();
    if (editedBefore.current === editing) return;
    editedBefore.current = editing;
    if (!editing) {
      // The editor's room under the board is gone, and the page was left
      // scrolled as far as it still goes: on a board that all but fits, just
      // enough to cut its name off (#1313).
      if (window.scrollY > 0 && document.documentElement.scrollHeight - window.innerHeight < window.innerHeight / 3) window.scrollTo(0, 0);
      // On the switch, what Just for me's bar says is said as well (#1392).
      if (takeSwitched() && focusCustomizeSwitch()) say(customizingWords());
      else focusSiteMenu();
      return;
    }
    // Open again to ask about a change that couldn't be saved (#1392), it's on
    // what's asked.
    if (document.activeElement?.closest("[data-unsaved]")) return;
    if (focusCustomizeSwitch()) return;
    handFocus(
      gridRef.current?.querySelector<HTMLElement>("[data-widget-id]") ??
        document.querySelector<HTMLElement>("[data-widget-palette-button]")
    );
  }, [editing, takeSwitched, say]);
  // Whether a plain press adds to the selection (#830), while there is one.
  const [addingOn, setAdding] = useState(false);
  const adding = addingOn && selection.length > 0;
  // Escape and the rest leave none selected: the mode ends with them.
  if (addingOn && selection.length === 0) setAdding(false);
  function startAdding(on: boolean) {
    setAdding(on);
    if (on) announce("Press other cards to select them too");
  }
  // The size of each selected card: whether they differ, whether any can go
  // narrower or wider, and what one with no height set measures.
  const selectedLive = liveWidgets.filter(isSelected);
  const mixed = {
    span: selectedLive.some((w) => w.span !== selectedLive[0].span),
    height: selectedLive.some((w) => w.height !== selectedLive[0].height),
    narrower: selectedLive.some((w) => w.span > leastSpan(w.span, w.type)),
    wider: selectedLive.some((w) => w.span < GRID_COLUMNS),
  };
  const heightOf = (id: string) => gridRef.current?.querySelector(`[data-widget-id="${CSS.escape(id)}"] > [inert]`)?.getBoundingClientRect().height ?? 0;
  function selectCard(id: string, add = false) {
    const label = labelFor(layout.sections.find((w) => w.id === id)!);
    if ((add || adding) && selection.length > 0) {
      const on = !selection.includes(id);
      const count = selection.length + (on ? 1 : -1);
      announce(`${label} ${on ? "selected too" : "no longer selected"}, ${count} in all`);
      if (count === 0) setAdding(false);
      toggleSelected(id);
      return;
    }
    if (id !== selectedId || selection.length > 1) announce(`${label} selected`);
    setAdding(false);
    select(id);
  }
  // A click anywhere but a card, the editor bar or a dialog deselects.
  useEffect(() => {
    if (!editing || !selectedId) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("[data-widget-id], [data-editor-keep], [role='alertdialog']")) return;
      setAdding(false);
      select(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [editing, selectedId, select]);

  // Show and Hide move a widget somewhere else on the page (#315): a shown
  // one goes back to its place in the grid, often far above the tray, and a
  // hidden one into the tray. Scroll to where it landed, outline it for a
  // moment and move focus there, rather than leave focus on a button that
  // just went away. A widget shown while still empty stays in the tray.
  // `seq` makes a repeat on the same widget a new landing.
  const landingSeq = useRef(0);
  // `stepped`: by Undo or Redo, whose button keeps the keyboard.
  const [landed, setLanded] = useState<{ id: string; area?: boolean; seq: number; stepped?: boolean } | null>(null);
  function showOrHide(id: string) {
    // A shown widget comes back selected, ready to place; a hidden one
    // leaves the selection.
    const wasHidden = cards.find((w) => w.id === id)?.hidden;
    const at = liveWidgets.findIndex((w) => w.id === id);
    const count = together(liveWidgets[at]);
    const what = count > 1 ? `${count} cards` : labelFor(cards.find((w) => w.id === id)!);
    announce(`${what} ${wasHidden ? "shown" : "hidden"}${phoneView ? " on phones and most upright tablets" : ""}`);
    setAdding(false);
    select(wasHidden ? id : null);
    toggleWidgetHidden(id);
    // On a phone the tray is at the foot of a long page. Hiding a card stays
    // where the next one to hide is, with the focus on the card after it.
    if (at >= 0 && !isLarge) {
      const stays = (w: LayoutWidget) => w.id !== id && !(count > 1 && isSelected(w));
      const next = liveWidgets.slice(at + 1).find(stays) ?? liveWidgets.slice(0, Math.max(at, 0)).findLast(stays);
      requestAnimationFrame(() => {
        const card = next && gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(next.id)}"]`);
        (card || document.querySelector<HTMLElement>("[data-editor-tools]"))?.focus({ preventScroll: true });
      });
      return;
    }
    landingSeq.current += 1;
    setLanded({ id, seq: landingSeq.current });
  }
  useEffect(() => {
    if (!landed) return;
    const selector = `[data-${landed.area ? "area" : "widget"}-id="${CSS.escape(landed.id)}"]`;
    const target =
      gridRef.current?.querySelector<HTMLElement>(selector) ??
      trayRef.current?.querySelector<HTMLElement>(selector);
    if (target) {
      const folded = target.closest("details");
      if (folded) folded.open = true;
      // A section may be taller than the screen: its title is.
      bringIntoSight(target.querySelector<HTMLElement>("[data-area-header]") ?? target, true);
      if (!landed.stepped || !document.activeElement?.closest("[data-history]")) target.focus({ preventScroll: true });
    }
    const timer = window.setTimeout(() => setLanded(null), 1600);
    return () => window.clearTimeout(timer);
  }, [landed]);
  // A card picked low on a phone's screen would be behind its own controls,
  // which dock there (#1312). Only one just picked: leaving a card out of
  // several stays where it is.
  const pickedBefore = useRef(selection);
  useEffect(() => {
    const before = pickedBefore.current;
    pickedBefore.current = selection;
    if (!editing || isLarge || !selectedId || before.includes(selectedId)) return;
    const card = gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(selectedId)}"]`);
    if (card) bringIntoSight(card, true);
  }, [editing, isLarge, selection, selectedId]);
  // A copy just made (#830) lands as a shown one does.
  const copyDrawn = copied !== null && data.instances[copied] !== undefined;
  useEffect(() => {
    if (!copied || !copyDrawn) return;
    landingSeq.current += 1;
    setLanded({ id: copied, seq: landingSeq.current });
    setCopied(null);
  }, [copied, copyDrawn]);

  // A widget not on the live page, in the tray. One that's only on another
  // board says which (#1182): "Hidden" read as hidden here.
  const hasLanded = (id: string, area = false) => landed?.id === id && !!landed.area === area;
  const isHeld = (id: string, kind: CardDrag["kind"] = "card") => cardDrag?.kind === kind && cardDrag.id === id;
  const anyHidden = (area: string) => cards.some((w) => w.area === area && w.hidden);
  const trayArea = (id: string) => (
    <div
      key={id}
      data-area-id={id}
      role="group"
      aria-label={`${titleOf(id)}, ${anyHidden(id) ? "hidden section" : "section with nothing to show"}`}
      tabIndex={-1}
      className={`flex w-full flex-col gap-2 rounded-xl border p-2.5 outline-none transition-colors ${hasLanded(id, true) ? "border-violet-400 ring-2 ring-violet-400/60" : "border-fg/15"}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-60">
        <span className="min-w-0 text-sm font-medium text-ink-80 [overflow-wrap:anywhere]">{titleOf(id)}</span>
        <span className="rounded bg-fg/10 px-1.5 py-0.5 text-[10px] text-ink-60">Section</span>
        <span className="ml-auto flex flex-wrap gap-1">
          {!phoneView && (
            <button type="button" onClick={() => ungroup(id)} aria-label={`Ungroup ${titleOf(id)}`} title={`Take ${titleOf(id)} apart: its cards stay, in their order`} className={buttonClasses("ghost", "sm")}>
              Ungroup
            </button>
          )}
          {anyHidden(id) && (
            <button type="button" onClick={() => showOrHideArea(id, false)} aria-label={`Show ${titleOf(id)} and its cards`} className={buttonClasses("ghost", "sm")}>
              Show section
            </button>
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-start gap-2">{trayCells.filter(({ widget }) => widget.area === id).map(trayEntry)}</div>
    </div>
  );
  function trayEntry({ widget, node }: (typeof cells)[number]) {
    const label = labelFor(widget);
    // A hidden widget with content can be dragged onto the page.
    const draggable = widget.hidden && node !== null;
    return (
      <div
        key={widget.id}
        data-widget-id={widget.id}
        tabIndex={-1}
        onPointerDown={draggable ? (e) => pointer.begin(e, widget.id, null, null, { home: phoneView ? (widget.area ?? null) : null }) : undefined}
        onContextMenu={draggable ? (e) => e.preventDefault() : undefined}
        className={`flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-fg/5 px-2.5 py-1.5 text-xs text-ink-60 outline-none transition-colors select-none sm:max-w-md ${
          // The one whose settings are open too, as on the board (#1491).
          hasLanded(widget.id) || panelId === widget.id ? "border-violet-400 ring-2 ring-violet-400/60" : "border-fg/10"
        } ${draggable ? "cursor-grab" : ""} ${isHeld(widget.id) ? "opacity-40" : ""}`}
      >
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{label}</span>
          {/* Two tiles of one service, told apart as Boards & widgets does. */}
          {forWhom(data.instances[widget.id], reach?.[widget.id]) && <span>{forWhom(data.instances[widget.id], reach?.[widget.id])}</span>}
        <span className="rounded bg-fg/10 px-1.5 py-0.5 text-[10px] text-ink-60">
          {/* Theirs alone: someone with pins has it on the page (#1250). */}
          {!widget.hidden ? (widget.type === "favorites" ? "Empty for you" : "Empty") : widget.area && !trayAreas.includes(widget.area) ? `Hidden in ${titleOf(widget.area)}` : phoneView ? "Wide screens only" : (elsewhere[widget.id]?.length ?? 0) > 0 ? `On ${elsewhere[widget.id].join(", ")}` : "Hidden"}
        </span>
        <span className="ml-auto flex gap-1">
          <button
            type="button"
            onClick={() => configure(widget.id)}
            aria-label={`Configure ${label}`}
            className={buttonClasses("ghost", "sm")}
          >
            Configure
          </button>
          <button
            type="button"
            onClick={() => showOrHide(widget.id)}
            aria-label={`${widget.hidden ? "Show" : "Hide"} ${label}`}
            className={buttonClasses("ghost", "sm")}
          >
            {widget.hidden ? "Show" : "Hide"}
          </button>
        </span>
        {/* An empty widget that's set to show appears once it has
            content; say so, and what would give it some. Wraps
            rather than truncating, so the hint stays readable. */}
        {!widget.hidden && (
          <span className="basis-full text-ink-55">
            {widget.type === "favorites" ? "" : "Shown when it has content. "}{emptyReason(widget)}
          </span>
        )}
      </div>
    );
  }
  // The sections with none of their cards on show (#829), which come back
  // whole; their cards are listed with them. A phone's are the ones it leaves
  // out.
  const trayAreas = (layout.areas ?? []).map((a) => a.id).filter((id) => !flow.some((i) => i.area === id) && trayCells.some(({ widget }) => widget.area === id && (widget.hidden || !phoneView)));
  const inTrayArea = (w: LayoutWidget) => w.area !== undefined && trayAreas.includes(w.area);
  // One of a section of this board's is this board's, whatever others show it.
  const isElsewhere = (w: LayoutWidget) => !phoneView && w.hidden && !w.area && (elsewhere[w.id]?.length ?? 0) > 0;
  // A phone's tray is what it leaves out. A card with nothing to show, which
  // no screen has, is under the wide screen's words for it.
  const trayHere = trayCells.filter(({ widget }) => !inTrayArea(widget) && (phoneView ? widget.hidden : !isElsewhere(widget)));
  const trayEmpty = phoneView ? trayCells.filter(({ widget }) => !widget.hidden && !inTrayArea(widget)) : [];
  const offBoard = phoneView ? layout.sections.filter((w) => w.hidden).length : 0;
  const trayElsewhere = trayCells.filter(({ widget }) => isElsewhere(widget));

  // The ways into a section and out of it (#829), for a card's menu, or for
  // several selected. A phone's view doesn't say what a section holds, so
  // it only has the way to a new one.
  const sectionMenu = (widget: LayoutWidget) => {
    if (isSelected(widget) && selectedId !== widget.id) return undefined;
    const ids = together(widget) > 1 ? selectedLive.map((w) => w.id) : [widget.id];
    const areas = layout.areas ?? [];
    const allIn = (area: string | null) => cards.every((w) => !ids.includes(w.id) || (w.area ?? null) === area);
    return (
      <div role="group" aria-label="Section" className="flex flex-col gap-1.5">
        <span className="text-[10px] tracking-wide text-ink-60 section-label">Section</span>
        {phoneView && <p className="text-xs text-ink-70">Sections are the same on every screen. Making one takes you to Wide screen.</p>}
        <div className="flex flex-wrap gap-1.5">
          {(phoneView ? [] : [{ id: null, title: "None" }, ...areas]).map((a) => (
            <button key={a.id} type="button" aria-pressed={allIn(a.id)} onClick={() => sendTo(ids, a.id)} className={`max-w-full truncate aria-pressed:bg-fg/10 aria-pressed:text-fg ${toolBtn}`}>
              {a.title}
            </button>
          ))}
          {areas.length < MAX_AREAS && (
            <button type="button" onClick={() => groupCards(ids)} title={`Put ${ids.length > 1 ? "them" : "it"} under a title of ${ids.length > 1 ? "their" : "its"} own, to move, hide and fold as one`} className={toolBtn}>
              New section
            </button>
          )}
        </div>
      </div>
    );
  };

  // Favorites with none pinned: a row on a phone, saying how to pin some, and
  // nothing on a larger screen, but for the strip that hides it.
  const noPins = (widget: LayoutWidget) => !editing && widget.type === "favorites" && favoriteApps.length === 0 && !renderContext.viewAs;
  const onlyOnPhones = (widget: LayoutWidget) => noPins(widget) && !(customizing && cardHideable(widget.type, ownHome));
  // How wide each is on a tablet held upright (#1173), by its place in the
  // order that has: a phone's own, less what a phone leaves out.
  const tablet = new Map<string, ReturnType<typeof tabletPlaces>[number]>();
  {
    const there = displayFlow
      .map((i) => ({ ...i, cards: i.cards.map((c) => c.widget).filter((w) => !onlyOnPhones(w) && (editing || !onPhone.get(w.id)?.hidden)) }))
      .filter((i) => i.cards.length > 0);
    tabletPlaces(there.map(spanOf)).forEach((place, i) => there[i].area === null && tablet.set(there[i].cards[0].id, place));
    for (const { area, cards } of there) if (area !== null) tabletPlaces(cards).forEach((place, i) => tablet.set(cards[i].id, place));
  }
  // One card, on the page or in the editor, one of `count`: the board's, or
  // its section's. `gone`: held over somewhere else, where it's drawn too.
  const drawCell = ({ widget, node }: (typeof cells)[number], at: number, count: number, gone = false) => {
    // Favorites with none pinned shows nothing on a larger screen, so a
    // height or space set for the pins isn't kept for it (#1206): it
    // was a gap for everyone without any.
    const none = noPins(widget);
    const onTablet = tablet.get(widget.id) ?? { span: 2, fill: false };
    const cellClass = `${phoneView ? "" : `${COL_SPAN[widget.span]} ${halfBoard(widget.span)} ${TABLET_SPAN[onTablet.span]}`} ${widgetDef(widget.type).align ?? ""}${own && !editing ? ` lg:order-(--wide-order) ${onPhone.get(widget.id)?.hidden ? "max-lg:hidden" : "max-lg:order-(--phone-order)"}` : ""}`;
    // An explicit height sizes the cell exactly (widgets/sizing.ts, #353):
    // the content widgets keep their heading and scroll the rest, the
    // others center their content in it.
    const { className: heightClass, style: heightStyle, clip, scrolls } = cellSizing(none ? { type: widget.type } : widget, data.instances[widget.id], phoneView);
    // With the classes of its own look, if it has one (#831).
    const cardClass = `${heightClass} ${lookOf(widget)}`.trim();
    // Its place among the cards on each width, where a phone has an order
    // of its own (#828).
    const place = own && !editing ? ({ "--wide-order": liveIds.indexOf(widget.id), "--phone-order": onPhone.get(widget.id)?.at } as React.CSSProperties) : undefined;
    // A centred widget's content sits in a clip box that stands off the
    // cell (#354); a scrolling one's cell watches its box for keyboard
    // reach (#355).
    const content = clip ? <div className="widget-clip">{node}</div> : node;
    if (!editing) {
      const Cell = scrolls ? SizedCell : "div";
      const around = none ? undefined : widget.space;
      const space = {
        "data-space-top": around?.top || undefined,
        "data-space-right": around?.right || undefined,
        "data-space-bottom": around?.bottom || undefined,
        "data-space-left": around?.left || undefined,
        "data-fill": onTablet.fill || undefined,
      };
      // Customizing a home board (#716): the card under a strip with
      // its Hide or Show, the pair one cell of the grid; faded while
      // hidden, as a hidden app is.
      if (customizing && cardHideable(widget.type, ownHome)) {
        return (
          <div key={widget.id} className={`${cellClass} flex flex-col gap-2`} style={place} {...space} suppressHydrationWarning>
            <CardHide id={widget.id} name={labelFor(widget)} />
            {/* Hidden, only its Show is a stop for Tab (#1215). */}
            <Cell className={`${cardClass} ${cardHidden(widget) ? "opacity-50" : ""}`} style={heightStyle} inert={cardHidden(widget)}>
              {content}
              {/* As a phone's row says it: the strip stood over nothing
                  here (#1392). */}
              {none && <p className="on-page text-sm text-ink-60 on-phone:hidden">No favorites pinned. Press the star on an app.</p>}
            </Cell>
          </div>
        );
      }
      return (
        // Its span and margins may come from the grid's first layout,
        // before React (#957): their style isn't React's to compare.
        <Cell key={widget.id} className={`${cellClass} ${cardClass}`} style={place ? { ...place, ...heightStyle } : heightStyle} {...space} suppressHydrationWarning>
          {content}
        </Cell>
      );
    }
    return (
      <WidgetFrame
        key={widget.id}
        widget={widget}
        label={labelFor(widget)}
        index={at}
        count={count}
        cellClass={cellClass}
        node={node}
        effectiveCards={
          CARD_WIDGET_TYPES.includes(widget.type)
            ? cardsFor(widget)
            : undefined
        }
        titled={hasHeading(widget.type, data.instances[widget.id], widget.span)}
        sizedOnPhones={sizedOnPhones(widget.type, data.instances[widget.id], widget.span)}
        onPhone={phoneView}
        offPhone={!phoneView && onPhone.get(widget.id)?.hidden}
        kept={keptOf(widget)}
        yours={
          widget.type === "favorites" ? (
            <>
              <span>
                These are your pins; everyone has their own.{" "}
                {phoneView ? "Someone with none has this row too, saying how to pin some." : "For someone with none, only a phone has this row, and the cards below can move to other columns."}
              </span>
              {/* On a phone the Board menu, just below, has it. */}
              {openToVisitors && (
                <span className="max-lg:hidden">
                  <ViewAsVisitor boardId={boardId} save={saveStatus} leaveFor={leaveFor} onLeave={leave} />
                </span>
              )}
            </>
          ) : undefined
        }
        previewStyle={heightStyle}
        previewClass={cardClass}
        previewClip={!!clip}
        fills={onTablet.fill}
        onMove={(from, to) => moveCard(widget, from, to)}
        onMoveTo={(end) => moveToEnd(widget, end)}
        onSpan={setWidgetSpan}
        onCards={setWidgetCards}
        onHeight={setWidgetHeight}
        onSpace={setWidgetSpace}
        onToggleHidden={showOrHide}
        onToggleLabel={toggleWidgetLabel}
        onConfigure={configure}
        landed={hasLanded(widget.id)}
        selected={isSelected(widget)}
        together={together(widget)}
        lead={selectedId === widget.id}
        adding={adding}
        onAdding={startAdding}
        mixed={selection.length > 1 ? mixed : undefined}
        onStep={(kind, dir) => stepSelected(kind, dir, heightOf)}
        copying={copying}
        onSelect={selectCard}
        onDuplicate={(id) => void duplicate(id)}
        cantCopy={(together(widget) > 1 ? selectedLive : [widget]).map((w) => full?.[w.type]).find(Boolean)}
        problem={copyError?.id === widget.id ? copyError.why : undefined}
        onAnnounce={announce}
        onGrab={(e) => pointer.begin(e, widget.id, liveIds.indexOf(widget.id), null, { home: widget.area ?? null })}
        clickEndsDrag={pointer.clickEndsDrag}
        placeholder={isHeld(widget.id)}
        moving={cardDrag !== null}
        leaving={leaving && isHeld(widget.id)}
        away={gone}
        sections={gone ? undefined : sectionMenu(widget)}
      />
    );
  };
  // Where a phone with its own order (#828) has something; before the rest
  // when it leaves it out.
  const placeOnPhone = (item: FlowItem<(typeof cells)[number]>) =>
    Math.max(...item.cards.map(({ widget }) => (onPhone.get(widget.id)?.hidden ? -1 : (onPhone.get(widget.id)?.at ?? -1))));
  // What a section has in it, said while it's closed: "2 cards" could stand
  // for thirteen apps (#1325).
  const whatIsIn = (list: LayoutWidget[]): SectionHolds => {
    const shown = appsOn(list, data.instances, apps).filter((a) => !hiddenApps.has(a.id));
    const inside = shown.length;
    const others = list.filter((w) => inside === 0 || w.type !== "apps").length;
    const pinned = list.some((w) => w.type === "favorites") ? favoriteApps : [];
    return {
      words: [inside > 0 && (inside === 1 ? "1 app" : `${inside} apps`), others > 0 && (others === 1 ? "1 card" : `${others} cards`)].filter(Boolean).join(", "),
      apps: [...shown, ...pinned].map((a) => a.id),
      // Which ones they are only where all of them were counted: a favorite
      // may be from outside it, and "1 app · 3 down" isn't so.
      counted: inside > 0 && pinned.every((p) => shown.some((a) => a.id === p.id)),
    };
  };
  const drawSection = (item: FlowItem<(typeof cells)[number]>, at: number) => {
    const area = areaOf.get(item.area!)!;
    // One list, so React keeps the frame of a card held over somewhere else,
    // which has the finger's press.
    const inside = item.cards.map((c, i) => drawCell(c, i, item.cards.length));
    if (away && cardDrag?.home === area.id) inside.push(drawCell(away, item.cards.length, item.cards.length, true));
    // A phone with its own order has the section where its first card is, and
    // not at all when it leaves every card of it out (#828).
    const there = item.cards.map(({ widget }) => onPhone.get(widget.id)).filter((p) => p !== undefined);
    const onIt = there.filter((p) => !p.hidden);
    const cellClass = `${phoneView ? "" : `${COL_SPAN[GRID_COLUMNS]} ${TABLET_SPAN[2]}`}${own && !editing ? ` lg:order-(--wide-order) ${onIt.length === 0 ? "max-lg:hidden" : "max-lg:order-(--phone-order)"}` : ""}`;
    if (editing)
      return (
        <AreaFrame
          // A section may have the id of a card.
          key={`area ${area.id}`}
          area={area}
          index={at}
          count={displayFlow.length}
          cards={item.cards.length}
          cellClass={cellClass}
          onPhone={phoneView}
          naming={naming === area.id}
          onNamed={named}
          onTitle={(title) => {
            announce(`Section named ${title}`);
            editArea(area.id, (x) => ({ ...x, title }));
          }}
          onMove={(from, to) => stepArea(area.id, from, to)}
          onCollapsed={(on) => {
            announce(`${area.title} starts ${on ? "closed" : "open"}`);
            // Here too, where it may have been opened or folded before.
            setFold(foldKey(boardId, area.id), null);
            editArea(area.id, ({ id, title }) => (on ? { id, title, collapsed: true } : { id, title }));
          }}
          onHide={() => showOrHideArea(area.id, true)}
          onUngroup={() => ungroup(area.id)}
          onWide={() => {
            announce("Arranging the wide screen");
            setDevice("wide");
            landingSeq.current += 1;
            setLanded({ id: area.id, area: true, seq: landingSeq.current });
          }}
          onGrab={(e, frame) => pointer.begin(e, area.id, liveWidgets.findIndex((w) => w.area === area.id), frame, { kind: "area" })}
          landed={hasLanded(area.id, true)}
          placeholder={isHeld(area.id, "area")}
          leaving={leaving && isHeld(area.id, "area")}
          over={cardDrag?.kind === "card" && cardDrag.to !== null && cardDrag.area === area.id && cardDrag.home !== area.id}
        >
          {inside}
        </AreaFrame>
      );
    const held = heldOpen(area.id);
    const open = held || isOpen(area);
    const place = own ? ({ "--wide-order": liveIds.indexOf(item.cards[0].widget.id), "--phone-order": Math.min(...there.map((p) => p.at)) } as React.CSSProperties) : undefined;
    return (
      <BoardSection
        key={`area ${area.id}`}
        area={area}
        fold={foldKey(boardId, area.id)}
        open={open}
        onToggle={held ? undefined : () => setFold(foldKey(boardId, area.id), !open)}
        holds={whatIsIn(item.cards.map(({ widget }) => widget).filter((w) => !own || isLarge || !onPhone.get(w.id)?.hidden))}
        lastWide={displayFlow.slice(at + 1).every((i) => i.cards.every(({ widget }) => onlyOnPhones(widget)))}
        lastSmall={own ? displayFlow.every((i) => i === item || placeOnPhone(i) < placeOnPhone(item)) : at === displayFlow.length - 1}
        className={`${cellClass} ${item.cards.every(({ widget }) => onlyOnPhones(widget)) ? "off-phone:hidden" : ""}`}
        style={place}
      >
        {inside}
      </BoardSection>
    );
  };

  const drawn = displayFlow.map((item, at) => (item.area === null ? drawCell(item.cards[0], at, displayFlow.length) : drawSection(item, at)));
  if (away && cardDrag?.home === null) drawn.push(drawCell(away, displayFlow.length, displayFlow.length, true));
  // What the cards are drawn in: a drag's preview changes only this, and the
  // first pin only how wide a tablet's cards are.
  const drawnSignature = `${gridSignature}|${displayFlow.map((i) => `${i.area ?? ""}:${i.cards.map(({ widget: { id } }) => `${id}${tablet.get(id)?.span ?? ""}${tablet.get(id)?.fill ? "+" : ""}`).join(",")}`).join(";")}`;
  // Vertical layout (row-gap, each cell's place, row-span and margins) is
  // driven by useGridLayout, not this class — the gap-y here is only a
  // pre-hydration fallback. Cards keep the order they're in while still
  // packing up their columns, so the arrangement is deterministic, and the
  // editor's the same as the page's.
  const grid = (
    <div
      ref={gridRef}
      // The grid's first layout sets its rows before React (#957).
      suppressHydrationWarning
      data-phone-view={phoneView || undefined}
      // Whether a first pin puts a card on it (#1362).
      data-board-cards={layout.sections.some((w) => w.type === "favorites" && !w.hidden) ? "favorites" : ""}
      // With no card in it, or none on a phone, it's no row of the page: what
      // says so stood twice the page's gap under the board's name (#1477).
      // Not in the editor, where a card can be dropped on it.
      className={`grid grid-cols-1 gap-x-8 gap-y-8 ${phoneView ? "" : "md:max-lg:grid-cols-2 lg:grid-cols-24 md:items-start"} ${editing ? "" : `empty:hidden ${noneOnPhone ? "max-lg:hidden" : ""}`}`}
      // How far a sized cell may let its cards' shadows (and a cut-off row's
      // fade) reach past its edge: the row gap, capped (#353).
      // And how far it's slid aside for a card's settings (keepBeside).
      style={{ "--cell-bleed": cellBleed(layout.gap), marginInline: "calc(-1 * var(--board-shift, 0px)) var(--board-shift, 0px)" } as React.CSSProperties}
    >
      <PackFirst grid={gridRef} gap={layout.gap} drawn={drawnSignature} linear={phoneView} />
      {drawn}
    </div>
  );

  const heldTogether = draggedCell && together(draggedCell.widget) > 1 ? "them" : "it";
  const tray = (
    <div
      ref={trayRef}
      className={`rounded-2xl border border-dashed p-4 transition-colors ${
        cardDrag?.overTray && cardDrag.from !== null ? "border-violet-400 bg-violet-400/10" : "border-fg/15"
      }`}
    >
      <p className="text-xs font-medium text-ink-70">
        {cardDrag && cardDrag.from !== null ? `Drop here to ${phoneView ? `leave ${heldTogether} out on phones` : `hide ${heldTogether}`}` : phoneView ? "Not on phones and upright tablets" : "Not on the live page"}
      </p>
      <p className="mt-0.5 max-w-prose text-xs text-ink-55">
        {phoneView ? (
          trayHere.length + trayAreas.length === 0 ? (
            "Hide a card, or drag it here, and phones and most upright tablets leave it out. A wide screen still has it."
          ) : (
            "Phones and most upright tablets leave these out; a wide screen still has them. Show one, or drag it into place."
          )
        ) : (
          trayHere.length + trayAreas.length === 0 ? (
            "What you hide on this board goes here, to show again."
          ) : (
            "The page leaves these out: the hidden ones by choice, the empty ones until they have something to show. Show a hidden one, or drag it into place."
          )
        )}
      </p>
      {trayAreas.length + trayHere.length > 0 && (
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {trayAreas.map(trayArea)}
          {trayHere.map(trayEntry)}
        </div>
      )}
      {trayEmpty.length > 0 && (
        <>
          <p className="mt-4 text-xs font-medium text-ink-70">Not on the live page</p>
          <p className="mt-0.5 max-w-prose text-xs text-ink-55">On every screen once there&apos;s something to show.</p>
          <div className="mt-3 flex flex-wrap items-start gap-2">{trayEmpty.map(trayEntry)}</div>
        </>
      )}
      {offBoard > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-xs text-ink-60">{offBoard === 1 ? "1 card isn’t" : `${offBoard} cards aren’t`} on this board on any screen.</p>
          <button
            type="button"
            onClick={() => {
              announce("Arranging the wide screen");
              flushSync(() => setDevice("wide"));
              // The first of them, or what they're folded under.
              trayRef.current?.querySelector<HTMLElement>("[data-widget-id], summary")?.focus();
            }}
            className={buttonClasses("ghost", "sm")}
          >
            Show {offBoard === 1 ? "it" : "them"} under Wide screen
          </button>
        </div>
      )}
      {trayElsewhere.length > 0 && (
        <details className="mt-3" open={othersOpen} onToggle={(e) => setOthersOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-xs text-ink-70 hover:text-fg pointer-coarse:py-3">
            {trayElsewhere.length === 1 ? "1 widget on another board" : `${trayElsewhere.length} widgets on your other boards`}
          </summary>
          <div className="mt-2 flex flex-wrap items-start gap-2">{trayElsewhere.map(trayEntry)}</div>
        </details>
      )}
    </div>
  );

  return (
    <UndoGestureContext.Provider value={gesture}>
    <AppServices.Provider value={data.appFigures}>
      {/* The cards' content is inert while editing (#313), the greeting's
          heading with it, so the editor names the page itself: under the
          board's own name, where the page is headed with it (#1392). */}
      {editing && <EditorHeading className="sr-only">Editing the layout</EditorHeading>}
      {!editing && (
        <CustomizeBanner
          apps={renderContext.hasApps}
          cards={liveWidgets.some((w) => cardHideable(w.type, ownHome))}
          pins={favoriteApps.length > 0 && liveWidgets.some((w) => w.type === "favorites")}
          home={ownHome || homeIsMine}
          boardName={boardName}
          who={who}
          onMyBoard={boardId === MY_BOARD_ID}
          onSay={say}
        />
      )}
      {/* Customize at For everyone (#1389): its switch, then the board's
          name, where the board's own layout begins, under the site bar,
          which the editor shows as locked (#640). */}
      {editing && (
        <div className="relative -mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
          <CustomizeSwitch who={who} />
          {/* One line, a long name cut to keep the rule through it on a
              tablet: the page is headed with it whole. What it says beside
              it takes a second line first: with large text, "Home" was cut
              to nothing (#1481). */}
          <span className="max-w-full truncate rounded-full border border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)] bg-[var(--background)] px-2.5 py-0.5 text-xs text-ink-80 md:min-w-0">
            <span className="sr-only">Board: </span>
            {boardName || "this board"}
          </span>
          <span className="rounded text-xs text-ink-70 md:min-w-32 md:shrink-[1000] md:bg-[var(--background)] md:px-1.5">{forWhomLine(who ?? { level: "everyone", named: 0 })}</span>
          <span aria-hidden className="absolute inset-x-0 top-1/2 -z-[1] hidden border-t border-dashed border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)] md:block" />
        </div>
      )}
      {/* The editor's bar comes after every card and every widget not on
          the page, 39 Tab presses on the sample home: the first stop after
          the switch, where the keyboard is as it opens, skips to it
          (#1213, #1389). */}
      {editing && (
        <button
          type="button"
          onClick={() => document.querySelector<HTMLElement>("[data-editor-tools]")?.focus()}
          className="sr-only rounded text-sm text-ink-70 underline underline-offset-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-4 focus:z-50 focus:bg-[var(--background)] focus:px-3 focus:py-2"
        >
          Skip to the editor&apos;s tools
        </button>
      )}
      {/* Which screen is being arranged (#828). */}
      {editing && (
        <div data-editor-keep data-editor-device className="-mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Over the page's own colour, as the switch above it is (#1392). */}
          <div className="rounded-lg bg-[var(--background)]">
            <ChipGroup
              label="Screen to arrange"
              size="md"
              fit
              options={DEVICES}
              value={device}
              onChange={(next) => {
                if (next === device) return;
                setAdding(false);
                setDevice(next);
                announce(next === "phone" ? "Arranging the phone view" : "Arranging the wide screen");
              }}
            />
          </div>
          <p className="max-w-prose min-w-0 text-sm text-ink-70">
            {phoneView
              ? own
                ? "Phones and most upright tablets have their own order here. A tablet shows it in two columns."
                : "Phones and most upright tablets follow the wide screen. Move or hide a card here to give them their own order."
              : own
                ? "Phones and most upright tablets have their own order, so moving a card here doesn’t move it there."
                : isLarge
                  ? "Phones and most upright tablets follow this order until you give them their own."
                  : "Moving a card here moves it on every screen. Pick Phone to move it on phones and most upright tablets only."}
            {!phoneView && !isLarge && " Set widths on a larger screen."}
          </p>
          {phoneView && own && (
            <button
              type="button"
              onClick={(e) => {
                const chips = e.currentTarget.parentElement;
                announce("Phones follow the wide screen again");
                flushSync(resetPhone);
                // The button goes with it: the keyboard's left on the screen picked.
                chips?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
              }}
              className={buttonClasses("ghost", "sm")}
            >
              Reset phone layout
            </button>
          )}
        </div>
      )}
      {/* Over the grid, which one dragged from the tray is let go of on, and
          over the grid's script, which takes what follows it for the grid. */}
      {editing && !phoneView && displayCells.length === 0 && (
        <EmptyEditor title={waits || `Nothing on ${boardName || "this board"} yet`}>
          {waits ? "The list below says for what." : trayCells.length > 0 ? "Add a widget, or show one from the list below." : "Add a widget to start."}
        </EmptyEditor>
      )}
      {/* The grid's first layout, as its cards arrive, so they're painted
          where they'll stay rather than in source order until this has loaded
          (#957). Before the grid, which can be painted with only some of them
          in (#1311), and told once they all are. They run only from the
          server's page: React doesn't run a script it renders, so a later
          render is inert. */}
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: prepackScript(layout.gap, !kiosk && (layout.areas?.length ?? 0) > 0 ? FOLDS_KEY : undefined, own ? displayFlow.map((i) => liveIds.indexOf(i.cards[0].widget.id)).sort((a, b) => a - b) : undefined) }} />
      {phoneView ? (
        // A phone, with what it leaves out beside it, in reach however far
        // down the board is scrolled. A card's settings, when they're open,
        // are beside both where there's room (#1313).
        <div data-drag-room className={`flex flex-col gap-12 md:flex-row md:items-start md:gap-6 lg:gap-10 ${panelWidget ? "max-xl:lg:justify-center xl:justify-end xl:pr-[26rem]" : "lg:justify-center"}`}>
          <div data-phone-outline className="md:w-[390px] md:shrink-0 md:rounded-[2.5rem] md:border md:border-fg/20 md:px-6 md:py-8">
            {displayCells.length === 0 &&
              (trayHere.length + trayAreas.length > 0 ? (
                <p className="text-sm text-ink-60">Phones have no cards from this board. Show one, or drag it here.</p>
              ) : (
                <EmptyEditor title={waits || "This board has no cards to show"}>{!waits && "Add a widget, or show one under Wide screen."}</EmptyEditor>
              ))}
            {grid}
          </div>
          {/* A long one scrolls, clear of the editor's bar, which on a tablet
              has the picked card's controls in it. There it takes what's left
              beside the phone: at the end of the page it was out of a drag's
              reach (#1313). */}
          <div className="md:sticky md:top-6 md:max-h-[calc(100dvh-16rem)] md:min-w-0 md:flex-1 md:overflow-y-auto md:overscroll-contain lg:max-h-[calc(100dvh-8rem)] lg:w-80 lg:flex-none">{tray}</div>
        </div>
      ) : (
        grid
      )}
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: PREPACKED_SCRIPT }} />

      {/* A phone with every card left out (#828) was a blank page. */}
      {!editing && noneOnPhone && (
        <p className="text-ink-60 lg:hidden">
          Every card on {boardName || "this board"} is left out on a screen this narrow.
          {canEdit && (
            <>
              {" "}
              <button type="button" onClick={() => choose("everyone")} className="underline underline-offset-2 hover:text-ink-80">
                Customize for everyone
              </button>{" "}
              to show some.
            </>
          )}
        </p>
      )}

      {!editing && <HiddenLine apps={hiddenAppCount} groups={hiddenGroupCount} cards={hiddenCardCount} />}

      {/* Just for me's bar, open, says where its other side is (#1392). */}
      {saysEmpty && (
        <EmptyBoard
          id={boardId}
          name={boardName}
          forOthers={forOthers}
          here={here}
          kiosk={kiosk}
          onlyAdmins={onlyAdmins}
          // Favorites with none pinned aren't one to fill in: every My board
          // starts with them.
          blankCards={waiting.filter((w) => w.type !== "favorites").length}
          onCustomize={canEdit && !customizing ? () => choose("everyone") : undefined}
        />
      )}

      {/* Widgets the live page doesn't render, kept discoverable while editing:
          hidden ones can be shown (then placed in the grid above), empty ones
          say what would give them content. */}
      {editing && !phoneView && trayCells.length > 0 && tray}

      {editing && panelWidget && (
        <ConfirmProvider>
          <WidgetPanel
            // A fresh panel per widget, so another widget's editor never shows
            // under this one's name while it loads.
            key={panelWidget.id}
            id={panelWidget.id}
            label={labelFor(panelWidget)}
            kept={panelWidget.hidden ? null : (keptOf(panelWidget)?.all ?? null)}
            leaveRef={leaveRef}
            onHeld={heldPanel}
            onStay={stay}
            onClose={() => {
              setPanelId(null);
              gridRef.current
                ?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(panelWidget.id)}"]`)
                ?.focus({ preventScroll: true });
            }}
            onSaved={() => {
              setChoosing((c) => c && { ...c, failed: false });
              router.refresh();
            }}
            onSaveFailed={() => setChoosing((c) => c && { ...c, failed: true })}
            heading={
              panelWidget.hidden
                ? undefined
                : {
                    hidden: Boolean(panelWidget.hideLabel),
                    // A phone's view (#828) only says which cards, and in what order.
                    setHidden: phoneView
                      ? undefined
                      : (hidden) => {
                          if (hidden !== Boolean(panelWidget.hideLabel)) toggleWidgetLabel(panelWidget.id);
                        },
                  }
            }
            onLook={(look) => setChoosing({ id: panelWidget.id, look })}
            onRemoved={() => removed(panelWidget)}
            onPhone={phoneView}
          />
        </ConfirmProvider>
      )}

      {cardDrag?.kind === "area" && (
        <DragGhost drag={cardDrag} label={`${titleOf(cardDrag.id)} · ${(flow.find((i) => i.area === cardDrag.id)?.cards.length ?? 0) === 1 ? "1 card" : `${flow.find((i) => i.area === cardDrag.id)?.cards.length ?? 0} cards`}`} />
      )}
      {cardDrag && draggedCell && (
        <DragGhost drag={cardDrag} phoneView={phoneView} label={labelFor(draggedCell.widget)} count={cardDrag.from === null ? 1 : together(draggedCell.widget)} look={lookOf(draggedCell.widget)} node={draggedCell.node} />
      )}

      {/* The apps kept from a visitor are said whatever else is on the board. */}
      {!editing && !hasAnyContent && !forOthers && !saysEmpty && (empty === "signIn" || empty === "members" || !hasCards) && (
        kiosk ? (
          <p className="on-page text-ink-60">{empty === "members" ? `${MEMBERS_APPS}.` : "Nothing here yet."}</p>
        ) : empty === "signIn" ? (
          <EmptyState title="Sign in to see this dashboard's apps" action={<SignInHere here={here} />} />
        ) : empty === "members" ? (
          <EmptyState title={MEMBERS_APPS} />
        ) : (
          <EmptyState
            title="Nothing here yet"
            action={
              empty === "add" ? (
                <Link href="/admin" className={buttonClasses("primary", "sm")}>
                  Add your first app or bookmark
                </Link>
              ) : (
                empty === "visitor" && <SignInHere here={here} />
              )
            }
          >
            {empty === "add" ? null : empty === "visitor" ? "Apps and bookmarks show here once an admin adds them. If that's you, sign in to add the first." : "Apps and bookmarks show here once an admin adds them."}
          </EmptyState>
        )
      )}

      {/* The edit toolbar is a fixed pill at the bottom of the viewport, so it
          floats over whatever sits at the end of the page — most painfully the
          tray, whose "Show" buttons are how a hidden widget (e.g. an RSS card)
          gets placed back. Reserve scroll room below the content while editing
          so the tray always clears the pill. Taller on small screens, where the
          pill wraps to more rows. */}
      {editing && <div aria-hidden className={panelWidget ? "h-40 sm:h-56" : "h-40 sm:h-28"} />}

      {/* What the cards' descriptions point at (#313). */}
      {editing && (
        <div className="sr-only">
          <p id="layout-yours-help">Your own: each person has theirs.</p>
          <p id="layout-card-help">Press Enter to select this widget, Shift with Enter to select it beside others, or Escape to leave the editor.</p>
          <p id="layout-selected-help">
            Selected. Arrow keys move it, Shift with the arrow keys resizes it,
            and Escape deselects it, with any others selected. Its controls follow, after a button that skips them.
          </p>
          <p id="layout-selected-height-help">Selected. Arrow keys move it, Shift with the up and down arrow keys sets its height, and Escape deselects it. Its controls are in the editor&apos;s bar.</p>
          <p id="layout-selected-sizeless-help">Selected. Arrow keys move it, and Escape deselects it. {isLarge ? "Its controls follow, after a button that skips them." : "Its controls are in the editor’s bar."}</p>
        </div>
      )}
      {/* The editor's live region (#313), there after it closes too, to say
          it has (#796). */}
      <div className="sr-only">
        <p aria-live="polite" key={announcement.n}>
          {announcement.text}
        </p>
      </div>

      {editing && (
        <ConfirmProvider>
          <EditToolbar
            words={words?.text}
            status={saveStatus}
            error={saveError}
            retry={failing ? saveNow : null}
            elsewhere={
              newer
                ? {
                    onNewer: () => {
                      announce("The newer board is here. Undo brings your change back");
                      takeNewer();
                    },
                    onMine: () => {
                      announce("Your change is kept");
                      keepMine();
                    },
                  }
                : null
            }
            unsaved={
              unsaved
                ? { onStay: stay, onLeave: leaveUnsaved }
                : null
            }
            scale={layout.scale}
            onScale={setScale}
            gap={layout.gap}
            onGap={setGap}
            topGap={layout.topGap}
            onTopGap={setTopGap}
            canUndo={canUndo}
            onUndo={undoLast}
            canRedo={canRedo}
            onRedo={redoLast}
            canRevert={canRevert}
            onRevert={() => {
              show("The layout is as it was when you started editing");
              revertLayout();
            }}
            onPhone={phoneView}
            onReset={() => {
              show(isHome ? "The layout is back to its defaults" : "The board is cleared. Its cards are in the tray");
              resetLayout();
            }}
            resetsToEmpty={!isHome}
            phoneToo={own}
            sectionsToo={(layout.areas ?? []).length > 0}
            onDone={doneEditing}
            leading={
              <>
                {boards.length > 0 && <BoardsMenu boards={boards} currentId={boardId} packs={packs} save={saveStatus} onLeave={leave} onSwitch={switchBoard} leaveFor={leaveFor} mediaPage={!notOffered?.includes("mediaAdded")} templates={templates} own={layout.sections.filter((w) => !w.hidden && !elsewhere[w.id]).map((w) => w.id)} />}
                <WidgetPalette onAdd={addWidget} full={full} notOffered={notOffered} className="shrink-0" />
              </>
            }
          />
        </ConfirmProvider>
      )}
    </AppServices.Provider>
    </UndoGestureContext.Provider>
  );
}
