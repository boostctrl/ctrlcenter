"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useFavorites, useMyDashboard } from "./PrefsProvider";
import { boardApps, type AppItem } from "@/lib/schema";
import {
  DEFAULT_UI_SCALE,
  DEFAULT_GRID_GAP,
  DEFAULT_TOP_GAP,
  CARD_WIDGET_TYPES,
  WIDGET_LABELS,
  fillSpan,
  type LayoutWidget,
  type WidgetType,
} from "@/lib/layout";
import { useEditMode } from "./EditMode";
import { livePace, useLiveTiles } from "./useLiveTiles";
import { describeChange } from "./layoutChange";
import { focusSiteMenu, handFocus } from "./handFocus";
import { CardHide, CustomizeBanner, HiddenLine, appsOn, cardHideable, hiddenAppsOn, hiddenCardsOn, hiddenGroupsOn, useCustomize } from "./Customize";
import { ConfirmProvider } from "./admin/Confirm";
import { reorder } from "./admin/useReorder";
import { WidgetFrame, EditToolbar } from "./LayoutEditor";
import { DragGhost } from "./DragGhost";
import { usePointerReorder } from "./usePointerReorder";
import WidgetPalette from "./WidgetPalette";
import BoardsMenu, { type EditorBoard, type PackChoice } from "./BoardsMenu";
import ViewAsVisitor from "./ViewAsVisitor";
import { useViewingAs } from "./SiteHref";
import { VISITOR_ID } from "@/lib/what-they-see";
import { createWidget, deleteWidget, duplicateWidget } from "./admin/settingsApi";
import { forWhom } from "./admin/boards/boardView";
import { gatherAt, stepTogether } from "./moveTogether";

// The widget settings panel (#303) loads only when the admin opens it, so
// visitors never download the editors.
const WidgetPanel = dynamic(() => import("./WidgetPanel"), { ssr: false });
import { useGridLayout } from "./useGridLayout";
import { prepackScript } from "./packGrid";
import { useAnnouncer } from "./useAnnouncer";
import { useLayoutEditor } from "./useLayoutEditor";
import { UndoGestureContext } from "./useUndoHistory";
import { emptyReason as widgetEmptyReason, widgetDef } from "@/lib/widgets/defs";
import type { HomeData } from "@/lib/widgets/data";
import { WIDGET_RENDERERS, cardsFor, type WidgetRenderContext } from "./widgets/registry";
import { cellBleed, cellSizing, hasHeading, sizedOnPhones } from "./widgets/sizing";
import SizedCell from "./widgets/SizedCell";
import type { EmptyNote, ForOthers } from "@/lib/visibility";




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



// Sign in, coming back to this board. Under View as a visitor (#1206) it's
// only the word: the admin is signed in, and it led out of there.
function SignInHere({ here, className }: { here: string; className: string }) {
  if (useViewingAs() !== null) return <>Sign in</>;
  return (
    <Link href={`/login?next=${encodeURIComponent(here)}`} className={className}>
      Sign in
    </Link>
  );
}

const NOWHERE: Record<string, string[]> = {};

export default function Dashboard({
  boardId,
  isHome,
  ownHome = false,
  boardName = "",
  boards = [],
  elsewhere = NOWHERE,
  packs = [],
  full,
  notOffered,
  widgets,
  scale = DEFAULT_UI_SCALE,
  gap = DEFAULT_GRID_GAP,
  topGap = DEFAULT_TOP_GAP,
  data,
  empty = "add",
  forOthers = null,
  here = "/",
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
  // The board's resolved widget arrangement (order + span + hidden).
  widgets: LayoutWidget[];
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
  // This board's address, where Sign in comes back to.
  here?: string;
}) {
  // Search is the site bar's now (#640), not a widget on the board.
  const { apps, bookmarks, statusEnabled, labels } = data;
  const gridRef = useRef<HTMLDivElement>(null);
  // The tray of widgets not on the live page (edit mode), a drop target too.
  const trayRef = useRef<HTMLDivElement>(null);
  const { favorites } = useFavorites();
  const { editing, setEditing, isAdmin: canEdit } = useEditMode();
  const { on: customizing, locked } = useCustomize();
  const viewingAs = useViewingAs();
  const { hiddenApps, hiddenGroups } = useMyDashboard();

  const {
    layout,
    canUndo,
    canRedo,
    undoLast,
    redoLast,
    gesture,
    dragging,
    selectedId,
    selection,
    select,
    toggleSelected,
    doneEditing,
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
    keepSession,
  } = useLayoutEditor({
    boardId,
    isHome,
    initial: { sections: widgets, scale, gap, topGap },
    editing,
    setEditing,
    gridRef,
    // What an Undo or Redo did, said as a move or a resize is (#1209).
    onHistory: (kind, before, after) => {
      hush();
      announce(`${kind === "undo" ? "Undid" : "Redid"}: ${describeChange(before, after, labelFor, (w) => !w.hidden && !emptyIds.has(w.id), selection)}`);
      if (kind === "undo") dropCopies(after);
    },
  });
  // Moving cards by dragging them (#312): nothing changes until the drop.
  const pointer = usePointerReorder({
    enabled: editing,
    gridRef,
    trayRef,
    onMove: (id, from, to) => {
      moveVisible(from, to, true);
      if (!selection.includes(id)) select(id);
    },
    onHide: (id) => showOrHide(id),
    onPlace: (id, to) => placeFromTray(id, to),
    dragging,
  });
  const cardDrag = pointer.drag;
  // Drives the grid's vertical layout: deterministic masonry packing on lg+ (in
  // both the editor and the live page, so the preview matches), single-column
  // flow below lg — honoring the grid gap, per-widget heights and per-side
  // space. The signature (which includes edit mode, since the editor's frames
  // are taller than live cards) re-runs it when any of those change.
  const gridSignature =
    `${layout.gap}|${editing ? 1 : 0}|` +
    layout.sections
      .map((w) => {
        const s = w.space ?? {};
        return `${w.id}:${w.span}:${w.hidden ? 1 : 0}:${w.height ?? ""}:${s.top ?? ""}.${s.right ?? ""}.${s.bottom ?? ""}.${s.left ?? ""}`;
      })
      .join(",");
  useGridLayout(gridRef, layout.gap, gridSignature);


  // An instance's label (its title, else the type's) for the editor frame/tray.
  const labelFor = (widget: LayoutWidget): string =>
    labels[widget.id] ?? WIDGET_LABELS[widget.type];


  // Pinned apps, in pin order, dropping any that no longer exist or are
  // checks alone, on no board (#662), and any this person hid: hiding
  // unpins, but two devices, one pinning offline while the other hid it,
  // could leave one pinned and hidden (#1056), shown here and under Hidden.
  const favoriteApps = useMemo(() => {
    const byId = new Map(boardApps(apps).map((a) => [a.id, a]));
    return favorites
      .map((id) => byId.get(id))
      .filter((a): a is AppItem => a !== undefined && !hiddenApps.has(a.id));
  }, [apps, favorites, hiddenApps]);

  // Whether there's anything configured at all (drives the empty state). A
  // check alone (#662) is nothing to show.
  const hasAnyContent = boardApps(apps).length > 0 || bookmarks.length > 0;

  // Each widget as a node, or null when it has nothing to show right now —
  // see the renderer registry for the contract.
  // On a phone the first apps widget starts unfolded (#642), the first
  // this member hasn't hidden (#643).
  const firstAppsId =
    layout.sections.find((w) => w.type === "apps" && !w.hidden && (customizing || !hiddenGroups.has(w.id)))?.id ?? null;
  const renderContext: WidgetRenderContext = {
    data,
    editing,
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
    viewAs: locked === true && viewingAs !== VISITOR_ID,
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

  // Why a widget's cell is empty right now — shown in its edit-mode placeholder.
  const emptyReason = (id: WidgetType): string =>
    widgetEmptyReason(id, { statusEnabled });

  // Every widget with its rendered node. Only the visible cells — not hidden,
  // with content — enter the grid, in BOTH modes: previously edit mode gave
  // hidden and empty widgets full-size phantom cells, so with anything hidden
  // (a fresh install always has some) the editor's height and row structure
  // stopped matching the live page (#98). They collapse into the tray below
  // the grid instead.
  const cells = layout.sections.map((widget) => ({
    widget,
    node: blockFor(widget),
  }));
  const liveCells = cells.filter(({ widget, node }) => !widget.hidden && node !== null);
  const trayCells = cells.filter(({ widget, node }) => widget.hidden || node === null);
  const liveWidgets = liveCells.map(({ widget }) => widget);
  // Those with nothing to show, which the live page leaves out.
  const emptyIds = new Set(cells.filter(({ node }) => node === null).map(({ widget }) => widget.id));

  // Reorder within the visible flow — MoveButtons and drag both hand in
  // visible indices. Tray widgets keep their slots in the stored order while
  // the visible ones permute through the remaining positions, so a one-step
  // move is always a visible change, never a silent swap with a tray widget.
  // One of several selected takes the others with it (#830).
  const isSelected = (w: LayoutWidget) => selection.includes(w.id);
  const together = (w: LayoutWidget | undefined) => (w && isSelected(w) ? liveWidgets.filter(isSelected).length : 1);
  // `dropped`: let go of there, and so there it goes, not a step along.
  function moveVisible(fromV: number, toV: number, dropped = false) {
    const count = together(liveWidgets[fromV]);
    if (count > 1) {
      const far = dropped || Math.abs(toV - fromV) > 1 && liveWidgets[toV] && !isSelected(liveWidgets[toV]);
      const next = far ? gatherAt(liveWidgets, isSelected, fromV, toV) : stepTogether(liveWidgets, isSelected, toV < fromV ? -1 : 1);
      const at = next.findIndex(isSelected) + 1;
      if (next.every((w, i) => w === liveWidgets[i])) {
        announce(`${count} cards are already at the ${toV < fromV ? "start" : "end"}`);
        return;
      }
      announce(`${count} cards moved to positions ${at} to ${at + count - 1} of ${liveCells.length}`);
      placeVisible(next);
      return;
    }
    if (toV < 0 || toV >= liveCells.length) return;
    announce(`${labelFor(liveWidgets[fromV])} moved to position ${toV + 1} of ${liveCells.length}`);
    placeVisible(reorder(liveWidgets, fromV, toV));
  }
  function placeVisible(nextVisible: LayoutWidget[]) {
    const liveKeys = new Set(liveWidgets.map((w) => w.id));
    let vi = 0;
    mutateSections(
      layout.sections.map((w) =>
        liveKeys.has(w.id) ? nextVisible[vi++] : w
      )
    );
  }

  // Put a tray widget on the page at a visible index (a drag from the tray,
  // #312): shown and placed in one change, so one undo step.
  function placeFromTray(id: string, toV: number) {
    const widget = layout.sections.find((w) => w.id === id);
    if (!widget) return;
    const rest = layout.sections.filter((w) => w.id !== id);
    const anchor = liveWidgets[toV];
    const last = liveWidgets[liveWidgets.length - 1];
    const at = anchor
      ? rest.findIndex((w) => w.id === anchor.id)
      : last
        ? rest.findIndex((w) => w.id === last.id) + 1
        : rest.length;
    rest.splice(at, 0, { ...widget, hidden: false });
    announce(`${labelFor(widget)} placed at position ${toV + 1} of ${liveWidgets.length + 1}`);
    mutateSections(rest);
    select(id);
    landingSeq.current += 1;
    setLanded({ id, seq: landingSeq.current });
  }

  // While a card is dragged the grid shows the result (#312): the order a
  // drop would leave, with the dragged card (or the tray widget on its way
  // in) as an invisible placeholder in its slot.
  let displayCells = liveCells;
  if (cardDrag && cardDrag.to !== null) {
    if (cardDrag.from !== null) {
      displayCells = reorder(liveCells, cardDrag.from, cardDrag.to);
    } else {
      const incoming = cells.find((c) => c.widget.id === cardDrag.id);
      if (incoming?.node)
        displayCells = [
          ...liveCells.slice(0, cardDrag.to),
          { widget: { ...incoming.widget, hidden: false }, node: incoming.node },
          ...liveCells.slice(cardDrag.to),
        ];
    }
  }
  const displayWidgets = displayCells.map(({ widget }) => widget);
  const draggedCell = cardDrag ? cells.find((c) => c.widget.id === cardDrag.id) : undefined;
  // The other cards glide to their new places as the preview changes
  // (FLIP), measured in page coordinates so auto-scroll isn't mistaken for
  // movement.
  const flipRects = useRef(new Map<string, { x: number; y: number }>());
  const flipKey = cardDrag ? `${cardDrag.id}:${cardDrag.to}` : "";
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
    for (const el of grid.querySelectorAll<HTMLElement>(":scope > [data-widget-id]")) {
      const id = el.dataset.widgetId!;
      const r = el.getBoundingClientRect();
      const at = { x: r.left + window.scrollX, y: r.top + window.scrollY };
      next.set(id, at);
      const prev = flipRects.current.get(id);
      if (!animate || reduce || !prev || id === cardDrag?.id) continue;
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

  // The widget settings panel (#303): which widget's content is open beside
  // the page. A save refreshes the page's data so the card shows it.
  const router = useRouter();
  // Its integration tiles and the cards that read something on the server
  // drawn again while it's open (#1171, #822), but not under the admin's
  // editor or while someone is customizing it.
  const redraw = useCallback(() => router.refresh(), [router]);
  useLiveTiles(editing || customizing ? null : livePace(layout.sections.filter((w) => !w.hidden).map((w) => w.type)), redraw);
  const [panelId, setPanelId] = useState<string | null>(null);
  const configure = (id: string) => {
    copies.current.delete(id);
    setPanelId(id);
    select(id);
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

  const panelWidget = panelId ? layout.sections.find((w) => w.id === panelId) : undefined;

  // The add-widget palette (#303): create the widget, place it after the
  // selected card (or at the end), select it and open its settings.
  async function addWidget(type: WidgetType): Promise<string | null> {
    let created;
    try {
      created = await createWidget(type);
    } catch (e) {
      return e instanceof Error ? e.message : "Couldn't add the widget";
    }
    const row: LayoutWidget = { id: created.id, type, span: widgetDef(type).span, hidden: true };
    // Into the tray first, outside the undo history, so that Undo right after
    // takes back only the placement and leaves the widget where it can be
    // reached (#400).
    adoptWidget(row);
    mutateSections((sections) => {
      const rest = sections.filter((w) => w.id !== row.id);
      const after = selectedId ? rest.findIndex((w) => w.id === selectedId) : -1;
      rest.splice(after >= 0 ? after + 1 : rest.length, 0, { ...row, hidden: false });
      return rest;
    });
    announce(`${widgetDef(type).label} added`);
    configure(created.id);
    router.refresh();
    return null;
  }

  // A copy of a card, right after it and as large (#830), selected in its
  // place. Into the tray first, as an added one is, so Undo takes back the
  // placement alone.
  async function duplicate(id: string) {
    const from = layout.sections.find((w) => w.id === id);
    if (!from || copying) return;
    let made;
    setCopying(true);
    try {
      made = await duplicateWidget(id);
    } catch (e) {
      const why = e instanceof Error ? e.message : "Couldn't copy the widget";
      setCopyError({ id, why });
      return;
    } finally {
      setCopying(false);
    }
    copies.current.add(made.id);
    setCopyError(null);
    const row: LayoutWidget = { ...from, id: made.id };
    adoptWidget(row);
    mutateSections((sections) => {
      const rest = sections.filter((w) => w.id !== row.id);
      rest.splice(rest.findIndex((w) => w.id === id) + 1, 0, { ...row, hidden: false });
      return rest;
    });
    announce(`Copy of ${labelFor(from)} added after it`);
    setAdding(false);
    select(row.id);
    setCopied(row.id);
    router.refresh();
  }
  // Whether the widgets on other boards are unfolded, kept while there are none.
  const [othersOpen, setOthersOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  // The copies made here and not configured since: one that Undo or Revert
  // takes back is deleted, not left in every board's tray.
  const copies = useRef(new Set<string>());
  function dropCopies(after: { sections: LayoutWidget[] }) {
    for (const w of after.sections) {
      if (!w.hidden || !copies.current.delete(w.id)) continue;
      // One that can't be deleted stays in the tray.
      deleteWidget(w.id).then(() => forgetWidget(w.id), () => {});
    }
  }
  const [copyError, setCopyError] = useState<{ id: string; why: string } | null>(null);
  // The copy takes the focus once the page has what it shows.
  const [copied, setCopied] = useState<string | null>(null);

  // A widget deleted from its settings panel (#318): off the page and out of
  // the undo history, with focus on the card that took its place (or the
  // editor bar's Add widget when there's none).
  function removed(widget: LayoutWidget) {
    // The cards after it, then those before it, nearest first.
    const at = layout.sections.findIndex((w) => w.id === widget.id);
    const near = [...layout.sections.slice(at + 1), ...layout.sections.slice(0, Math.max(at, 0)).reverse()];
    setPanelId(null);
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
  const { said: announcement, say, announce, hush, clear: clearAnnouncement } = useAnnouncer();
  // Leaving the editor is said (#796): a second Escape left it without a
  // word.
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (!editing) say("Left the layout editor.");
  }
  // Said, then gone (#1087): it stayed at the end of the board until the
  // page reloaded, for a screen reader reading down the page to come upon.
  useEffect(() => {
    if (editing || !announcement.text) return;
    const timer = setTimeout(clearAnnouncement, ANNOUNCED_MS);
    return () => clearTimeout(timer);
  }, [editing, announcement, clearAnnouncement]);
  // Where the keyboard goes as the editor opens and closes (#794): the menu
  // item that opened it went with the menu, and Done and Escape went with
  // the editor, so the focus fell to the page with no ring anywhere. Opened,
  // it's on the first card (Add widget on an empty board); closed, on the
  // site's Menu, where the editor is opened. Not on a page that opens with
  // the editor (?edit=1).
  const editedBefore = useRef(editing);
  useEffect(() => {
    if (editedBefore.current === editing) return;
    editedBefore.current = editing;
    if (!editing) {
      // What was made in an editing that's over stays.
      copies.current.clear();
      focusSiteMenu();
      return;
    }
    handFocus(
      gridRef.current?.querySelector<HTMLElement>(":scope > [data-widget-id]") ??
        document.querySelector<HTMLElement>("[data-widget-palette-button]")
    );
  }, [editing]);
  // Whether a plain press adds to the selection (#830), while there is one.
  const [addingOn, setAdding] = useState(false);
  const adding = addingOn && selection.length > 0;
  // Escape and the rest leave none selected: the mode ends with them.
  if (addingOn && selection.length === 0) setAdding(false);
  function startAdding(on: boolean) {
    setAdding(on);
    if (on) announce("Press other cards to select them too");
  }
  // The size of each selected card: whether they differ, and what one with
  // no height set measures.
  const selectedLive = liveWidgets.filter(isSelected);
  const mixed = {
    span: selectedLive.some((w) => w.span !== selectedLive[0].span),
    height: selectedLive.some((w) => w.height !== selectedLive[0].height),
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
  const [landed, setLanded] = useState<{ id: string; seq: number } | null>(null);
  function showOrHide(id: string) {
    // A shown widget comes back selected, ready to place; a hidden one
    // leaves the selection.
    const wasHidden = layout.sections.find((w) => w.id === id)?.hidden;
    const count = together(liveWidgets.find((w) => w.id === id));
    if (count > 1) announce(`${count} cards hidden`);
    setAdding(false);
    select(wasHidden ? id : null);
    toggleWidgetHidden(id);
    landingSeq.current += 1;
    setLanded({ id, seq: landingSeq.current });
  }
  useEffect(() => {
    if (!landed) return;
    const selector = `[data-widget-id="${CSS.escape(landed.id)}"]`;
    const target =
      gridRef.current?.querySelector<HTMLElement>(selector) ??
      trayRef.current?.querySelector<HTMLElement>(selector);
    if (target) {
      const folded = target.closest("details");
      if (folded) folded.open = true;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
      target.focus({ preventScroll: true });
    }
    const timer = window.setTimeout(() => setLanded(null), 1600);
    return () => window.clearTimeout(timer);
  }, [landed]);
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
  const trayEntry = ({ widget, node }: (typeof cells)[number]) => {
    const label = labelFor(widget);
    // A hidden widget with content can be dragged onto the page.
    const draggable = widget.hidden && node !== null;
    return (
      <div
        key={widget.id}
        data-widget-id={widget.id}
        tabIndex={-1}
        onPointerDown={draggable ? (e) => pointer.begin(e, widget.id, null) : undefined}
        onContextMenu={draggable ? (e) => e.preventDefault() : undefined}
        className={`flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-fg/5 px-2.5 py-1.5 text-xs text-ink-60 outline-none transition-colors select-none sm:max-w-md ${
          landed?.id === widget.id ? "border-violet-400 ring-2 ring-violet-400/60" : "border-fg/10"
        } ${draggable ? "cursor-grab" : ""} ${cardDrag?.id === widget.id ? "opacity-40" : ""}`}
      >
        <span className="font-medium">{label}</span>
          {/* Two tiles of one service, told apart as Boards & widgets does. */}
          {forWhom(data.instances[widget.id]) && <span>{forWhom(data.instances[widget.id])}</span>}
        <span className="rounded bg-fg/10 px-1.5 py-0.5 text-[10px] text-ink-60">
          {!widget.hidden ? "Empty" : (elsewhere[widget.id]?.length ?? 0) > 0 ? `On ${elsewhere[widget.id].join(", ")}` : "Hidden"}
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
            Shown when it has content. {emptyReason(widget.type)}
          </span>
        )}
      </div>
    );
  };
  const isElsewhere = (w: LayoutWidget) => w.hidden && (elsewhere[w.id]?.length ?? 0) > 0;
  const trayHere = trayCells.filter(({ widget }) => !isElsewhere(widget));
  const trayElsewhere = trayCells.filter(({ widget }) => isElsewhere(widget));

  return (
    <UndoGestureContext.Provider value={gesture}>
      {/* The cards' content is inert while editing (#313), the greeting's
          heading with it, so the editor names the page itself. */}
      {editing && <h1 className="sr-only">Editing the layout</h1>}
      {/* The editor's bar comes after every card and every widget not on
          the page, 39 Tab presses on the sample home: the first stop skips
          to it (#1213). */}
      {editing && (
        <button
          type="button"
          onClick={() => document.querySelector<HTMLElement>("[data-editor-tools]")?.focus()}
          className="sr-only rounded text-sm text-ink-70 underline underline-offset-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-4 focus:z-50 focus:bg-[var(--background)] focus:px-3 focus:py-2"
        >
          Skip to the editor&apos;s tools
        </button>
      )}
      {!editing && <CustomizeBanner cards={ownHome} />}
      {/* Where the board's own layout begins, under the site bar, which the
          editor shows as locked (#640). */}
      {editing && (
        <div aria-hidden className="pointer-events-none relative -mb-8 hidden md:block">
          <span className="inline-flex items-center rounded-full border border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)] bg-[var(--background)] px-2.5 py-0.5 text-xs text-ink-80">
            Board layout · {boardName || "this board"}
          </span>
          <span className="absolute inset-x-0 top-1/2 -z-[1] border-t border-dashed border-[color-mix(in_srgb,var(--accent-from)_55%,transparent)]" />
        </div>
      )}
      {/* Vertical layout (row-gap, per-cell row-span and margins) is driven by
          useGridLayout, not this class — the gap-y here is only a pre-hydration
          fallback. Sparse (non-dense) flow keeps cards in the order they're
          placed while still packing them up their columns, so the arrangement is
          deterministic, and the editor's the same as the page's. */}
      <div
        ref={gridRef}
        // The grid's first layout sets its rows before React (#957).
        suppressHydrationWarning
        className="grid grid-cols-1 gap-x-8 gap-y-8 lg:grid-cols-24 lg:items-start"
        // How far a sized cell may let its cards' shadows (and a cut-off row's
        // fade) reach past its edge: the row gap, capped (#353).
        style={{ "--cell-bleed": cellBleed(layout.gap) } as React.CSSProperties}
      >
        {displayCells.map(({ widget, node }, vIndex) => {
          // Favorites with none pinned shows nothing on a larger screen, so a
          // height or space set for the pins isn't kept for it (#1206): it
          // was a gap for everyone without any.
          const none = !editing && widget.type === "favorites" && favoriteApps.length === 0 && !renderContext.viewAs;
          const cellClass = `${COL_SPAN[widget.span]} ${widgetDef(widget.type).align ?? ""}`;
          // An explicit height sizes the cell exactly (widgets/sizing.ts, #353):
          // the content widgets keep their heading and scroll the rest, the
          // others center their content in it.
          const { className: heightClass, style: heightStyle, clip, scrolls } = cellSizing(none ? { type: widget.type } : widget, data.instances[widget.id]);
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
            };
            // Customizing a home board (#716): the card under a strip with
            // its Hide or Show, the pair one cell of the grid; faded while
            // hidden, as a hidden app is.
            if (customizing && cardHideable(widget.type, ownHome)) {
              return (
                <div key={widget.id} className={`${cellClass} flex flex-col gap-2`} {...space} suppressHydrationWarning>
                  <CardHide id={widget.id} name={data.names[widget.id] ?? labelFor(widget)} />
                  <Cell className={`${heightClass} ${cardHidden(widget) ? "opacity-50" : ""}`} style={heightStyle}>
                    {content}
                  </Cell>
                </div>
              );
            }
            return (
              // Its span and margins may come from the grid's first layout,
              // before React (#957): their style isn't React's to compare.
              <Cell key={widget.id} className={`${cellClass} ${heightClass}`} style={heightStyle} {...space} suppressHydrationWarning>
                {content}
              </Cell>
            );
          }
          return (
            <WidgetFrame
              key={widget.id}
              widget={widget}
              label={labelFor(widget)}
              index={vIndex}
              count={liveCells.length}
              cellClass={cellClass}
              node={node}
              effectiveCards={
                CARD_WIDGET_TYPES.includes(widget.type)
                  ? cardsFor(widget)
                  : undefined
              }
              fillTo={fillSpan(displayWidgets, vIndex)}
              titled={hasHeading(widget.type, data.instances[widget.id])}
              sizedOnPhones={sizedOnPhones(widget.type, data.instances[widget.id])}
              yours={
                widget.type === "favorites" ? (
                  <>
                    <span>These are your pins; everyone has their own. For someone with none, only a phone has this row, and the cards below can move to other columns.</span>
                    {/* On a phone the Board menu, just below, has it. */}
                    {openToVisitors && (
                      <span className="max-lg:hidden">
                        <ViewAsVisitor boardId={boardId} save={saveStatus} saveNow={saveNow} onLeave={keepSession} />
                      </span>
                    )}
                  </>
                ) : undefined
              }
              previewStyle={heightStyle}
              previewClass={heightClass}
              previewClip={!!clip}
              onMove={moveVisible}
              onSpan={setWidgetSpan}
              onCards={setWidgetCards}
              onHeight={setWidgetHeight}
              onSpace={setWidgetSpace}
              onToggleHidden={showOrHide}
              onToggleLabel={toggleWidgetLabel}
              onConfigure={configure}
              landed={landed?.id === widget.id}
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
              cantCopy={full?.[widget.type]}
              problem={copyError?.id === widget.id ? copyError.why : undefined}
              onAnnounce={announce}
              onGrab={(e) => pointer.begin(e, widget.id, vIndex)}
              clickEndsDrag={pointer.clickEndsDrag}
              placeholder={cardDrag?.id === widget.id}
              moving={cardDrag !== null}
            />
          );
        })}
      </div>
      {/* The grid's first layout, as soon as its cards are in the page, so
          they're painted where they'll stay rather than in source order
          until this has loaded (#957). It runs only from the server's page:
          React doesn't run a script it renders, so a later render is inert. */}
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: prepackScript(layout.gap) }} />

      {!editing && <HiddenLine apps={hiddenAppCount} groups={hiddenGroupCount} cards={hiddenCardCount} />}

      {/* A board with nothing on it was a blank page, with no title and no
          word, for anyone, the admin under View as among them (#958). It
          says so, by name, and offers the admin the editor. */}
      {!editing && (hasAnyContent || forOthers) && liveCells.length === 0 && hiddenAppCount + hiddenGroupCount + hiddenCardCount === 0 && (
        <p data-empty-board className="text-ink-60">
          {forOthers === "signIn" ? (
            <>
              None of the cards on {boardName || "this board"} are shown to visitors.{" "}
              <SignInHere here={here} className="underline underline-offset-2 hover:text-ink-80" />{" "}
              to see its cards.
            </>
          ) : forOthers === "kiosk" ? (
            <>
              None of the cards on {boardName || "this board"} are shown to visitors, so a wall screen shows none of them. An
              admin can choose who sees them, and Everyone includes a wall screen.
            </>
          ) : forOthers === "others" ? (
            <>None of the cards on {boardName || "this board"} are shown to you.</>
          ) : (
            <>Nothing on {boardName || "this board"} yet.</>
          )}
          {canEdit && !forOthers && (
            <>
              {" "}
              <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-2 hover:text-ink-80">
                Edit this dashboard
              </button>{" "}
              to put cards on it.
            </>
          )}
        </p>
      )}

      {/* Widgets the live page doesn't render, kept discoverable while editing:
          hidden ones can be shown (then placed in the grid above), empty ones
          say what would give them content. */}
      {editing && trayCells.length > 0 && (
        <div
          ref={trayRef}
          className={`rounded-2xl border border-dashed p-4 transition-colors ${
            cardDrag?.overTray && cardDrag.from !== null ? "border-violet-400 bg-violet-400/10" : "border-fg/15"
          }`}
        >
          <p className="text-xs font-medium text-ink-70">
            {cardDrag && cardDrag.from !== null ? "Drop here to hide it" : "Not on the live page"}
          </p>
          <p className="mt-0.5 max-w-prose text-xs text-ink-55">
            These widgets don&apos;t render for visitors right now — hidden ones
            by choice, empty ones until they have something to show. The grid
            above packs as your own page does. Show a hidden widget, or
            drag it into place.
          </p>
          {trayHere.length > 0 && <div className="mt-3 flex flex-wrap items-start gap-2">{trayHere.map(trayEntry)}</div>}
          {trayElsewhere.length > 0 && (
            <details className="mt-3" open={othersOpen} onToggle={(e) => setOthersOpen(e.currentTarget.open)}>
              <summary className="cursor-pointer text-xs text-ink-70 hover:text-fg pointer-coarse:py-3">
                {trayElsewhere.length === 1 ? "1 widget on another board" : `${trayElsewhere.length} widgets on your other boards`}
              </summary>
              <div className="mt-2 flex flex-wrap items-start gap-2">{trayElsewhere.map(trayEntry)}</div>
            </details>
          )}
        </div>
      )}

      {editing && panelWidget && (
        <ConfirmProvider>
          <WidgetPanel
            // A fresh panel per widget, so another widget's editor never shows
            // under this one's name while it loads.
            key={panelWidget.id}
            id={panelWidget.id}
            label={labelFor(panelWidget)}
            onClose={() => {
              setPanelId(null);
              gridRef.current
                ?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(panelWidget.id)}"]`)
                ?.focus({ preventScroll: true });
            }}
            onSaved={() => router.refresh()}
            onRemoved={() => removed(panelWidget)}
          />
        </ConfirmProvider>
      )}

      {cardDrag && draggedCell && (
        <DragGhost drag={cardDrag} label={labelFor(draggedCell.widget)} count={cardDrag.from === null ? 1 : together(draggedCell.widget)} node={draggedCell.node} />
      )}

      {!editing && !hasAnyContent && !forOthers && (
        <p className="text-ink-40">
          {empty === "signIn" ? (
            <>
              <SignInHere here={here} className="underline hover:text-ink-70" />{" "}
              to see this dashboard&apos;s apps.
            </>
          ) : empty === "members" ? (
            "This dashboard's apps are shown only to people who sign in."
          ) : empty === "plain" ? (
            "Nothing here yet."
          ) : (
            <>
              Nothing here yet.{" "}
              <Link href="/admin" className="underline hover:text-ink-70">
                Add your first app or bookmark
              </Link>
              .
            </>
          )}
        </p>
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
            and Escape deselects it, with any others selected. Its controls follow.
          </p>
          <p id="layout-selected-sizeless-help">Selected. Arrow keys move it, and Escape deselects it. Its controls follow.</p>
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
            status={saveStatus}
            error={saveError}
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
            onRevert={() => {
              revertLayout();
              dropCopies({ sections: layout.sections.map((w) => (copies.current.has(w.id) ? { ...w, hidden: true } : w)) });
            }}
            onReset={resetLayout}
            resetsToEmpty={!isHome}
            onDone={doneEditing}
            leading={
              <>
                {boards.length > 0 && <BoardsMenu boards={boards} currentId={boardId} packs={packs} save={saveStatus} saveNow={saveNow} onLeave={keepSession} own={layout.sections.filter((w) => !w.hidden && !elsewhere[w.id]).map((w) => w.id)} />}
                <WidgetPalette onAdd={addWidget} full={full} notOffered={notOffered} className="shrink-0" />
              </>
            }
          />
        </ConfirmProvider>
      )}
    </UndoGestureContext.Provider>
  );
}
