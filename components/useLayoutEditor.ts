"use client";

// The home-page layout editor's state (#290 split from Dashboard): the
// arrangement being edited, its debounced autosave, the undo stack, every
// per-widget edit, leaving edit mode, and the editing hotkeys. Dashboard
// renders; this owns what changes. Undo and redo group by gesture
// (useUndoHistory, #314).
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import {
  MAX_WIDGET_HEIGHT,
  MIN_WIDGET_HEIGHT,
  WIDGET_HEIGHT_STEP,
  DEFAULT_UI_SCALE,
  DEFAULT_GRID_GAP,
  DEFAULT_TOP_GAP,
  DEFAULT_SECTIONS,
  boardLayoutPatch,
  phoneRows,
  phoneWidgets,
  resolveLayout,
  smallScreenTopGap,
  spanWithin,
  toSections,
  type LayoutWidget,
  type PhoneRow,
  type SpaceSide,
} from "@/lib/layout";
import { NEW_AREA_TITLE, areasUsed, gathered, inKnownAreas, joinedOnPhone, newAreaId, type Area } from "@/lib/areas";
import { MAX_HAD, PAGE_KEYS, keepOver, mergeArrangements, over, pageKept, pageNewer, pageOf, type Arrangement, type PageLayout } from "@/lib/layout-merge";
import { sameValue } from "@/lib/same-value";
import { isLargeNow, isPhoneNow, useIsLarge, useIsPhone } from "./useIsLarge";
import { useAutosave, type SaveOptions } from "./admin/useAutosave";
import { useHeldPage } from "./useHeldPage";
import { useFailing } from "./Unsaved";
import { saveBoardLayout } from "./admin/settingsApi";
import { dropEditorSession, dropSent, keepEditorSession, keepSent, takeEditorSession, takeSent } from "./editorSession";
import { useUndoHistory } from "./useUndoHistory";

// What the layout editor edits and autosaves as one unit: the board's widget
// list, the phone's own arrangement of it (#828) when it has one, its
// sections (#829), plus the site-wide UI scale, the grid's vertical gap, and the page's top gap (one
// undo stack and one save for everything its toolbar touches).
export type EditableLayout = {
  sections: LayoutWidget[];
  phone?: PhoneRow[];
  areas?: Area[];
  scale: number;
  gap: number;
  topGap: number;
};

// Which screen the editor arranges (#828): a wide one, which a phone follows
// until it's given an arrangement of its own, or the phone.
export type Device = "wide" | "phone";

// A change made elsewhere waits for a choice, and leaving would lose it: to
// the choice, which is by the button.
function toChoice(): false {
  document.querySelector<HTMLElement>("[data-changed-elsewhere] button")?.focus();
  return false;
}

// A phone's view, when another board's editor is opened from it (#1313): that
// one opens on it too.
let nextOnPhone = false;

// The board's cards as that screen has them: a phone's in its own order, with
// `hidden` for one it leaves out, and none the board doesn't show.
const cardsOn = (device: Device, l: EditableLayout): LayoutWidget[] => (device === "phone" ? phoneWidgets(l.sections, l.phone) : l.sections);

// A layout after a change, as it's kept (#829): each section's cards together,
// and none without a card. On a phone with an arrangement of its own, a card
// that joined a section goes beside the section's others there.
function settled(prev: EditableLayout, next: EditableLayout): EditableLayout {
  const sections = gathered(next.sections);
  const areas = areasUsed(next.areas, sections);
  let phone = next.phone;
  if (phone && phone === prev.phone && next.sections !== prev.sections) {
    const was = new Map(prev.sections.map((w) => [w.id, w.area]));
    for (const { id } of areas ?? []) {
      const inIt = sections.filter((w) => w.area === id);
      const joining = new Set(inIt.filter((w) => was.has(w.id) && was.get(w.id) !== id).map((w) => w.id));
      if (joining.size > 0) phone = joinedOnPhone(phone, joining, new Set(inIt.filter((w) => !joining.has(w.id)).map((w) => w.id)));
    }
  }
  const { areas: _areas, ...rest } = next;
  void _areas;
  return {
    ...rest,
    sections: inKnownAreas(sections, areas),
    ...(areas ? { areas } : {}),
    ...(phone ? { phone } : {}),
  };
}

// A card in a section, or, for null, in none.
export function inArea(w: LayoutWidget, area: string | null): LayoutWidget {
  const { area: _was, ...rest } = w;
  void _was;
  return area ? { ...rest, area } : rest;
}

const samePhone = (a: EditableLayout, b: EditableLayout) => sameValue(a.phone, b.phone);
const sameRows = (a: EditableLayout, b: EditableLayout) => sameValue(a.sections, b.sections);
// Which cards a phone has, and in what order: all that's to see of a change
// in its view.
const seenOnPhone = (l: EditableLayout) => cardsOn("phone", l).map((w) => (w.hidden ? `-${w.id}` : w.id)).join(" ");

// Persist what this editor changed since it loaded (#396) to the board's
// layout endpoint (#298): its rows, stored by instance id (#297), a phone's
// list and the page-level values. What it didn't change isn't written back
// over what another editor just saved, and what it did goes with what it was
// changed from, for the server to compare (#1314). `unsure` has the layouts
// saves that failed held, and is left with this one's when it does. Null when
// there was nothing to send.
async function saveLayout(boardId: string, loaded: EditableLayout, layout: EditableLayout, unsure: EditableLayout[], opts?: SaveOptions) {
  const { sections, ...patch } = boardLayoutPatch(loaded, layout, unsure);
  const body = { ...patch, ...(sections && { sections: toSections(sections) }) };
  if (Object.keys(body).length === 0) return null;
  keepSent(boardId, [loaded, ...unsure], layout);
  const arranges = ["sections", "phone", "areas"].some((key) => key in body);
  const was = [loaded, ...unsure].map((l) => ({ sections: toSections(l.sections), phone: l.phone, areas: l.areas }));
  try {
    const pageWas = [loaded, ...unsure].map(pageOf);
    const answer = await saveBoardLayout(boardId, body, { keepalive: opts?.keepalive, ...(arranges && { was }), ...(PAGE_KEYS.some((key) => key in body) && { pageWas }) });
    unsure.length = 0;
    return answer;
  } catch (e) {
    const others = unsure.filter((l) => !sameValue(l, layout));
    unsure.splice(0, unsure.length, ...others.slice(2 - MAX_HAD), layout);
    throw e;
  }
}

// What's stored now, of a board changed elsewhere: its arrangement, and the
// site's scale and spacing.
type Elsewhere = { layout: Arrangement; page: PageLayout };

// A layout arranged another way, its scale and spacing as they were.
const rearranged = (l: EditableLayout, { sections, phone, areas }: Arrangement): EditableLayout => ({ ...l, sections, phone, areas });

// The cards a step back or forward put on show again, where that's all it did:
// a Hide taken back, or a Show made again. `area`: they're a whole section
// (#829), hidden as one.
export function shownAgain(was: readonly LayoutWidget[], now: readonly LayoutWidget[]): { ids: string[]; area?: string } | null {
  const before = new Map(was.map((w) => [w.id, w]));
  const only = was.length === now.length && now.every((w) => before.has(w.id) && (!w.hidden || before.get(w.id)!.hidden) && sameValue({ ...before.get(w.id), hidden: w.hidden }, w));
  const back = only ? now.filter((w) => !w.hidden && before.get(w.id)!.hidden) : [];
  // None were left on show: a board that was cleared, unless it had the one.
  if (back.length === 0 || (back.length > 1 && was.every((w) => w.hidden))) return null;
  const { area } = back[0];
  const whole = area !== undefined && now.filter((w) => w.area === area).length === back.length && back.every((w) => w.area === area);
  return { ids: back.map((w) => w.id), ...(whole ? { area } : {}) };
}

// Whether a key event comes from somewhere that types text.
function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA") return true;
  if (target.tagName !== "INPUT") return false;
  const type = (target as HTMLInputElement).type;
  return !["checkbox", "radio", "range", "button", "submit", "reset"].includes(type);
}

const NO_SETTINGS = (go: () => boolean) => go();

export function useLayoutEditor({
  boardId,
  isHome,
  initial,
  canEdit,
  editing,
  setEditing,
  gridRef,
  onHistory,
  onStay,
  onTakenIn,
  leaveSettings = NO_SETTINGS,
  settingsHeld = false,
}: {
  // The board being edited (#298), and whether it's the first board, which
  // Reset returns to the stock arrangement (any other board resets to empty).
  boardId: string;
  isHome: boolean;
  initial: EditableLayout;
  canEdit: boolean;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  // The grid, for the top-gap variables on its <main> and the hotkeys'
  // open-popover check.
  gridRef: RefObject<HTMLDivElement | null>;
  // Told of each Undo and Redo, with the layout before and after, so the
  // page can say what it did (#1209), and which cards it put on show again.
  onHistory?: (kind: "undo" | "redo", before: EditableLayout, after: EditableLayout, back: ReturnType<typeof shownAgain>) => void;
  // They're staying after all, once it was asked whether to leave.
  onStay?: () => void;
  // Told when a change made elsewhere came into the layout (#1314).
  onTakenIn?: () => void;
  // Closes a card's settings, open beside the board, on the way out of the
  // editor, then goes on (WidgetPanel's LeaveSettings), and whether they have
  // something still to save, which holds the page too (#1392).
  leaveSettings?: (go: () => boolean) => boolean;
  settingsHeld?: boolean;
}) {
  const onHistoryRef = useRef(onHistory);
  const onStayRef = useRef(onStay);
  const onTakenInRef = useRef(onTakenIn);
  useEffect(() => {
    onHistoryRef.current = onHistory;
    onStayRef.current = onStay;
    onTakenInRef.current = onTakenIn;
  });
  const router = useRouter();
  // The rendered arrangement + UI scale. Client state so editor changes apply
  // instantly; the debounced autosave below persists them. `dirtyRef` gates
  // saving to changes actually made through the editor — the autosave hook
  // watches every state change and this component mounts for every visitor.
  const [layout, setLayout] = useState<EditableLayout>(initial);
  // The screen being arranged: at first the one in hand, a phone's on a
  // phone. A tablet held upright has the wide one, whose changes it follows,
  // unless phones have an arrangement of their own. It's settled as the
  // editor opens (below), so turning a phone on its side doesn't make its
  // next Hide everyone's.
  const isLarge = useIsLarge();
  const isPhone = useIsPhone();
  const [picked, setPicked] = useState<Device | null>(null);
  const device: Device = picked ?? (isPhone || (!isLarge && layout.phone) ? "phone" : "wide");
  const dirtyRef = useRef(false);
  // What Revert restores: the layout as it was when edit mode was entered (the
  // last-saved value would trail the debounced autosave by a beat).
  const entryRef = useRef(layout);
  // The same, for whether there's anything to revert (#1250).
  const [entry, setEntry] = useState(layout);
  const [wasEditing, setWasEditing] = useState(editing);
  if (wasEditing !== editing) {
    setWasEditing(editing);
    if (editing) setEntry(layout);
  }
  const startFrom = useCallback((l: EditableLayout) => {
    entryRef.current = l;
    setEntry(l);
  }, []);
  // The selected cards (#313, several since #830), in the order they were
  // picked: the last shows the controls, which are for them all. Cleared on
  // leaving edit mode.
  const [selection, setSelection] = useState<readonly string[]>([]);
  const selectedId = selection.at(-1) ?? null;
  const setSelectedId = useCallback((id: string | null) => setSelection(id === null ? [] : [id]), []);
  // One more, or one fewer.
  const toggleSelected = useCallback((id: string) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);
  // Undo and redo. The stacks only grow through the editor's controls, so
  // clearing them when editing ends (see doneEditing — the mode's only exit)
  // is what keeps Ctrl+Z from reaching back into a finished session.
  const history = useUndoHistory<EditableLayout>();
  const { canUndo, canRedo } = history;
  useEffect(() => {
    if (!editing) return;
    entryRef.current = layout;
    // Back from a look at the board as a visitor: on with what was left.
    const kept = takeEditorSession(boardId, layout);
    if (!kept) return;
    entryRef.current = kept.entry;
    history.restore(kept);
    // Once the page has scrolled to its top, as a new page does.
    requestAnimationFrame(() => {
      // On the page before it's scrolled: a phone's is far taller.
      flushSync(() => {
        setEntry(kept.entry);
        setSelectedId(kept.selected);
        if (kept.device) setPicked(kept.device);
      });
      if (kept.scroll !== null) window.scrollTo(0, kept.scroll);
      if (kept.selected)
        gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(kept.selected)}"]`)?.focus({ preventScroll: true });
    });
    // Snapshot only when edit mode is entered — not again on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // The newest layout, updated as each change is made rather than when React
  // renders it: two changes in one frame (a corner drag's width and height,
  // pointer events landing before a render) must build on each other, not
  // both on the last render's layout. The hotkeys' and gestures' handlers,
  // which outlive a render, read it too.
  const latestRef = useRef(layout);
  // Whether a pointer gesture is in progress: a resize drag or a held
  // stepper (bracketed by `gesture` below), or a card being moved
  // (usePointerReorder, which is handed this ref). The editor's Escape
  // stands down while one is — the gesture's own Escape cancels it, and
  // leaving edit mode under a captured pointer would unmount the handle
  // before its pointerup, so the gesture would never end (#400). So do
  // Undo and Redo, whoever calls them: an undo mid-gesture would close the
  // history's open step, so the rest of the drag would land in a new one
  // and one resize would take two to take back (#424). The guard lives in
  // the two functions rather than in the hotkey handler because the
  // toolbar's buttons call them too, and a second finger on a touch screen
  // can reach those mid-drag (#432).
  const dragging = useRef(false);

  // During a pointer gesture (a resize drag, a held stepper) the autosave
  // sees the layout as it was when the gesture began, so it saves once the
  // gesture ends rather than partway through (#312).
  const [gestureStart, setGestureStart] = useState<EditableLayout | null>(null);
  // What the server has: only what differs from it goes out (#396, #828).
  // Moved on with each save, so undoing a change back to what the page loaded
  // with is sent too (#1204).
  const loadedRef = useRef(initial);
  const unsureRef = useRef<EditableLayout[]>([]);
  // The board as it's stored, where it was changed elsewhere in a way this
  // editor's change can't be kept beside (#1314): that change waits, unsaved,
  // until one of them is chosen (takeNewer, keepMine).
  const [newer, setNewer] = useState<Elsewhere | null>(null);
  const newerRef = useRef<Elsewhere | null>(null);
  const offer = (now: Elsewhere | null) => {
    newerRef.current = now;
    setNewer(now);
  };
  // Of several selected, one that's back in the tray is let go of: it would
  // be sized and hidden with the others, unseen.
  const keepShown = useCallback((l: EditableLayout) => {
    setSelection((s) => (s.length > 1 ? s.filter((id) => cardsOn(device, l).some((w) => w.id === id && !w.hidden)) : s));
  }, [device]);
  // A copy taken back (#1295) is in no row, and the card it followed, which it
  // was of, is the one selected again.
  const letGo = useCallback((was: EditableLayout, now: EditableLayout) => {
    setSelection((s) => {
      if (s.every((id) => now.sections.some((w) => w.id === id))) return s;
      const kept = s.filter((id) => now.sections.some((w) => w.id === id));
      const from = was.sections[was.sections.findIndex((w) => w.id === s.at(-1)) - 1]?.id;
      return kept.length > 0 || !from ? kept : [from];
    });
  }, []);
  // The board as it's stored, a change made elsewhere in it beside the one
  // `sent` (#1314), in place of what's here, and that change in each step back
  // and forward, so that none undoes it. Not while a card is held, or after
  // another change here: the next save is made to what was sent, and its
  // answer has it.
  // `page` likewise, for the scale and spacing (#1374).
  function takeIn(sent: EditableLayout, { layout: now, page }: Partial<Elsewhere>) {
    if (dragging.current || !sameValue(latestRef.current, sent)) return;
    const paged = (l: EditableLayout) => (page ? { ...l, ...pageKept(sent, l, page) } : l);
    const withIt = (l: EditableLayout) => {
      if (!now) return paged(l);
      const both = mergeArrangements(over(sent, now), over(l, now), now);
      return both && paged(rearranged(l, both));
    };
    const next = paged(now ? rearranged(sent, now) : sent);
    loadedRef.current = next;
    latestRef.current = next;
    history.rewrite(withIt, next);
    // As far back as Undo goes, where Revert can't have both.
    startFrom(withIt(entryRef.current) ?? history.snapshot().undo[0] ?? next);
    setLayout(next);
    keepShown(next);
    // What a card new here shows.
    router.refresh();
    onTakenInRef.current?.();
  }
  // How often one was, so a save sent before isn't heard after.
  const chosenRef = useRef(0);
  // Done, with the last save failed: it's tried again first, and if that
  // fails too, it's asked whether to leave without the change. It was thrown
  // away without a word, on a board that went on showing it.
  const [leaving, setLeaving] = useState(false);
  // Whether that leaving was for Just for me, which keeps Undo (#1389's
  // review: once the save was heard, it closed as Done, letting it go).
  const leavingKeepsRef = useRef(false);
  // Whether it was to go to another page (#1392), and how; else the editor
  // closes.
  const goingRef = useRef<(() => void) | null>(null);
  const [asked, setAsked] = useState(false);
  const editingRef = useRef(editing);
  useEffect(() => {
    editingRef.current = editing;
  });
  // The page is on its way out: for a moment, as it can be asked to stay.
  const goingAwayRef = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const away = () => {
      goingAwayRef.current = true;
      // One made while another's save is on its way waits for that one to be
      // answered, which the page may not live to see: kept for the next one.
      // Not one that couldn't be saved, which is on the bar.
      const now = latestRef.current;
      if (dirtyRef.current && ![loadedRef.current, ...unsureRef.current].some((l) => sameValue(l, now)))
        keepSent(boardId, [loadedRef.current, ...unsureRef.current], now);
      clearTimeout(timer);
      timer = setTimeout(() => (goingAwayRef.current = false), 1000);
    };
    window.addEventListener("beforeunload", away);
    window.addEventListener("pagehide", away);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", away);
      window.removeEventListener("pagehide", away);
    };
  }, [boardId]);
  // One sent as the last page went, which this one was drawn without: it's
  // here now, and sent again, as it may not have been stored either. Not for
  // someone who can't edit, as after signing out just then.
  const againRef = useRef(false);
  useEffect(() => {
    const sent = takeSent(boardId, latestRef.current);
    if (!sent || !canEdit) return;
    againRef.current = true;
    dirtyRef.current = true;
    unsureRef.current = [...sent.others.slice(2 - MAX_HAD), sent.layout];
    latestRef.current = sent.layout;
    startFrom(sent.layout);
    setLayout(sent.layout);
    // Once, as the page loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function persist(value: EditableLayout, opts?: SaveOptions): Promise<void> {
    if (!dirtyRef.current) return;
    const chosen = chosenRef.current;
    const answer = await saveLayout(boardId, loadedRef.current, value, unsureRef.current, opts).catch((e: unknown) => {
      if (!goingAwayRef.current) dropSent();
      // Left with Done just before: back, to where it's said. Not with a
      // later change's save on its way, which has this one in it.
      if (!editingRef.current && value === latestRef.current) {
        setAsked(true);
        setEditing(true);
      }
      throw e;
    });
    // Heard of as the page goes, the next one may be drawn already.
    if (!goingAwayRef.current) dropSent();
    if (answer?.refused && answer.layout) {
      // Sent before the choice, whose own save had nothing left to send then.
      if (chosen !== chosenRef.current) return persist(latestRef.current, opts);
      offer({ layout: answer.layout, page: answer.page ?? pageOf(loadedRef.current) });
      // Left with Done just before: back, to where it's asked.
      setEditing(true);
      throw new Error("it was changed elsewhere");
    }
    loadedRef.current = value;
    // What a card put on the board by it shows.
    if (againRef.current) router.refresh();
    againRef.current = false;
    // Back to what there was before a change that couldn't be saved.
    const now = answer ?? newerRef.current;
    offer(null);
    if (now?.layout || now?.page) takeIn(value, now);
  }
  const { status: saveStatus, error: saveError, saveNow, rebase } = useAutosave(gestureStart ?? layout, persist);
  // Staying, whichever way it's said: where they were going is let go of, or
  // it came up when they next pressed Done.
  const stay = useCallback(() => {
    setAsked(false);
    goingRef.current = null;
    nextOnPhone = false;
    onStayRef.current?.();
  }, []);
  // Saved, tried again from the bar, or changed again: it isn't asked, until
  // they next leave, and they're staying, unless leaving again is what tried
  // it.
  const [stayed, setStayed] = useState(false);
  const [wasStatus, setWasStatus] = useState(saveStatus);
  if (wasStatus !== saveStatus) {
    setWasStatus(saveStatus);
    if (asked && (saveStatus === "saved" || wasStatus === "error")) {
      setAsked(false);
      if (!leaving) setStayed(true);
    }
  }
  useEffect(() => {
    if (!stayed) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStayed(false);
    stay();
  }, [stayed, stay]);
  const failing = useFailing(saveStatus);
  const failedRef = useRef(false);
  const leavingRef = useRef(false);
  const saveNowRef = useRef(saveNow);
  useEffect(() => {
    failedRef.current = failing;
    leavingRef.current = leaving;
    saveNowRef.current = saveNow;
  });

  // Keep <html>'s font-size in step with the (possibly just-edited) scale. SSR
  // renders the saved value, so outside editing this is a no-op re-assertion.
  useEffect(() => {
    document.documentElement.style.fontSize =
      layout.scale === DEFAULT_UI_SCALE ? "" : `${layout.scale}%`;
  }, [layout.scale]);

  // Keep <main>'s top-gap variables in step the same way (app/page.tsx SSRs
  // them; the padding classes live there too).
  useEffect(() => {
    const main = gridRef.current?.closest("main");
    if (!main) return;
    main.style.setProperty(
      "--top-gap",
      `${smallScreenTopGap(layout.topGap)}px`
    );
    main.style.setProperty("--top-gap-lg", `${layout.topGap}px`);
  }, [gridRef, layout.topGap]);

  // Settled in a frame of its own: a page that opens on the editor is drawn
  // as the server guessed first.
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      const onPhone = nextOnPhone || isPhoneNow() || (!isLargeNow() && latestRef.current.phone);
      nextOnPhone = false;
      setPicked((p) => p ?? (onPhone ? "phone" : "wide"));
    });
    return () => cancelAnimationFrame(frame);
  }, [editing]);
  type Update<T> = T | ((prev: T) => T);
  // `asItWas`: back to one there was, a phone's own order included.
  function mutateLayout(update: Update<EditableLayout>, asItWas = false) {
    const prev = latestRef.current;
    const to = typeof update === "function" ? update(prev) : update;
    const next = asItWas ? to : settled(prev, to);
    // A change that changes nothing (End on a card already 24 columns wide,
    // Revert with nothing to revert) is no undo step, and must not take the
    // redo stack with it (#400).
    if (sameValue(next, prev)) return;
    history.record(prev);
    dirtyRef.current = true;
    latestRef.current = next;
    setLayout(next);
  }
  const { undo, redo } = history;
  // To the screen a step back or forward changed, when it's the one not being
  // looked at: a phone's arrangement alone, or a wide one it doesn't follow.
  const lookAt = useCallback((a: EditableLayout, b: EditableLayout): Device => {
    const to = sameRows(a, b) ? (samePhone(a, b) ? device : "phone") : seenOnPhone(a) === seenOnPhone(b) ? "wide" : device;
    if (to === device) {
      keepShown(b);
      return to;
    }
    setPicked(to);
    // As when it's picked.
    setSelection([]);
    return to;
  }, [device, keepShown]);
  // The card or section with the focus can go to the tray, or with its screen,
  // by a step back: the focus stays with it, or else goes to the screen shown.
  const keepFocus = useCallback((was: EditableLayout) => {
    const at = document.activeElement?.closest<HTMLElement>("[data-widget-id], [data-area-id]")?.dataset;
    const its = at?.widgetId !== undefined ? `[data-widget-id="${CSS.escape(at.widgetId)}"]` : at?.areaId !== undefined ? `[data-area-id="${CSS.escape(at.areaId)}"]` : null;
    if (!its) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const card = (id: string | undefined) => (id === undefined ? null : document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`));
      const el =
        document.querySelector<HTMLElement>(its) ??
        // Before one that's gone altogether.
        card(was.sections[was.sections.findIndex((w) => w.id === at?.widgetId) - 1]?.id) ??
        document.querySelector<HTMLElement>('[data-editor-device] [aria-pressed="true"]');
      el?.focus({ preventScroll: true });
    });
  }, []);
  // The board as it's stored, in place of the change that couldn't be saved,
  // which one step back has again.
  function takeNewer() {
    if (!newer) return;
    // Each step back is over the cards there are now: one made there is in
    // the tray, and one deleted is gone. And with the scale and spacing as
    // they are now, where they weren't changed here.
    const { layout: now, page } = newer;
    const was = loadedRef.current;
    const overThem = (l: EditableLayout) => ({ ...rearranged(l, over(l, now)), ...pageKept(was, l, page) });
    const theirs = (l: EditableLayout) => ({ ...rearranged(l, now), ...pageNewer(was, l, page) });
    const mine = overThem(latestRef.current);
    history.rewrite(overThem, mine);
    history.record(mine);
    choose(theirs(mine), theirs(entryRef.current), newer);
  }
  // Or this editor's, over the one stored: on the screen it was made on, as a
  // phone's arrangement and the wide one's are apart (#828).
  function keepMine() {
    if (!newer) return;
    const was = loadedRef.current;
    const kept = (l: EditableLayout) => ({ ...rearranged(l, keepOver(was, l, newer.layout)), ...pageKept(was, l, newer.page) });
    const next = kept(latestRef.current);
    history.rewrite(kept, next);
    choose(next, kept(entryRef.current), newer);
    rebase(() => next);
    saveNow();
  }
  function choose(next: EditableLayout, entry: EditableLayout, now: Elsewhere) {
    chosenRef.current += 1;
    loadedRef.current = { ...rearranged(loadedRef.current, now.layout), ...now.page };
    unsureRef.current = [];
    startFrom(entry);
    latestRef.current = next;
    offer(null);
    setLayout(next);
    keepShown(next);
    router.refresh();
  }
  const stepTo = useCallback((kind: "undo" | "redo", to: EditableLayout) => {
    const from = latestRef.current;
    const screen = lookAt(from, to);
    letGo(from, to);
    // As they were when they were hidden, with their controls.
    const back = shownAgain(cardsOn(screen, from), cardsOn(screen, to));
    if (back && back.area === undefined) setSelection(back.ids);
    onHistoryRef.current?.(kind, from, to, back);
    dirtyRef.current = true;
    latestRef.current = to;
    setLayout(to);
    keepFocus(from);
  }, [lookAt, letGo, keepFocus]);
  const undoLast = useCallback(() => {
    if (dragging.current) return;
    const prev = undo(latestRef.current);
    if (prev) stepTo("undo", prev);
  }, [undo, stepTo]);
  const redoLast = useCallback(() => {
    if (dragging.current) return;
    const next = redo(latestRef.current);
    if (next) stepTo("redo", next);
  }, [redo, stepTo]);
  // Revert and Reset are their own undo steps, so Ctrl+Z can take either
  // back.
  function revertLayout() {
    const was = latestRef.current;
    mutateLayout(entryRef.current, true);
    keepShown(entryRef.current);
    letGo(was, entryRef.current);
  }
  function resetLayout() {
    // The home board: the stock arrangement over the stock instances, with
    // any other instance (a second notes card, say) back in the tray. Any
    // other board: empty, everything in the tray. A phone follows it.
    mutateLayout((prev) => ({
      sections: resolveLayout(
        isHome ? DEFAULT_SECTIONS : [],
        prev.sections.map(({ id, type }) => ({ id, type }))
      ),
      scale: DEFAULT_UI_SCALE,
      gap: DEFAULT_GRID_GAP,
      topGap: DEFAULT_TOP_GAP,
    }));
  }
  // The cards of the screen being arranged. A phone's keep only their order
  // and which are hidden; the rest is the board's (#828).
  const mutateSections = (update: Update<LayoutWidget[]>) => {
    // From here on it's this one, even once it follows the board again.
    if (device === "phone") setPicked("phone");
    mutateLayout((prev) => {
      const next = typeof update === "function" ? update(cardsOn(device, prev)) : update;
      return device === "phone" ? { ...prev, phone: phoneRows(prev.sections, prev.phone, gathered(next)) } : { ...prev, sections: next };
    });
  };
  // Cards into a section (#829), after those it has, or out of theirs to right
  // after it: the section stays where it was.
  const setCardsArea = (ids: readonly string[], area: string | null) =>
    mutateLayout((prev) => {
      const list = [...prev.sections];
      const moving = list.filter((w) => ids.includes(w.id) && (w.area ?? null) !== area);
      for (const w of area ? moving : moving.toReversed()) {
        const from = list.indexOf(w);
        list.splice(from, 1);
        const beside = (x: LayoutWidget) => x.area === (area ?? w.area);
        const shown = list.findLastIndex((x) => beside(x) && !x.hidden);
        const last = shown < 0 ? list.findLastIndex(beside) : shown;
        list.splice(last < 0 ? from : last + 1, 0, inArea(w, area));
      }
      return { ...prev, sections: list };
    });
  // A new section of these cards, where the first of them is.
  const makeArea = (ids: readonly string[]): string => {
    const id = newAreaId(latestRef.current.areas);
    mutateLayout((prev) => ({
      ...prev,
      areas: [...(prev.areas ?? []), { id, title: NEW_AREA_TITLE }],
      sections: prev.sections.map((w) => (ids.includes(w.id) ? inArea(w, id) : w)),
    }));
    return id;
  };
  const editArea = (id: string, edit: (a: Area) => Area) => mutateLayout((prev) => ({ ...prev, areas: prev.areas?.map((a) => (a.id === id ? edit(a) : a)) }));
  // The section gone, and its cards where they were.
  const dropArea = (id: string) => mutateLayout((prev) => ({ ...prev, sections: prev.sections.map((w) => (w.area === id ? inArea(w, null) : w)) }));
  // A phone back to the board's own order, with every card.
  const resetPhone = () => {
    setPicked("phone");
    mutateLayout((prev) => ({ ...prev, phone: undefined }));
  };
  // A card new to the board, after another or at the end: on a wide screen,
  // and on a phone beside the same one where it's arranged on its own. A copy
  // of one a phone leaves out is left out too.
  const placeNew = (row: LayoutWidget, after: string | null, copy = false) =>
    mutateLayout((prev) => {
      const put = <T,>(list: T[], at: number, item: T) => [...list.slice(0, at), item, ...list.slice(at)];
      const rest = prev.sections.filter((w) => w.id !== row.id);
      const at = rest.findIndex((w) => w.id === after);
      // After a card of a section it's in the section too (#829).
      const next = { ...prev, sections: put(rest, at < 0 ? rest.length : at + 1, inArea({ ...row, hidden: false }, rest[at]?.area ?? null)) };
      const there = (prev.phone ?? []).findIndex((r) => r.widget === after);
      if (prev.phone && there >= 0) next.phone = put(prev.phone, there + 1, copy ? { ...prev.phone[there], widget: row.id } : { widget: row.id });
      return next;
    });
  // Per-widget edits match on the instance id, so two widgets of a type stay
  // independent.
  const editWidget = (key: string, edit: (w: LayoutWidget) => LayoutWidget) =>
    mutateSections((sections) => sections.map((w) => (w.id === key ? edit(w) : w)));
  // An optional key set, or dropped when undefined so the stored entry stays
  // clean.
  function withOptional<K extends "cards" | "height">(w: LayoutWidget, key: K, value: LayoutWidget[K]) {
    const rest = { ...w };
    if (value !== undefined) rest[key] = value;
    else delete rest[key];
    return rest;
  }
  // A size, and Hide, go to every selected card when it's one of several
  // (#830), as one change.
  const editSelected = (key: string, edit: (w: LayoutWidget) => LayoutWidget) => {
    const ids = selection.length > 1 && selection.includes(key) ? selection : [key];
    mutateSections((sections) => sections.map((w) => (ids.includes(w.id) ? edit(w) : w)));
  };
  // Every selected card a step of its own up or down, so ones of different
  // sizes stay different. `sizeOf` measures a card with no height set.
  const stepSelected = (kind: "span" | "height", dir: 1 | -1, sizeOf: (id: string) => number) => {
    const next = new Map(
      selection.map((id) => {
        const w = latestRef.current.sections.find((x) => x.id === id);
        if (!w) return [id, {}];
        if (kind === "span") return [id, { span: spanWithin(w.span + dir, w.span, w.type) }];
        const from = (w.height ?? sizeOf(id)) / WIDGET_HEIGHT_STEP;
        const to = (dir > 0 ? Math.floor(from + 0.01) + 1 : Math.ceil(from - 0.01) - 1) * WIDGET_HEIGHT_STEP;
        return [id, { height: Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, to)) }];
      })
    );
    mutateSections((sections) => sections.map((w) => ({ ...w, ...next.get(w.id) })));
  };
  // `from`: the width a drag took it from, which it may go back to in the same
  // go, however narrow for its kind (#1481).
  const setWidgetSpan = (key: string, span: number, from?: number) =>
    editSelected(key, (w) => ({ ...w, span: spanWithin(span, (w.id === key && from) || w.span, w.type) }));
  // Cards per row for the card-grid widgets; undefined returns to auto.
  const setWidgetCards = (key: string, cards: number | undefined) =>
    editWidget(key, (w) => withOptional(w, "cards", cards));
  // Explicit height (px) for any widget; undefined clears it back to auto.
  const setWidgetHeight = (key: string, height: number | undefined) =>
    editSelected(key, (w) => withOptional(w, "height", height));
  // Extra space (px) on one side of a widget; undefined/0 clears that side. An
  // emptied `space` object is dropped so stored entries stay clean (like cards).
  const setWidgetSpace = (key: string, side: SpaceSide, value: number | undefined) =>
    editWidget(key, (w) => {
      const nextSpace = { ...(w.space ?? {}) };
      if (value) nextSpace[side] = value;
      else delete nextSpace[side];
      const rest = { ...w };
      if (Object.keys(nextSpace).length > 0) rest.space = nextSpace;
      else delete rest.space;
      return rest;
    });
  const setScale = (next: number) => mutateLayout((prev) => ({ ...prev, scale: next }));
  const setGap = (next: number) => mutateLayout((prev) => ({ ...prev, gap: next }));
  const setTopGap = (next: number) => mutateLayout((prev) => ({ ...prev, topGap: next }));
  const toggleWidgetHidden = (key: string) => {
    const hidden = !cardsOn(device, latestRef.current).find((w) => w.id === key)?.hidden;
    editSelected(key, (w) => ({ ...w, hidden }));
  };
  // Toggle the section heading. Stored only when off (the key is dropped when
  // turning it back on) so entries stay clean, like `cards`.
  const toggleWidgetLabel = (key: string) =>
    editWidget(key, (w) => {
      if (!w.hideLabel) return { ...w, hideLabel: true };
      const rest = { ...w };
      delete rest.hideLabel;
      return rest;
    });
  const { beginGesture, endGesture, group } = history;
  const startRef = useRef<EditableLayout | null>(null);
  const gesture = useMemo(
    () => ({
      begin: () => {
        beginGesture();
        dragging.current = true;
        startRef.current = latestRef.current;
        setGestureStart(latestRef.current);
      },
      restore: () => {
        const start = startRef.current;
        if (!start || latestRef.current === start) return;
        latestRef.current = start;
        setLayout(start);
      },
      end: () => {
        endGesture(latestRef.current);
        dragging.current = false;
        setGestureStart(null);
      },
      group,
    }),
    [beginGesture, endGesture, group]
  );
  const clearHistory = history.clear;

  const selectedRef = useRef(selectedId);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  // A widget deleted for good (#318): gone from the arrangement, from every
  // undo and redo step and from what Revert restores, so nothing can put back
  // a row naming it. Not an undo step itself, and not a change to save: the
  // delete already took its rows off every board.
  const { rewrite } = history;
  const forgetWidget = useCallback(
    (id: string) => {
      const without = (l: EditableLayout): EditableLayout => {
        const phone = l.phone?.filter((r) => r.widget !== id);
        const sections = l.sections.filter((w) => w.id !== id);
        return { ...l, sections, phone: phone?.length ? phone : undefined, areas: areasUsed(l.areas, sections) };
      };
      // The server's list has lost it too.
      loadedRef.current = without(loadedRef.current);
      const next = without(latestRef.current);
      latestRef.current = next;
      startFrom(without(entryRef.current));
      rewrite(without, next);
      setLayout(next);
      setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : s));
    },
    [rewrite, startFrom]
  );

  // A widget just created from the palette (#303), into the tray as a hidden
  // row — the mirror of forgetWidget: in the arrangement, in every undo and
  // redo step and in what Revert restores, and not an undo step itself. The
  // caller then records its placement, so Undo right after adding takes back
  // only that and leaves the widget in the tray, where it can be reached,
  // rather than making it vanish until a reload (#400). Not a change to save
  // either: a widget in none of a board's rows already resolves to a hidden
  // one.
  const adopted = useRef(new Set<string>());
  const adoptWidget = useCallback(
    (row: LayoutWidget) => {
      adopted.current.add(row.id);
      // In its section (#829) where there is one: a step back can be to before
      // it was made.
      const withRow = (l: EditableLayout) =>
        l.sections.some((w) => w.id === row.id)
          ? l
          : { ...l, sections: [...l.sections, { ...inArea(row, l.areas?.some((a) => a.id === row.area) ? row.area! : null), hidden: true }] };
      const next = withRow(latestRef.current);
      latestRef.current = next;
      startFrom(withRow(entryRef.current));
      rewrite(withRow, next);
      setLayout(next);
    },
    [rewrite, startFrom]
  );

  // Leaving for a look at the board as a visitor, to come back to this.
  const { snapshot } = history;
  const keepSession = useCallback(
    () => keepEditorSession(boardId, latestRef.current, { entry: entryRef.current, ...snapshot(), selected: selectedRef.current, scroll: window.scrollY, device }),
    [boardId, snapshot, device]
  );

  // Whether it closed (#1389): not while a change made elsewhere waits for
  // a choice, nor while what failed to save is tried again, after which it
  // closes or asks. `keep`: left for Customize's Just for me, to come back
  // to: Undo, Redo and what Revert goes back to are kept for it, as for a
  // look as a visitor (#1206), where Done lets them go (#1389's try-out).
  const finishLayout = useCallback((keep: boolean): boolean => {
    goingRef.current = null;
    if (newerRef.current) return toChoice();
    if (failedRef.current) {
      leavingKeepsRef.current = keep;
      setLeaving(true);
      saveNowRef.current();
      return false;
    }
    // Kept before the history goes, with nothing picked: the keyboard comes
    // back to the switch, not to a card. For this page, which stays where
    // it's scrolled.
    if (keep) keepEditorSession(boardId, latestRef.current, { entry: entryRef.current, ...snapshot(), selected: null, scroll: null, device }, { thisPage: true });
    else dropEditorSession();
    setAsked(false);
    setLeaving(false);
    setEditing(false);
    setPicked(null);
    setSelectedId(null);
    clearHistory();
    // A gesture still open as edit mode ends (its handle unmounted under a
    // captured pointer) must not leave the autosave watching a frozen value
    // for the rest of the page session (#400).
    dragging.current = false;
    setGestureStart(null);
    // Drop a stale ?edit=1 (the deep link from admin Settings) so a reload
    // doesn't reopen the editor.
    if (window.location.search.includes("edit="))
      router.replace(window.location.pathname, { scroll: false });
    return true;
  }, [setEditing, router, clearHistory, setSelectedId, boardId, snapshot, device]);
  // To another page: another board from the menu, a link, or Back. As Done
  // does, what failed to save is tried again first, and it's asked whether to
  // go without it; it was lost without a word (#1392). Whether it went.
  const leaveLayout = useCallback((go: () => void): boolean => {
    if (editingRef.current && newerRef.current) return toChoice();
    if (!editingRef.current || (!failedRef.current && !leavingRef.current)) {
      go();
      return true;
    }
    goingRef.current = go;
    if (!leavingRef.current) {
      setLeaving(true);
      saveNowRef.current();
    }
    return false;
  }, []);
  // A card's settings first, open beside it (#1392).
  const finishEditing = useCallback((keep: boolean) => leaveSettings(() => finishLayout(keep)), [leaveSettings, finishLayout]);
  const leaveFor = useCallback((go: () => void) => leaveSettings(() => leaveLayout(go)), [leaveSettings, leaveLayout]);
  const doneEditing = useCallback(() => finishEditing(false), [finishEditing]);
  const leaveEditing = useCallback(() => finishEditing(true), [finishEditing]);

  // Once the save it waited for has settled: out, or asked.
  const heard = leaving && saveStatus !== "saving";
  useEffect(() => {
    if (!heard) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLeaving(false);
    if (saveStatus === "error") return setAsked(true);
    const go = goingRef.current;
    goingRef.current = null;
    if (go) go();
    else finishLayout(leavingKeepsRef.current);
  }, [heard, saveStatus, finishLayout]);
  // The board as it's stored, without what couldn't be saved. A card made
  // since is stored too, and waits in the tray as it would after a reload.
  const leaveUnsaved = useCallback(() => {
    dirtyRef.current = false;
    failedRef.current = false;
    const stored = loadedRef.current;
    const made = latestRef.current.sections
      .filter((w) => adopted.current.has(w.id) && !stored.sections.some((s) => s.id === w.id))
      .map((w) => ({ ...inArea(w, null), hidden: true }));
    const next = made.length > 0 ? { ...stored, sections: [...stored.sections, ...made] } : stored;
    latestRef.current = next;
    setLayout(next);
    // Its steps were to and from what's gone.
    clearHistory();
    const go = goingRef.current;
    goingRef.current = null;
    if (!go) return void doneEditing();
    setAsked(false);
    go();
  }, [doneEditing, clearHistory]);
  const unsaved = editing && failing;
  useHeldPage(unsaved || (editing && (leaving || settingsHeld)), leaveFor);
  useEffect(() => {
    if (!unsaved) return;
    // The browser asks before a reload, or the tab's closing, loses it.
    const ask = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  // Editing hotkeys: Ctrl/Cmd+Z undoes the last layout change, and
  // Ctrl/Cmd+Shift+Z or Ctrl+Y redoes it — except in a text field, which
  // keeps its own undo, and not during a gesture (#424). Escape deselects
  // the selected card, and with none selected exits edit mode like Done —
  // unless a layered surface should eat it first (an open More popover, the
  // reset confirm dialog), whose own handlers close it.
  // Capture phase, so the open-popover check runs before those document-level
  // handlers have closed anything.
  useEffect(() => {
    if (!editing) return;
    function onKeyDown(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y") && !inTextField(e.target)) {
        // Prevented even mid-gesture, when undoLast and redoLast stand
        // down themselves (#424, #432), so the browser's own undo doesn't
        // run instead.
        e.preventDefault();
        if (key === "z" && !e.shiftKey) undoLast();
        else redoLast();
        return;
      }
      if (e.key === "Escape") {
        // A drag's own Escape cancels it; both listeners are capture-phase
        // on window, so this one can't be stopped and has to stand down
        // itself (#400).
        if (dragging.current) return;
        // A layered surface closes first, on its own Escape: a card's More
        // menu, the widget settings panel, the add-widget palette, the boards
        // menu (#303), the toolbar's Size and spacing (#746). A resize drag
        // puts the card back on its own (#1211).
        if (
          document.querySelector(
            "details[data-editor-more][open], [data-widget-panel], [data-widget-palette], [data-boards-menu], [data-editor-sizes], [data-editor-resizing]"
          )
        )
          return;
        if (document.querySelector('[role="alertdialog"]')) return;
        // Nor on the question whether to leave, which it answers.
        if (e.target instanceof Element && e.target.closest("[data-unsaved]")) return;
        // A section's title half typed (#829) goes back to what it was.
        if (e.target instanceof Element && e.target.matches("[data-typed]")) return;
        const selected = selectedRef.current;
        if (selected) {
          e.preventDefault();
          setSelectedId(null);
          // Back to the card, from its toolbar (which goes away).
          gridRef.current
            ?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(selected)}"]`)
            ?.focus({ preventScroll: true });
          return;
        }
        doneEditing();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [editing, undoLast, redoLast, doneEditing, gridRef, setSelectedId]);

  return {
    layout,
    device,
    // Another screen has its own order, and maybe not the card selected.
    setDevice: (next: Device) => {
      setPicked(next);
      setSelectedId(null);
    },
    cards: cardsOn(device, layout),
    // To another board's editor, from the menu of boards.
    switchBoard: () => {
      nextOnPhone = device === "phone";
    },
    resetPhone,
    placeNew,
    setCardsArea,
    makeArea,
    editArea,
    dropArea,
    canUndo,
    canRedo,
    canRevert: useMemo(() => !sameValue(layout, entry), [layout, entry]),
    undoLast,
    redoLast,
    gesture,
    dragging,
    selectedId,
    selection,
    select: setSelectedId,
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
    unsaved: unsaved && asked && !leaving,
    stay,
    leaveFor,
    leaveUnsaved,
    newer: newer !== null,
    takeNewer,
    keepMine,
    keepSession,
  };
}
