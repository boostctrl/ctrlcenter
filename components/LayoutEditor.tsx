"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  GRID_COLUMNS,
  leastSpan,
  spanWithin,
  MAX_CARD_COLUMNS,
  MIN_WIDGET_HEIGHT,
  MAX_WIDGET_HEIGHT,
  DEFAULT_WIDGET_HEIGHT,
  MAX_WIDGET_SPACE,
  WIDGET_SPACE_STEP,
  MIN_GRID_GAP,
  MAX_GRID_GAP,
  GRID_GAP_STEP,
  MIN_TOP_GAP,
  MAX_TOP_GAP,
  TOP_GAP_STEP,
  MIN_UI_SCALE,
  MAX_UI_SCALE,
  UI_SCALE_STEP,
  SPACE_SIDES,
  WIDTH_PRESETS,
  type LayoutWidget,
  type SpaceSide,
} from "@/lib/layout";
import { buttonClasses } from "@/lib/buttons";
import { MoveButtons } from "./admin/ui";
import { useConfirm } from "./admin/Confirm";
import { SaveStatus, failedWhy, type SaveState } from "./admin/useAutosave";
import { LeaveWithout, TryAgain } from "./Unsaved";
import { BOARD_SHIFTED, bringIntoSight } from "./inSight";
import { useSizedBox } from "./widgets/SizedCell";
import { useIsLarge } from "./useIsLarge";
import { useDragResize, fillSpan, levelHeights, naturalHeight, stepHeight, CORNERS, type Corner, type ResizeDrag } from "./useDragResize";

// Where each diagonal handle sits, just off the card's corner, with the
// cursor for its diagonal.
const CORNER_CLASSES: Record<Corner, string> = {
  "top-left": "-top-[13px] -left-[13px] cursor-nwse-resize",
  "top-right": "-top-[13px] -right-[13px] cursor-nesw-resize",
  "bottom-left": "-bottom-[13px] -left-[13px] cursor-nesw-resize",
  "bottom-right": "-right-[13px] -bottom-[13px] cursor-nwse-resize",
};
import { useUndoGesture } from "./useUndoHistory";

const stepBtn =
  "marks-chosen px-2 py-1 text-ink-60 transition-colors select-none touch-none hover:bg-fg/10 hover:text-fg disabled:pointer-events-none disabled:opacity-30 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:px-3";

// Press-and-hold auto-repeat for a stepper button (#102): a click steps once
// as before; holding the button repeats the step after a short delay, so
// touch and keyboard users aren't stuck clicking 16 times to walk a span
// across the grid. The action and its range guard live in a ref so every
// repeat sees the latest values (the props change on each step), and the
// guard stops the timer at the range's end. Spread the returned handlers on
// the button INSTEAD of an onClick.
const HOLD_DELAY_MS = 400;
const HOLD_REPEAT_MS = 60;

function useHoldRepeat(action: () => void, canRun: boolean) {
  // A hold is one undo step (#314), however many repeats it fires.
  const gesture = useUndoGesture();
  const live = useRef({ action, canRun });
  useEffect(() => {
    live.current = { action, canRun };
  });
  const timers = useRef<{ delay?: number; interval?: number; fired: boolean; holding?: boolean }>(
    { fired: false }
  );

  const stop = useCallback(() => {
    window.clearTimeout(timers.current.delay);
    window.clearInterval(timers.current.interval);
    timers.current.delay = timers.current.interval = undefined;
    // Only the gesture this hold opened: a stepper unmounting mid-drag (the
    // height stepper moves into More as a resize narrows the card) mustn't
    // close a resize gesture.
    if (timers.current.holding) gesture.end();
    timers.current.holding = false;
  }, [gesture]);
  useEffect(() => stop, [stop]);

  const start = useCallback(() => {
    stop();
    gesture.begin();
    timers.current.holding = true;
    timers.current.fired = false;
    timers.current.delay = window.setTimeout(() => {
      timers.current.interval = window.setInterval(() => {
        if (!live.current.canRun) {
          stop();
          return;
        }
        timers.current.fired = true;
        live.current.action();
      }, HOLD_REPEAT_MS);
    }, HOLD_DELAY_MS);
  }, [stop, gesture]);

  return {
    // Capture the pointer for the duration of the hold: each step can move
    // the button under the stationary pointer (widening a card shifts its
    // whole control strip), which would otherwise fire pointerleave and kill
    // the hold after one repeat.
    onPointerDown: (e: React.PointerEvent) => {
      // A pointer that isn't active (a synthetic press) makes capture throw;
      // the hold still works without it.
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {}
      start();
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // The click that follows releasing a hold must not step once more; a
    // plain click (or Enter/Space) steps exactly once.
    onClick: () => {
      if (timers.current.fired) {
        timers.current.fired = false;
        return;
      }
      live.current.action();
    },
  };
}

// A −/value/+ stepper group, optionally with a trailing Auto button. A button
// that's done its last step, or Auto, which goes away, hands the keyboard to
// the one beside it, where it had been dropped to the page (#1211).
function StepGroup({
  display,
  title,
  decLabel,
  incLabel,
  onDec,
  onInc,
  canDec,
  canInc,
  auto,
}: {
  display: ReactNode;
  title?: string;
  decLabel: string;
  incLabel: string;
  onDec: () => void;
  onInc: () => void;
  canDec: boolean;
  canInc: boolean;
  auto?: { label: string; onClick: () => void } | false;
}) {
  const holdDec = useHoldRepeat(onDec, canDec);
  const holdInc = useHoldRepeat(onInc, canInc);
  const decRef = useRef<HTMLButtonElement>(null);
  const incRef = useRef<HTMLButtonElement>(null);
  // Held down, the key that was on its way repeats on the button it was handed
  // to, and would undo what it did: it's let up first.
  const handed = useRef(false);
  const hand = (to: HTMLButtonElement | null) => {
    handed.current = true;
    to?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!e.repeat) handed.current = false;
    else if (handed.current) e.preventDefault();
  };
  useLayoutEffect(() => {
    const on = document.activeElement;
    if (!canDec && on === decRef.current) hand(incRef.current);
    else if (!canInc && on === incRef.current) hand(decRef.current);
  }, [canDec, canInc]);
  return (
    <div
      className="flex shrink-0 items-center justify-between overflow-hidden rounded-lg border border-fg/10"
      title={title}
    >
      <button
        ref={decRef}
        type="button"
        aria-label={decLabel}
        disabled={!canDec}
        data-undo-merge
        onKeyDown={onKeyDown}
        {...holdDec}
        className={stepBtn}
      >
        −
      </button>
      <span className="px-1 text-ink-70 tabular-nums">{display}</span>
      <button
        ref={incRef}
        type="button"
        aria-label={incLabel}
        disabled={!canInc}
        data-undo-merge
        onKeyDown={onKeyDown}
        {...holdInc}
        className={stepBtn}
      >
        +
      </button>
      {auto && (
        <button
          type="button"
          aria-label={auto.label}
          // After it, not before: from a stepper's button it would be taken
          // for one more of its steps, and undone with them.
          onClick={() => {
            flushSync(auto.onClick);
            hand(incRef.current?.disabled ? decRef.current : incRef.current);
          }}
          className={`${stepBtn} self-stretch border-l border-fg/10 text-[10px] tracking-wide uppercase`}
        >
          Auto
        </button>
      )}
    </div>
  );
}

// Arrow + accessible name for each spacing side, in SPACE_SIDES order.
const SIDE_META: Record<SpaceSide, { arrow: string; name: string }> = {
  top: { arrow: "↑", name: "above" },
  right: { arrow: "→", name: "right of" },
  bottom: { arrow: "↓", name: "below" },
  left: { arrow: "←", name: "left of" },
};

// The per-card "More" popover: a native <details> for the disclosure basics,
// plus the app's standard popover manners (as the site bar's menu has) — close on outside
// click and Escape. Without them the menu only closes by re-clicking its own
// summary, so several can pile up and an open one overlaps the card beside it
// (#100).
export function MoreMenu({ children, up = false, label = "More" }: { children: ReactNode; up?: boolean; label?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Upwards there's as much room as there is over the editor's bar, which on
  // a phone held sideways is less than the menu's height: it scrolls. One that
  // opens under its button goes over it where the editor's bar would cover
  // its end, if there's more room there.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    if (up) {
      menu.style.maxHeight = `${Math.max(96, menu.getBoundingClientRect().bottom - 8)}px`;
      return;
    }
    menu.style.maxHeight = "";
    // By its button's right, and whole: beside the picture of a phone that can
    // be close to the window's edge.
    menu.style.right = "";
    menu.style.right = `${Math.min(0, menu.getBoundingClientRect().left - 8)}px`;
    const button = ref.current!.getBoundingClientRect();
    const under = (document.querySelector("[data-editor-bar]")?.getBoundingClientRect().top ?? window.innerHeight) - button.bottom - 12;
    const over = button.top - 12;
    const fits = menu.offsetHeight <= under;
    menu.dataset.over = String(!fits && over > under);
    if (!fits) menu.style.maxHeight = `${Math.max(96, over, under)}px`;
  });
  useEffect(() => {
    if (!open) return;
    const close = () => {
      if (ref.current) ref.current.open = false;
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The keyboard goes back to the button from what closes under it.
      if (menuRef.current?.contains(document.activeElement)) ref.current?.querySelector("summary")?.focus();
      close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <details
      ref={ref}
      data-editor-more
      // Docked, its menu hangs from the editor's bar, over the whole of it: by
      // its button, which can wrap to the row's start, it ran off the screen.
      className={`shrink-0 ${up ? "" : "relative"}`}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center rounded-lg border border-fg/10 px-2 py-1 text-ink-60 transition-colors hover:bg-fg/10 hover:text-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      <div
        ref={menuRef}
        // Over the names of the cards it opens across. Wider under a finger,
        // whose steppers are.
        className={`absolute z-30 flex w-56 pointer-coarse:w-80 pointer-coarse:max-w-[calc(100vw-1.5rem)] flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-fg/10 bg-[var(--background)] p-3 shadow-lg ${
          up ? "right-3 bottom-full mb-1" : "top-full right-0 mt-1 data-[over=true]:top-auto data-[over=true]:bottom-full data-[over=true]:mt-0 data-[over=true]:mb-1"
        }`}
      >
        {children}
      </div>
    </details>
  );
}

// Where a selected card's toolbar docks on small screens: a slot in the
// bottom editor bar (EditToolbar renders it).
export const SELECTION_SLOT_ID = "layout-selection-slot";


// Where a card moved up or down a row lands (#796): the place of the card
// drawn above or below it, overlapping it across, the nearest; failing
// that, the nearest one that way at all. On a phone the grid is one
// column, and that's the card before or after. Without a layout to read (a
// test's document), one place in the order.
export function cardAcross(frame: HTMLElement, index: number, dir: 1 | -1): number | undefined {
  const cards = frame.parentElement ? [...frame.parentElement.querySelectorAll<HTMLElement>(":scope > [data-widget-id], :scope > [data-area-id]")] : [];
  const r = frame.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return index + dir;
  let best: { at: number; gap: number; across: number; overlaps: boolean } | undefined;
  cards.forEach((card, at) => {
    if (card === frame) return;
    const b = card.getBoundingClientRect();
    // Wholly above or below this one.
    const gap = dir > 0 ? b.top - r.bottom : r.top - b.bottom;
    if (gap < -1) return;
    const overlaps = Math.min(b.right, r.right) - Math.max(b.left, r.left) > 0;
    const across = Math.abs(b.left + b.width / 2 - (r.left + r.width / 2));
    const better =
      !best ||
      (overlaps && !best.overlaps) ||
      (overlaps === best.overlaps && (gap < best.gap - 1 || (Math.abs(gap - best.gap) <= 1 && across < best.across)));
    if (better) best = { at, gap, across, overlaps };
  });
  return best?.at;
}

// One widget cell in the editor (#313). Unselected it is the live card plus a
// thin outline and a small name tag floating over its top-right corner —
// nothing in the flow changes, so the editor packs exactly like the live
// page. The cell is a focusable group: Tab moves between cards, a click or
// Enter/Space selects one, and then
// - one compact toolbar (move, width and Fill, height, More, Hide) floats
//   over the page above or below the card, or docks into the bottom editor
//   bar on small screens;
// - the resize handles on its edges take a drag or arrow keys;
// - arrow keys move the card one place, Shift+arrows resize it (left/right
//   width, up/down height), and Escape deselects (useLayoutEditor).
// The content is inert: links and fields in it can't take focus or clicks.
// Hidden and empty widgets live in the Dashboard's tray instead.
export function WidgetFrame({
  widget,
  label,
  index,
  count,
  cellClass,
  node,
  effectiveCards,
  titled,
  sizedOnPhones = true,
  yours,
  kept = null,
  onPhone = false,
  offPhone = false,
  previewStyle,
  previewClass,
  previewClip = false,
  fills = false,
  selected,
  together = 1,
  lead = selected,
  mixed,
  onStep,
  adding = false,
  onAdding,
  onSelect,
  onDuplicate,
  cantCopy,
  copying = false,
  problem,
  onAnnounce,
  onMove,
  onMoveTo,
  onSpan,
  onCards,
  onHeight,
  onSpace,
  onToggleHidden,
  onToggleLabel,
  onConfigure,
  onGrab,
  clickEndsDrag,
  placeholder = false,
  away = false,
  leaving = false,
  moving = false,
  landed = false,
  sections,
}: {
  widget: LayoutWidget;
  // Display name for this entry — the instance's title, else its type's
  // label, numbered when several share it. The per-widget callbacks key on
  // the instance id, not the type.
  label: string;
  index: number;
  count: number;
  cellClass: string;
  node: ReactNode;
  // Cards per row the widget renders right now (override, else span-derived).
  // Only the card-grid widgets pass one; it gates the stepper and anchors the
  // first −/+ step so adjusting from "Auto" starts at what's on screen.
  effectiveCards?: number;
  // Whether the widget has a section heading that can be toggled off.
  titled: boolean;
  // What it shows is the admin's own, not everyone's (#1206: their favorites):
  // its tag says so, and its toolbar this about it.
  yours?: ReactNode;
  // What of it isn't for a visitor (#1250), which its tag says.
  kept?: { tag: string; all: string } | null;
  // It's a phone's view being arranged (#828): its place there, and whether
  // it's there. What else its toolbar has is the card's on every screen.
  onPhone?: boolean;
  // A phone leaves it out, which its tag says on a wide screen.
  offPhone?: boolean;
  // The live cell's height style and classes, on the content box.
  previewStyle?: React.CSSProperties;
  previewClass: string;
  // The content goes in a .widget-clip box, as the live cell's does (#354).
  previewClip?: boolean;
  // Whether it may take a tablet's whole row (tabletPlaces, #1173).
  fills?: boolean;
  // Its height is kept on a small screen too (widgets/sizing.ts).
  sizedOnPhones?: boolean;
  selected: boolean;
  // How many cards are selected with it (#830), itself among them. What's done
  // to one is done to them all, and only the last picked, the `lead`, has the
  // controls.
  together?: number;
  lead?: boolean;
  // Whether those selected differ in width or height, and whether any can go
  // narrower or wider; and one step for each of them, from its own.
  mixed?: { span: boolean; height: boolean; narrower: boolean; wider: boolean };
  onStep?: (kind: "span" | "height", dir: 1 | -1) => void;
  // Whether a plain press adds to the selection, for a touch screen, which
  // has no Shift to hold.
  adding?: boolean;
  onAdding: (on: boolean) => void;
  // `add`: beside what's selected already, or no longer.
  onSelect: (key: string, add?: boolean) => void;
  // A copy of it, right after it (#830), or of each of them when several are
  // selected, together after the last (#1313).
  onDuplicate: (key: string) => void;
  // Why it can't be copied, when the site has all of its kind it can; and
  // what went wrong when it was tried.
  cantCopy?: string;
  copying?: boolean;
  problem?: string;
  // Say something through the editor's live region: now, or with what it's
  // of, once that has stopped changing (useAnnouncer).
  onAnnounce: (message: string, of?: string) => void;
  onMove: (from: number, to: number) => void;
  // To the top or the end of the board, or of its section.
  onMoveTo: (end: "top" | "end") => void;
  onSpan: (key: string, span: number, from?: number) => void;
  onCards: (key: string, cards: number | undefined) => void;
  onHeight: (key: string, height: number | undefined) => void;
  onSpace: (key: string, side: SpaceSide, value: number | undefined) => void;
  onToggleHidden: (key: string) => void;
  onToggleLabel: (key: string) => void;
  // Open the widget's settings beside the page (#303).
  onConfigure: (key: string) => void;
  // A press on the card, which becomes a move drag past the slop or after a
  // long press (usePointerReorder, #312).
  onGrab: (e: React.PointerEvent<HTMLDivElement>) => void;
  // Whether the click now arriving ends a drag (and so selects nothing).
  clickEndsDrag: () => boolean;
  // The slot this card would land in while it's being dragged: the card,
  // invisible but holding its exact size, inside a dashed outline.
  placeholder?: boolean;
  // Being dragged somewhere its cell isn't (another section, #829), where a
  // placeholder of its own stands: this one stays in the page unseen, as a
  // finger's drag ends when what it pressed is taken away.
  away?: boolean;
  // Held over the tray beside it, which it would go to: it has no slot.
  leaving?: boolean;
  // Some card is being dragged: toolbars and handles stand down.
  moving?: boolean;
  // Just shown from the tray (#315): outlined for a moment.
  landed?: boolean;
  // The ways into a section and out of one (#829), for its menu, or its own
  // when it's several cards'.
  sections?: ReactNode;
}) {
  const key = widget.id;
  const many = together > 1;
  // What the controls act on, as they're named and said.
  const who = many ? `${together} cards` : label;
  const isLarge = useIsLarge();
  const widths = isLarge && !onPhone;
  // As a width is, a height is offered only where this screen keeps it.
  const sizes = !onPhone && (isLarge || sizedOnPhones);
  const gesture = useUndoGesture();
  const { frameRef, previewRef, drag, widthHandle, heightHandle, cornerHandle } = useDragResize(
    {
      span: widget.span,
      height: widget.height,
      onSpan: (span, from) => onSpan(key, span, from),
      onHeight: (height) => onHeight(key, height),
    }
  );
  useSizedBox(previewRef);
  // How wide the empty space beside it would make it, which its own width and
  // the cards around it change: read once the board is laid out, at every
  // render. Fill row shows when that's wider than it is.
  const [fillTo, setFillTo] = useState(widget.span);
  // How tall it is while its height is automatic, which its slider says.
  const [stands, setStands] = useState(DEFAULT_WIDGET_HEIGHT);
  const measure = () => {
    if (frameRef.current && lead && widths) setFillTo(fillSpan(frameRef.current));
    if (previewRef.current && sizes && widget.height === undefined) setStands(Math.round(previewRef.current.getBoundingClientRect().height));
  };
  useLayoutEffect(measure);
  // A keyboard move re-inserts the cell in the DOM, which drops its focus;
  // take it back once the move has rendered. One by its buttons keeps theirs,
  // and on a phone had gone past the foot of the screen (#1250).
  const moved = useRef<"keys" | "buttons" | null>(null);
  useEffect(() => {
    const by = moved.current;
    if (!by) return;
    moved.current = null;
    if (by === "keys") frameRef.current?.focus({ preventScroll: true });
    if (frameRef.current) bringIntoSight(frameRef.current, by === "buttons");
  });
  const step = (from: number, to: number) => {
    moved.current = "buttons";
    onMove(from, to);
  };

  // Another width or height can put its foot behind the editor's bar (#1259).
  const size = `${widget.span}/${widget.height}`;
  const sizeBefore = useRef(size);
  useEffect(() => {
    if (sizeBefore.current === size || drag) return;
    sizeBefore.current = size;
    if (lead && frameRef.current) bringIntoSight(frameRef.current, true);
  }, [size, drag, lead, frameRef]);

  type Say = (text: string) => void;
  const sayHeight: Say = (text) => onAnnounce(text, `height:${key}`);
  const spanTo = (n: number, say: Say = (text) => onAnnounce(text, `width:${key}`)) => {
    const next = spanWithin(n, widget.span, widget.type);
    if (next === widget.span && !mixed?.span) return;
    onSpan(key, next);
    say(`${who} width ${next} of ${GRID_COLUMNS} columns`);
  };
  const autoHeight = (say: Say = sayHeight) => {
    onHeight(key, undefined);
    say(`${who} height automatic`);
  };
  // One step taller or shorter, from "Auto" by what's on screen, stopping
  // level with a card beside it (#1211). Below the least height that can be
  // set is a shorter card's own, automatic; past the range's ends, nothing.
  const canStep = (dir: 1 | -1) =>
    mixed ? (dir > 0 ? mixed.wider : mixed.narrower) : spanWithin(widget.span + dir, widget.span, widget.type) !== widget.span;
  const spanBy = (dir: 1 | -1, say?: Say) => {
    if (!many || !onStep) return spanTo(widget.span + dir, say);
    onStep("span", dir);
    (say ?? ((text) => onAnnounce(text, `width:${key}`)))(`${who} one column ${dir > 0 ? "wider" : "narrower"}`);
  };
  const heightBy = (dir: 1 | -1, say: Say = sayHeight) => {
    if (many && onStep) {
      onStep("height", dir);
      say(`${who} a step ${dir > 0 ? "taller" : "shorter"}`);
      return;
    }
    const frame = frameRef.current;
    const preview = previewRef.current;
    const from = widget.height ?? preview?.getBoundingClientRect().height ?? DEFAULT_WIDGET_HEIGHT;
    const level = frame ? levelHeights(frame) : [];
    const next = stepHeight(from, dir, level);
    if (next !== undefined) {
      onHeight(key, next);
      say(`${who} height ${next} pixels${level.includes(next) ? ", level with a card beside it" : ""}`);
    } else if (dir < 0 && widget.height !== undefined && preview && naturalHeight(preview) < widget.height) autoHeight(say);
    else say(`${label} is as ${dir > 0 ? "tall" : "short"} as it goes`);
  };

  // With Shift, Ctrl or Cmd, beside what's selected (#830).
  const pick = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    e.shiftKey || e.ctrlKey || e.metaKey ? onSelect(key, true) : onSelect(key);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    // Only keys aimed at the card itself — not its toolbar or handles.
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(e);
      return;
    }
    if (!selected || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir =
      e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    if (!e.shiftKey) {
      // Left and Right go one place in the order; Up and Down to the place
      // of the card drawn above or below (#796), where Down had moved it one
      // place along, often sideways.
      const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
      const to = vertical && frameRef.current ? cardAcross(frameRef.current, index, dir) : index + dir;
      // One of several at the end of the page: the others may still move.
      if (!many && (to === undefined || to < 0 || to >= count)) {
        onAnnounce(`${label} can’t go further ${e.key.slice("Arrow".length).toLowerCase()}${widget.area ? " in its section" : ""}`);
        return;
      }
      if (to === undefined || to === index) return;
      moved.current = "keys";
      onMove(index, to);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      // Here a card is as wide as the screen's own columns make it.
      if (!widths) {
        if (!onPhone) onAnnounce("Set widths on a larger screen");
        return;
      }
      if (!canStep(dir)) return;
      gesture.group(`span:${key}`);
      spanBy(dir, onAnnounce);
    } else {
      if (!sizes) return;
      // Down is taller: the bottom edge moves down, as Right moves the right
      // edge out (#796). The height handle, a slider, keeps the slider's
      // Up for more.
      gesture.group(`height:${key}`);
      heightBy(dir, onAnnounce);
    }
  }

  const space = widget.space ?? {};
  // What one card's menu and several's both have. The menu goes with a press,
  // as it's over the cards that change; the keyboard's left on its button.
  const shut = (e: React.MouseEvent<HTMLButtonElement>) => {
    const menu = e.currentTarget.closest("details");
    if (menu) menu.open = false;
    menu?.querySelector("summary")?.focus();
  };
  const duplicate = (
    <button
      type="button"
      disabled={!!cantCopy || copying}
      onClick={() => onDuplicate(key)}
      title={cantCopy ?? (many ? "Add a copy of each after them, with the same settings" : `Add a copy of ${label} after it, with the same settings`)}
      className={`${toolBtn} disabled:opacity-40`}
    >
      Duplicate
    </button>
  );
  // Straight to an end (#1313): on a long board it was a step at a time, or a
  // drag of several seconds. Which of several are at one is the board's to say.
  const within = widget.area ? "section " : "";
  const toEnds = (
    <div className="flex flex-wrap gap-1.5">
      {([["top", 0], ["end", count - 1]] as const).map(([name, at]) => (
        <button
          key={name}
          type="button"
          disabled={!many && index === at}
          onClick={(e) => {
            shut(e);
            moved.current = "buttons";
            onMoveTo(name);
          }}
          className={`${toolBtn} disabled:opacity-40`}
        >
          Move to {within}
          {name}
        </button>
      ))}
    </div>
  );
  const heightStepper = (
    <StepGroup
      title="Card height — or drag the bottom edge; taller than the content adds breathing room, content widgets scroll."
      display={mixed?.height ? "Mixed" : widget.height !== undefined ? `${widget.height}px` : "Auto"}
      decLabel={`Shorter ${who}`}
      incLabel={`Taller ${who}`}
      onDec={() => heightBy(-1)}
      onInc={() => heightBy(1)}
      canDec={many || widget.height === undefined || widget.height > MIN_WIDGET_HEIGHT}
      canInc={many || widget.height === undefined || widget.height < MAX_WIDGET_HEIGHT}
      auto={(mixed?.height || widget.height !== undefined) && { label: `Automatic height for ${who}`, onClick: () => autoHeight() }}
    />
  );

  const controls = (
    <FrameToolbar
      label={who}
      named={!many && !adding}
      nameOver={onPhone}
      docked={!isLarge}
      frameRef={frameRef}
      note={
        many || adding ? (
          <>
            {/* Docked, beside the button: under it they were half a phone's
                screen with the rest (#1295). */}
            <span className="flex min-w-0 flex-1 flex-col lg:flex-initial lg:flex-row lg:flex-wrap lg:gap-x-3">
              <span className="font-medium text-ink-80">{many ? `${together} cards selected` : `${label} selected`}</span>
              <span>{adding ? "Press other cards to add them, or one of these to leave it out." : onPhone ? "They move and hide together." : "They move, resize and hide together."}</span>
            </span>
            <button type="button" aria-pressed={adding} onClick={() => onAdding(!adding)} className={toolBtn}>
              {adding ? "Done selecting" : "Select more"}
            </button>
            {problem && (
              <span role="alert" className="basis-full text-status-down">
                {problem}
              </span>
            )}
          </>
        ) : problem ? (
          <span role="alert" className="text-status-down">
            {problem}
          </span>
        ) : (
          yours
        )
      }
    >
      {many ? (
        // Which are at an end is the board's to know, so neither is off.
        <MoveButtons index={1} count={3} label={who} onMove={(from, to) => step(index, index + to - from)} flow={!onPhone} />
      ) : (
        <MoveButtons index={index} count={count} label={label} onMove={step} flow={!onPhone} />
      )}
      {widths && (
        <StepGroup
          title={`Column width: ${widget.span} of ${GRID_COLUMNS} columns — drag the right edge to resize. A tablet held upright has two columns: a card up to half the board wide has one of them, a wider one both.`}
          display={mixed?.span ? "Mixed" : `${widget.span}/${GRID_COLUMNS}`}
          decLabel={`Narrow ${who}`}
          incLabel={`Widen ${who}`}
          onDec={() => spanBy(-1)}
          onInc={() => spanBy(1)}
          canDec={canStep(-1)}
          canInc={canStep(1)}
        />
      )}
      {/* The widths people arrange a board in, one press each (#1211):
          half to a third was four presses of Narrow. */}
      {widths && (
        <div role="group" aria-label={`Width of ${who}`} className="flex shrink-0 items-center overflow-hidden rounded-lg border border-fg/10">
          {WIDTH_PRESETS.map(({ span, label: name, short }) => (
            <button
              key={span}
              type="button"
              aria-label={name}
              aria-pressed={widget.span === span && !mixed?.span}
              disabled={!many && span < leastSpan(widget.span, widget.type)}
              title={span === GRID_COLUMNS ? "The board's full width" : `${name} of the board (${span}/${GRID_COLUMNS})`}
              onClick={() => spanTo(span)}
              className={`${stepBtn} aria-pressed:bg-fg/10 aria-pressed:text-fg`}
            >
              {short}
            </button>
          ))}
        </div>
      )}
      {/* Parked during a resize drag: the span changes every step, so the
          button popping in/out would shift the toolbar mid-gesture. */}
      {widths && !many && !drag && fillTo > widget.span && (
        <button
          type="button"
          data-fill-row
          // It goes once the row's full: the keyboard's left on the widths.
          onClick={(e) => {
            const widths = e.currentTarget.previousElementSibling;
            flushSync(() => spanTo(fillSpan(frameRef.current!)));
            if (!document.activeElement || document.activeElement === document.body) widths?.querySelector<HTMLButtonElement>("button:last-of-type")?.focus();
          }}
          title={`Widen ${label} to fill the empty space beside it`}
          className={toolBtn}
        >
          Fill row
        </button>
      )}
      {sizes && heightStepper}
      {many && (
        <MoreMenu up={!isLarge}>
          <div className="flex gap-1.5">{duplicate}</div>
          {toEnds}
          {sections}
        </MoreMenu>
      )}
      {!many && (
      <MoreMenu up={!isLarge}>
        <div className="flex gap-1.5">
          {duplicate}
          {!adding && (
            <button type="button" onClick={(e) => {
              shut(e);
              onAdding(true);
            }} title={`Select other cards too, to ${onPhone ? "move or hide" : "move, resize or hide"} them together`} className={toolBtn}>
              Select more
            </button>
          )}
        </div>
        {toEnds}
        {!onPhone && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] tracking-wide text-ink-60 section-label">Space around card</span>
          <div className="grid grid-cols-2 gap-1.5 pointer-coarse:grid-cols-[repeat(auto-fit,minmax(8.75rem,1fr))]">
            {SPACE_SIDES.map((side) => (
              <StepGroup
                key={side}
                title={`Space ${SIDE_META[side].name} ${label}`}
                display={
                  <span className="flex items-center gap-1">
                    <span aria-hidden>{SIDE_META[side].arrow}</span>
                    {space[side] ?? 0}
                  </span>
                }
                decLabel={`Less space ${SIDE_META[side].name} ${label}`}
                incLabel={`More space ${SIDE_META[side].name} ${label}`}
                onDec={() => {
                  const cur = space[side] ?? 0;
                  onSpace(key, side, cur > WIDGET_SPACE_STEP ? cur - WIDGET_SPACE_STEP : undefined);
                }}
                onInc={() => onSpace(key, side, Math.min(MAX_WIDGET_SPACE, (space[side] ?? 0) + WIDGET_SPACE_STEP))}
                canDec={!!space[side]}
                canInc={(space[side] ?? 0) < MAX_WIDGET_SPACE}
              />
            ))}
          </div>
        </div>
        )}
        {!onPhone && effectiveCards !== undefined && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] tracking-wide text-ink-60 section-label">Cards / row</span>
            <StepGroup
              display={widget.cards !== undefined ? `${widget.cards}×` : "Auto"}
              decLabel={`Fewer cards per row in ${label}`}
              incLabel={`More cards per row in ${label}`}
              onDec={() => onCards(key, effectiveCards - 1)}
              onInc={() => onCards(key, effectiveCards + 1)}
              canDec={effectiveCards > 1}
              canInc={effectiveCards < MAX_CARD_COLUMNS}
              auto={widget.cards !== undefined && { label: `Automatic cards per row in ${label}`, onClick: () => onCards(key, undefined) }}
            />
          </div>
        )}
        {!onPhone && titled && (
          // It says what it does, so it isn't pressed as well.
          <button type="button" onClick={() => onToggleLabel(key)} className={toolBtn}>
            {widget.hideLabel ? "Show heading" : "Hide heading"}
          </button>
        )}
        {sections}
      </MoreMenu>
      )}
      {!many && (
      <button
        type="button"
        onClick={() => onConfigure(key)}
        title={`Edit what ${label} shows`}
        className={toolBtn}
      >
        Configure
      </button>
      )}
      <button
        type="button"
        onClick={() => onToggleHidden(key)}
        title={
          onPhone
            ? `Leave ${many ? `the ${together} cards` : label} out on phones and most upright tablets; a wide screen still has ${many ? "them" : "it"}`
            : many
              ? `Hide the ${together} cards from the page (they move to the tray below)`
              : `Hide ${label} from the page (it moves to the tray below)`
        }
        // In a phone's bar it takes what the row has left, and at least its first
        // word's room, the rest of it going out of sight below that: on a narrow
        // phone, or at large text, it put the button on a row of its own (#1313).
        className={`${toolBtn} ${onPhone && !isLarge ? "max-w-max min-w-0 flex-[1_1_calc(2.2em+1.125rem)]" : ""}`}
      >
        {onPhone ? (
          <span className="flex h-[1lh] flex-wrap justify-center gap-x-[0.25em] overflow-hidden">
            <span>Hide</span> <span className="whitespace-nowrap">on phones</span>
          </span>
        ) : (
          "Hide"
        )}
      </button>
    </FrameToolbar>
  );

  // A handle is a generous hit strip along the card's outline with a small
  // visible grip in its middle.
  const showHandles = (lead || drag) && !moving && !placeholder;
  const handleClass = `group/handle absolute z-20 flex touch-none items-center justify-center outline-none transition-opacity ${
    // Unseen until the card's selected on a touch screen, so not in the way
    // of the tap that selects it: it was the lower half of a 48px greeting.
    showHandles ? "opacity-100" : moving || placeholder ? "hidden" : "opacity-0 group-hover/frame:opacity-100 pointer-coarse:pointer-events-none"
  }`;
  const grip =
    "rounded-full bg-violet-400 shadow-sm transition-transform group-hover/handle:scale-110 group-focus-visible/handle:outline-2 group-focus-visible/handle:outline-offset-2 group-focus-visible/handle:outline-violet-400";

  return (
    <div
      ref={frameRef}
      // The grid's first layout may set its span before React (#957).
      suppressHydrationWarning
      data-widget-id={away ? undefined : key}
      data-away={away || undefined}
      data-selected={selected || undefined}
      data-editor-resizing={drag ? "" : undefined}
      role="group"
      aria-label={label}
      aria-roledescription="widget"
      aria-describedby={`${yours ? "layout-yours-help " : ""}${kept && !away ? `kept-${key} ` : ""}${selected ? (widths ? "layout-selected-help" : sizes ? "layout-selected-height-help" : "layout-selected-sizeless-help") : "layout-card-help"}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onGrab}
      onClick={(e) => {
        if (clickEndsDrag()) return;
        // Clicks in the toolbar or on a handle don't (re)select.
        if ((e.target as HTMLElement).closest("[data-frame-chrome]")) return;
        pick(e);
      }}
      // A long press starts a drag on touch; no callout menu on top of it.
      onContextMenu={(e) => e.preventDefault()}
      data-space-top={space.top || undefined}
      data-space-right={space.right || undefined}
      data-space-bottom={space.bottom || undefined}
      data-space-left={space.left || undefined}
      data-fill={fills || undefined}
      // Scrolled to with room above for its toolbar and below for the
      // editor's bar, so a key move doesn't leave it cut at the window's
      // top or under the bar (#1207). On a phone the page's own padding for its
      // bottom bar, which is under the editor's, is the rest of that room.
      className={`group/frame relative scroll-mt-24 scroll-mb-32 max-md:scroll-mb-14 cursor-grab rounded-2xl outline-offset-4 transition-[outline-color] select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-violet-400 ${
        placeholder
          ? "bg-violet-400/10 outline-2 outline-dashed outline-violet-400"
          : selected || landed
            ? "outline-2 outline-solid outline-violet-400"
            : "outline-1 outline-dashed outline-fg/25 hover:outline-fg/50"
      } ${cellClass} ${away || leaving ? "hidden" : ""}`}
    >
      {/* The live card, as visitors get it. Inert: the editor owns every
          click and Tab stop here. */}
      <div
        ref={previewRef}
        inert
        className={`${previewClass} ${placeholder ? "invisible" : moving && selected && many ? "opacity-40" : ""}`}
        style={previewStyle}
      >
        {previewClip ? <div className="widget-clip">{node}</div> : node}
      </div>
      {placeholder && many && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center p-2 text-center text-sm font-medium text-ink-80">
          {together} cards go here
        </span>
      )}
      {/* The name tag, on the outline at the card's top-right corner, clear
          of a heading's link there ("View calendar"). The group's own label already names the
          card, so the tag is hidden from assistive tech. */}
      <span
        aria-hidden
        // Which they are, under a pointer: the tag has room for one.
        title={kept && kept.all !== kept.tag ? kept.all.charAt(0).toUpperCase() + kept.all.slice(1) : undefined}
        className={`absolute right-3 bottom-[calc(100%-1px)] z-20 flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-full border px-2 py-px text-[11px] leading-4 font-medium whitespace-nowrap shadow-sm ${placeholder ? "invisible" : ""} ${
          selected
            ? "border-violet-500 bg-violet-600 text-white"
            : "border-fg/15 bg-[var(--background)] text-ink-70"
        }`}
      >
        <span aria-hidden>⠿</span>
        <span className="truncate">{label}</span>
        {yours && <span>· your own</span>}
        {kept && (
          <span id={away ? undefined : `kept-${key}`} className="min-w-0 truncate">
            · {kept.tag}
          </span>
        )}
        {offPhone && <span>· not on phones</span>}
      </span>
      {/* What the keys do, in sight while the card has the keyboard (#796),
          hung under the card's edge rather than over its content (#1207):
          it was said only to a screen reader, which has it from the card's
          description, so this one is hidden from it. Not for a press or a
          tap, which focus-visible leaves out but for a card focused after
          one, as by a finger's drag: the board says when that came last
          (data-pressed). Over the next card's name tag,
          which covered the end of it on a narrow screen (#1313). */}
      {!placeholder && (
        <span
          aria-hidden
          data-key-hint
          className="pointer-events-none absolute top-full left-3 z-[21] mt-1.5 hidden max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-violet-600 px-2 py-1 text-[11px] leading-4 text-white shadow-sm not-in-data-pressed:group-focus-visible/frame:flex"
        >
          {drag ? (
            <span>
              <KeyCap>Esc</KeyCap> puts the size back
            </span>
          ) : selected ? (
            <>
              <span>
                <KeyCap>Arrows</KeyCap> move
              </span>
              {sizes && (
                <span>
                  <KeyCap>Shift</KeyCap>+<KeyCap>{widths ? "Arrows" : "↑ ↓"}</KeyCap> {widths ? "resize" : "height"}
                </span>
              )}
              <span>
                <KeyCap>Esc</KeyCap> deselects
              </span>
            </>
          ) : (
            <>
              <span>
                <KeyCap>Enter</KeyCap> selects
              </span>
              <span>
                <KeyCap>Shift</KeyCap>+<KeyCap>Enter</KeyCap> selects several
              </span>
              <span>
                <KeyCap>Esc</KeyCap> leaves the editor
              </span>
            </>
          )}
        </span>
      )}
      {lead && !moving && !placeholder && controls}
      {/* Drag-to-resize (#312): the right edge sets the width (lg+, where
          spans apply), the bottom edge the height, any corner both (#343). Shown on
          hover and on the selected card; the edges are focusable (as
          sliders) only on the selected one, so Tab still walks card to card.
          Up/Right increases per the ARIA convention, Home/End jump the range,
          and Delete returns the height to automatic. */}
      {widths && (
        <span
          {...widthHandle}
          data-frame-chrome
          data-undo-merge
          role="slider"
          tabIndex={lead ? 0 : -1}
          aria-label={`${lead ? who : label} width`}
          aria-valuenow={widget.span}
          aria-valuemin={leastSpan(widget.span, widget.type)}
          aria-valuemax={GRID_COLUMNS}
          aria-valuetext={`${widget.span} of ${GRID_COLUMNS} columns`}
          onKeyDown={(e) => {
            const next =
              e.key === "ArrowRight" || e.key === "ArrowUp"
                ? widget.span + 1
                : e.key === "ArrowLeft" || e.key === "ArrowDown"
                  ? widget.span - 1
                  : e.key === "Home"
                    ? leastSpan(widget.span, widget.type)
                    : e.key === "End"
                      ? GRID_COLUMNS
                      : null;
            if (next === null) return;
            e.preventDefault();
            onSpan(key, next);
          }}
          className={`${handleClass} top-3 -right-[11px] bottom-3 w-3.5 cursor-col-resize pointer-coarse:w-6`}
        >
          <span className={`${grip} h-10 w-1.5 pointer-coarse:w-2`} />
        </span>
      )}
      {sizes && (
        <span
          {...heightHandle}
          data-frame-chrome
          data-undo-merge
          role="slider"
          tabIndex={lead ? 0 : -1}
          aria-label={`${lead ? who : label} height`}
          aria-valuenow={widget.height ?? Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, stands))}
          aria-valuemin={MIN_WIDGET_HEIGHT}
          aria-valuemax={MAX_WIDGET_HEIGHT}
          aria-valuetext={widget.height !== undefined ? `${widget.height} pixels` : "Automatic"}
          onKeyDown={(e) => {
            if (e.key === "Delete" || e.key === "Backspace") {
              e.preventDefault();
              onHeight(key, undefined);
              return;
            }
            const taller = e.key === "ArrowUp" || e.key === "ArrowRight";
            if (taller || e.key === "ArrowDown" || e.key === "ArrowLeft") {
              e.preventDefault();
              // A slider says its own value.
              heightBy(taller ? 1 : -1, () => {});
              return;
            }
            const next = e.key === "Home" ? MIN_WIDGET_HEIGHT : e.key === "End" ? MAX_WIDGET_HEIGHT : null;
            if (next === null) return;
            e.preventDefault();
            onHeight(key, next);
          }}
          className={`${handleClass} right-3 -bottom-[11px] left-3 h-3.5 cursor-row-resize pointer-coarse:h-6`}
        >
          <span className={`${grip} h-1.5 w-10 pointer-coarse:h-2`} />
        </span>
      )}
      {widths &&
        CORNERS.map((corner) => (
          <span
            key={corner}
            {...cornerHandle(corner)}
            data-frame-chrome
            aria-hidden
            className={`${handleClass} size-5 ${CORNER_CLASSES[corner]}`}
          >
            <span className={`${grip} size-2.5`} />
          </span>
        ))}
      {/* As wide as it is, not where the pointer has gone past its least. */}
      {drag && <ResizeFeedback drag={{ ...drag, span: widget.span }} />}
    </div>
  );
}

// A key's name in the card's key hint.
function KeyCap({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-white/40 px-1 font-sans text-[10px]">{children}</kbd>;
}

// While a resize drag runs: the new value in a badge beside the pointer
// (never over the card's content), and for a width the grid's 24 columns
// faintly drawn, the card's own tinted; for a height that ends the card level
// with one beside it, the line they share (#1211). Fixed to the viewport, in
// a portal so no transformed ancestor can shift it.
function ResizeFeedback({ drag }: { drag: NonNullable<ResizeDrag> }) {
  const width = drag.kind !== "height";
  const height = drag.kind !== "width";
  const parts = [
    width ? `${drag.span}/${GRID_COLUMNS}` : null,
    height ? (drag.height === undefined ? "Auto" : `${drag.height}px`) : null,
  ].filter(Boolean);
  let guides: ReactNode = null;
  if (width) {
    const { left, width: gridWidth, gap } = drag.grid;
    guides = (
      <div
        aria-hidden
        className="pointer-events-none fixed top-0 z-[35] grid h-screen"
        style={{ left, width: gridWidth, columnGap: gap, gridTemplateColumns: `repeat(${GRID_COLUMNS}, 1fr)` }}
      >
        {Array.from({ length: GRID_COLUMNS }, (_, i) => (
          <div
            key={i}
            className={
              i >= drag.startColumn && i < drag.startColumn + drag.span ? "bg-violet-400/[0.08]" : "bg-fg/[0.025]"
            }
          />
        ))}
      </div>
    );
  }
  return createPortal(
    <>
      {guides}
      {drag.levelAt !== undefined && (
        <div
          aria-hidden
          data-level-line
          className="pointer-events-none fixed z-[35] h-px bg-violet-500"
          style={{ left: drag.grid.left, width: drag.grid.width, top: drag.levelAt }}
        />
      )}
      <span
        aria-hidden
        className="pointer-events-none fixed z-[60] rounded-md bg-violet-600 px-1.5 py-0.5 text-[11px] font-medium text-white even-figures shadow"
        style={{ left: drag.x + 16, top: drag.y + 16 }}
      >
        {parts.join(" · ")}
      </span>
    </>,
    document.body
  );
}

export const toolBtn =
  "marks-chosen shrink-0 rounded-lg border border-fg/10 px-2 py-1 text-ink-60 transition-colors hover:bg-fg/10 hover:text-fg pointer-coarse:min-h-11";

// A button that stays on, said by more than its shade.
export const toggleBtn = `${toolBtn} aria-pressed:border-fg/40 aria-pressed:bg-fg/10 aria-pressed:text-fg`;

// The least room beside the picture of a phone (px) that the controls go in:
// less, and each would have a row of its own.
const MIN_BESIDE = 176;

// The toolbar below before it's placed: out of the page, which it can't widen.
const UNPLACED = { position: "fixed", left: "0", top: "0", bottom: "auto", margin: "0" } as const;

// The selected card's toolbar. On large screens it floats over the page just
// above the card — below it when there's no room above, and in the first row
// of a section, whose own bar is there (#829) — and lines up with
// the card's right edge when it would run off the screen. With several
// selected it's clear of them all where there's room for that (#1295). Beside
// the picture of a phone, where there's room, as over it the bar covered the
// cards under the one picked (#1313). On small screens it docks into the
// bottom editor bar instead.
function FrameToolbar({
  label,
  named = true,
  nameOver = false,
  docked,
  frameRef,
  note,
  children,
}: {
  label: string;
  // Whether a docked bar says it beside the controls; its note may already.
  named?: boolean;
  // On a line over them, which leaves the few a phone's view has one row.
  nameOver?: boolean;
  docked: boolean;
  frameRef: React.RefObject<HTMLDivElement | null>;
  // A line about the card, over its controls.
  note?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The slot is rendered by the editor bar, which is on screen whenever a
  // card can be selected (the toolbar only renders for a selection, on the
  // client).
  const slot = docked && typeof document !== "undefined" ? document.getElementById(SELECTION_SLOT_ID) : null;
  // Where it was when it was pressed, while the pointer's still on it: it
  // stays there as the card goes to another size and place, so a second
  // press is on the same button, not on what came under it (#1211).
  const held = useRef<DOMRect | null>(null);
  // Place it after every render: the card moves and resizes under it.
  const place = () => {
    const bar = ref.current;
    const frame = frameRef.current;
    if (!bar || !frame || docked) return;
    // Where a card's settings start, or the screen ends.
    const end = Math.min(window.innerWidth, document.querySelector("[data-widget-panel]")?.getBoundingClientRect().left ?? Infinity);
    if (held.current) {
      const b = bar.getBoundingClientRect();
      const { left, top } = held.current;
      Object.assign(bar.style, { position: "fixed", left: `${Math.max(8, Math.min(left, end - 8 - b.width))}px`, top: `${top}px`, bottom: "auto", margin: "0" });
      return;
    }
    // Measured off the page: from where it was, or at the card's left, it could
    // reach past the screen, which made the page wider for a moment, and a
    // tablet lost the tap that did it (#1250).
    Object.assign(bar.style, UNPLACED, { maxWidth: "" });
    const put = (at: Partial<CSSStyleDeclaration>) => Object.assign(bar.style, { position: "", top: "", bottom: "", margin: "" }, at);
    const b = bar.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const foot = document.querySelector("[data-editor-bar]")?.getBoundingClientRect().top ?? window.innerHeight;
    const phone = frame.closest("[data-phone-outline]")?.getBoundingClientRect();
    if (phone && phone.left - 20 >= MIN_BESIDE) {
      bar.style.maxWidth = `${phone.left - 20}px`;
      const own = bar.getBoundingClientRect();
      const at = Math.max(8, Math.min(f.top, foot - 12 - own.height));
      put({ left: `${phone.left - 12 - own.width - f.left}px`, top: `${at - f.top}px`, bottom: "auto", margin: "0" });
      return;
    }
    // By the card's right edge where it would run off the right, and never
    // off the left: a tablet's is wider than a card in the middle leaves.
    // With room for Fill row, which a new width can bring: pushed along by
    // it, the bar's other buttons weren't where they'd been pressed.
    // Beside a card's settings, clear of them too: they covered its last
    // buttons (#1259).
    const most = end - 8 - b.width;
    const room = bar.querySelector("[data-fill-row]") ? 0 : 5 * parseFloat(getComputedStyle(document.documentElement).fontSize || "16");
    const left = f.left > most ? f.right - b.width : f.left;
    const x = Math.max(8, Math.min(left, most - room));
    put({ left: `${x - f.left}px` });
    const top = f.top - b.height - 24;
    // What a card of the first row has above it: its section's bar, or the
    // board's switch to the phone's view, which the controls had covered.
    const screens = [...document.querySelectorAll("[data-editor-device] > *")].map((el) => el.getBoundingClientRect()).find((s) => s.left < x + b.width && s.right > x);
    const header = frame.closest("[data-area-id]")?.querySelector("[data-area-header]")?.getBoundingClientRect() ?? screens;
    // Below is where it's seen: a card that goes on past the editor's own bar
    // has it over what's there.
    const fits = f.bottom + b.height + 40 < foot;
    const over = header !== undefined && top < header.bottom;
    bar.dataset.below = top < 0 || (over && fits) ? "true" : "false";
    if (over && !fits && header.top - b.height - 12 >= 0) bar.style.marginBottom = `${f.top - header.top + 12}px`;
    // Neither has room for it, by a card taller than the screen leaves: over
    // the card's top, not under the editor's bar (#1250).
    const own = bar.getBoundingClientRect();
    if (f.top < foot && own.bottom > foot - 4) {
      put({ left: `${x - f.left}px`, top: `${8 - f.top}px`, bottom: "auto", margin: "0" });
      return;
    }
    // Clear of the others selected, their tags and the section's own bar.
    const others = [...document.querySelectorAll<HTMLElement>("[data-selected]")].filter((el) => el !== frame).map((el) => el.getBoundingClientRect());
    if (others.length === 0) return;
    const inTheWay = [...others.map((o) => ({ left: o.left, right: o.right, top: o.top - 14, bottom: o.bottom })), ...(header ? [header] : [])];
    const clear = (y: number) => inTheWay.every((o) => o.bottom <= y || o.top >= y + b.height || o.right <= x || o.left >= x + b.width);
    if (clear(bar.getBoundingClientRect().top)) return;
    const all = [f, ...others];
    const to = [top, f.bottom + 12, Math.min(...all.map((o) => o.top)) - b.height - 24, Math.max(...all.map((o) => o.bottom)) + 12].find((y) => y >= 8 && y + b.height <= foot - 8 && clear(y));
    if (to !== undefined) put({ left: `${x - f.left}px`, top: `${to - f.top}px`, bottom: "auto", margin: "0" });
  };
  useLayoutEffect(place);
  // Beside the picture of a phone it goes by where that is, which the window's
  // width decides, with nothing here drawn again. And by how much of its card
  // is in sight, once a scroll has come to rest: Undo and a new size bring the
  // card into sight, which left its controls under the editor's bar (#1250).
  useEffect(() => {
    const again = () => place();
    let rest: number | undefined;
    const scrolled = () => {
      window.clearTimeout(rest);
      rest = window.setTimeout(again, 120);
    };
    window.addEventListener("resize", again);
    window.addEventListener(BOARD_SHIFTED, again);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      window.clearTimeout(rest);
      window.removeEventListener("resize", again);
      window.removeEventListener(BOARD_SHIFTED, again);
      window.removeEventListener("scroll", scrolled);
    };
  });
  const hold = () => {
    if (docked || held.current || !ref.current) return;
    // Pressed with the keyboard still on the card, whose hint it stands
    // under: it stays there, where the hint going as the button took the
    // focus moved it up from under the pointer, and the click was lost.
    if (frameRef.current?.matches(":focus-visible")) ref.current.dataset.hinted = "true";
    held.current = ref.current.getBoundingClientRect();
    const letGo = (e: Event) => {
      const inside = e.target instanceof Node && ref.current?.contains(e.target);
      // A finger leaves the bar with every tap, and drifts on a button it
      // holds; a mouse, when it goes.
      if (e.type === "pointerleave" ? (e as PointerEvent).pointerType !== "mouse" : (e.type === "pointerdown" || e.type === "touchmove") && inside) return;
      off();
      place();
    };
    const bar = ref.current;
    const off = () => {
      held.current = null;
      release.current = () => {};
      bar.removeEventListener("pointerleave", letGo);
      for (const type of ["pointerdown", "wheel", "touchmove", "keydown"]) window.removeEventListener(type, letGo, true);
    };
    release.current = off;
    bar.addEventListener("pointerleave", letGo);
    for (const type of ["pointerdown", "wheel", "touchmove", "keydown"]) window.addEventListener(type, letGo, { capture: true, passive: true });
  };
  const release = useRef(() => {});
  useEffect(() => () => release.current(), []);
  const bar = (
    <div
      ref={ref}
      data-frame-chrome
      onPointerDown={hold}
      role="toolbar"
      aria-label={`${label} controls`}
      style={docked ? undefined : UNPLACED}
      className={
        docked
          ? "flex flex-col gap-1.5 text-xs text-ink-60"
          : "group/bar absolute bottom-full left-0 z-30 mb-6 flex w-max max-w-[calc(100vw-1rem-var(--editor-panel,0px))] flex-col gap-1.5 rounded-xl border border-fg/10 bg-[var(--background)] p-1.5 text-xs text-ink-60 shadow-lg data-[below=true]:top-full data-[below=true]:bottom-auto data-[below=true]:mt-3 data-[below=true]:mb-0 data-[below=true]:group-focus-visible/frame:mt-9 data-[below=true]:data-[hinted=true]:mt-9"
      }
    >
      {/* The next card is past every one of the controls, up to 17 Tab presses
          of them: this is the first (#1295). */}
      {!docked && (
        <button
          type="button"
          onClick={() => {
            // A section's own bar comes before its cards. The tray's are
            // after them all, and the editor's bar after those.
            const stops = [...document.querySelectorAll<HTMLElement>("[data-widget-id][role='group'], [data-area-id][role='group']")];
            const next = stops[frameRef.current ? stops.indexOf(frameRef.current) + 1 : 0];
            (next ?? document.querySelector<HTMLElement>("[data-editor-tools]"))?.focus({ preventScroll: true });
            if (next) bringIntoSight(next);
          }}
          className="sr-only rounded-lg underline underline-offset-2 focus:not-sr-only focus:absolute focus:bottom-full focus:left-0 focus:mb-1 focus:border focus:border-fg/10 focus:bg-[var(--background)] focus:px-3 focus:py-2 focus:whitespace-nowrap"
        >
          Skip these controls
        </button>
      )}
      {docked && named && nameOver && <span className="truncate px-1 font-medium text-ink-80">{label}</span>}
      {/* As wide as the controls and no wider, wrapping within that: on one
          line it pushed the bar past the window's edge. */}
      {note && <div className="flex w-0 min-w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-ink-70">{note}</div>}
      {/* Closer together on the narrowest phones, whose row four of them at
          large text just missed (#1313). */}
      <div className={`flex flex-wrap items-center gap-1.5 ${docked ? "pb-0.5 max-[374px]:gap-1 max-[374px]:[&>button]:px-1.5 max-[374px]:[&>details>summary]:px-1.5" : ""}`}>
        {/* The card's own tag has its name too, on a screen too narrow for both. */}
        {docked && named && !nameOver && <span className="max-w-full min-w-0 truncate pr-1 font-medium text-ink-80 max-[374px]:hidden">{label}</span>}
        {children}
      </div>
    </div>
  );
  if (docked) return slot ? createPortal(bar, slot) : null;
  return bar;
}

// One labeled −/value/+ group in the edit toolbar. The tiny always-visible
// label is what explains the stepper on touch, where the title tooltip never
// shows (#104).
function ToolbarStepper({
  label,
  title,
  display,
  decLabel,
  incLabel,
  onDec,
  onInc,
  canDec,
  canInc,
}: {
  label: string;
  title: string;
  display: string;
  decLabel: string;
  incLabel: string;
  onDec: () => void;
  onInc: () => void;
  canDec: boolean;
  canInc: boolean;
}) {
  const btn =
    "px-2.5 py-1 text-sm text-ink-60 transition-colors select-none touch-none hover:bg-fg/10 hover:text-fg disabled:pointer-events-none disabled:opacity-30 pointer-coarse:py-2.5 max-lg:pointer-coarse:min-h-11 max-lg:pointer-coarse:min-w-11 bar-folds:pointer-coarse:min-h-11 bar-folds:pointer-coarse:min-w-11";
  const holdDec = useHoldRepeat(onDec, canDec);
  const holdInc = useHoldRepeat(onInc, canInc);
  return (
    <div
      className="flex shrink-0 items-center overflow-hidden rounded-full border border-fg/10"
      title={title}
    >
      {/* flex-1: stacked in the Size and spacing popover (#746), the
          steppers line up at the right; inline it has no room to take. */}
      <span className="flex-1 pl-2.5 text-[10px] font-medium tracking-wide text-ink-60 section-label">
        {label}
      </span>
      <button
        type="button"
        aria-label={decLabel}
        disabled={!canDec}
        data-undo-merge
        {...holdDec}
        className={btn}
      >
        −
      </button>
      <span className="px-0.5 text-xs text-ink-60 tabular-nums">{display}</span>
      <button
        type="button"
        aria-label={incLabel}
        disabled={!canInc}
        data-undo-merge
        {...holdInc}
        className={btn}
      >
        +
      </button>
    </div>
  );
}

// Something in the bar that opens over it, with the app's popover manners: an
// outside press or Escape closes it.
function useBarPopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // Put away by what was pressed in it, the keyboard back on its button.
  const putAway = () => {
    if (!open) return;
    setOpen(false);
    buttonRef.current?.focus();
  };
  return { open, setOpen, putAway, ref, buttonRef, id };
}

// The toolbar's three page steppers (UI scale, card gap, top gap). On a
// phone they sit in the scrolling row, and on a large screen in the bar, or in
// its More (BarMore). On a tablet held upright they pushed Revert off the
// row's edge (#1392), so a Size and spacing button opens them above it. One
// set of steppers serves every width; only CSS tells them apart.
function PageSteppers({ buttonClass, children }: { buttonClass: string; children: ReactNode }) {
  const { open, setOpen, ref, buttonRef, id } = useBarPopover();
  return (
    <div ref={ref} className="contents md:max-lg:relative md:max-lg:block md:max-lg:shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={`${buttonClass} hidden whitespace-nowrap md:max-lg:inline-block`}
      >
        Size and spacing
      </button>
      <div
        id={id}
        // Marks it open for the editor's Escape, which leaves this one to it.
        data-editor-sizes={open ? "" : undefined}
        className={`flex shrink-0 items-center gap-2 lg:contents ${
          open
            ? "md:max-lg:absolute md:max-lg:bottom-[calc(100%+1.25rem)] md:max-lg:left-0 md:max-lg:w-56 md:max-lg:flex-col md:max-lg:items-stretch md:max-lg:rounded-2xl md:max-lg:border md:max-lg:border-fg/10 md:max-lg:bg-[var(--background)] md:max-lg:p-3 md:max-lg:shadow-lg"
            : "md:max-lg:hidden"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

// What the bar on a large screen has no room for beside the rest (#1250): the
// steppers, Revert and Reset, which a More button opens above it. With room
// they're in the bar, and there's no such button.
function BarMore({ popover, buttonClass, children }: { popover: ReturnType<typeof useBarPopover>; buttonClass: string; children: ReactNode }) {
  const { open, setOpen, ref, buttonRef, id } = popover;
  return (
    <div ref={ref} className="contents bar-folds:relative bar-folds:block bar-folds:shrink-0 bar-bare:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-label="More for the board"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        title="Size and spacing, Revert and Reset"
        className={`${buttonClass} hidden bar-folds:inline-block`}
      >
        <span aria-hidden className="bar-least:hidden">More</span>
        <span aria-hidden className="hidden bar-least:inline">⋯</span>
      </button>
      <div
        id={id}
        data-editor-sizes={open ? "" : undefined}
        className={`contents ${
          open
            ? "bar-folds:absolute bar-folds:bottom-[calc(100%+1.25rem)] bar-folds:left-0 bar-folds:flex bar-folds:w-56 bar-folds:flex-col bar-folds:items-stretch bar-folds:gap-2 bar-folds:rounded-2xl bar-folds:border bar-folds:border-fg/10 bar-folds:bg-[var(--background)] bar-folds:p-3 bar-folds:shadow-lg"
            : "bar-folds:hidden"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

// Undo or Redo from the editor bar. One that has taken the last step it
// could disables itself, and the focus would fall to the page: it goes to
// the other, which has just woken (#1209).
function stepHistory(e: React.MouseEvent<HTMLButtonElement>, step: () => void, other: "undo" | "redo") {
  const button = e.currentTarget;
  flushSync(step);
  if (button.disabled) button.parentElement?.querySelector<HTMLButtonElement>(`[data-history="${other}"]`)?.focus();
}

// One of the two boards chosen (#1314), and the choice gone with its buttons:
// the focus stays on the bar.
function pick(e: React.MouseEvent<HTMLButtonElement>, choose: () => void) {
  const bar = e.currentTarget.closest("[data-editor-bar]");
  flushSync(choose);
  bar?.querySelector<HTMLButtonElement>('[data-history="undo"]:not(:disabled)')?.focus();
}

// What the bar asks, over its buttons: a line of its own on a small screen, a
// card above the pill on a large one.
const ASKS =
  "flex flex-wrap items-center gap-2 text-sm text-ink-80 lg:absolute lg:bottom-[calc(100%+0.75rem)] lg:left-1/2 lg:w-max lg:max-w-full lg:-translate-x-1/2 lg:justify-center lg:rounded-2xl lg:border lg:border-fg/10 lg:bg-[var(--background)] lg:px-4 lg:py-3 lg:shadow-lg";

// The save's word in the bar on a large screen, in a place as wide as the
// longer of the two, there with neither: it's kept by the word itself, unseen,
// in whatever font the site has.
const KEPT =
  "lg:grid lg:shrink-0 lg:whitespace-nowrap lg:before:invisible lg:before:h-0 lg:before:pl-3 lg:before:text-xs lg:before:content-['Saving…'] bar-short:min-w-3.5 bar-short:justify-items-center bar-short:before:hidden bar-short:[&_[data-save-word]]:sr-only";

// What it says for a moment, just over it.
const WORDS =
  "pointer-events-none absolute bottom-[calc(100%+0.5rem)] left-1/2 w-max max-w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-xl border border-fg/10 bg-[var(--background)] px-3 py-1.5 text-center text-sm text-ink-80 shadow-lg [overflow-wrap:anywhere]";

// The edit toolbar: the page-level steppers (UI scale, card gap, top gap),
// autosave state, undo and redo, revert to how the layout looked when edit mode was
// entered, reset to the stock arrangement, and done.
//
// Large screens get one floating pill, on one line whatever it says (#1250):
// what it has no room for folds away, by the room of the box around it (the
// bar-* variants in app/globals.css). Small screens get a full-width bar
// pinned to the bottom edge (#271): a centered pill that wraps turned into a
// tall circle running off-screen, hiding Done. There, a row that scrolls
// sideways on a phone holds the board, the steppers, Revert and Reset, and
// the row under it, at the screen's edge, the essentials (status, Undo,
// Done), always in reach. The rows are `lg:contents`, so on large screens their
// children flow into the single pill row in the same order, Done last: the
// Tab order is the order on screen at every width (#796), where `lg:order-*`
// had drawn Done last but left it third in Tab order. Only the label, which
// takes no focus, is moved to the front.
// z-[45]: above the floating gear (z-40), which otherwise sat on the phone
// bar's second row, and below dialogs (z-50).
export function EditToolbar({
  words,
  status,
  error,
  retry = null,
  elsewhere = null,
  unsaved = null,
  scale,
  onScale,
  gap,
  onGap,
  topGap,
  onTopGap,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  canRevert,
  onRevert,
  onPhone = false,
  onReset,
  resetsToEmpty,
  phoneToo = false,
  sectionsToo = false,
  onDone,
  leading,
}: {
  // What Undo, Redo, Revert or Reset just did, for a few seconds (#1259): only
  // a screen reader had it.
  words?: string;
  status: SaveState;
  error: string | null;
  // Saves again what couldn't be (#1392), until it is.
  retry?: (() => void) | null;
  // The board was changed elsewhere, in a way that can't be kept along with
  // the change just made here (#1314): which of the two it's to have.
  elsewhere?: { onNewer: () => void; onMine: () => void } | null;
  // Done was pressed and the last change can't be saved: whether to leave
  // without it.
  unsaved?: { onStay: () => void; onLeave: () => void } | null;
  scale: number;
  onScale: (scale: number) => void;
  gap: number;
  onGap: (gap: number) => void;
  topGap: number;
  onTopGap: (topGap: number) => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  canRevert: boolean;
  onRevert: () => void;
  // A phone's view is being arranged, which has a reset of its own, and no
  // spacing: that's every board's, on every screen.
  onPhone?: boolean;
  onReset: () => void;
  // A board other than the home board resets to empty, not the stock set.
  resetsToEmpty: boolean;
  // A phone's own arrangement goes with it (#828).
  phoneToo?: boolean;
  // The board has sections, which Reset takes apart.
  sectionsToo?: boolean;
  onDone: () => void;
  // The board menu and the add-widget palette (#303): first after the title
  // on large screens, first in the scrolling row on small ones.
  leading?: ReactNode;
}) {
  const confirm = useConfirm();
  // 44px each way for a finger and on a phone, as Board and Add widget
  // beside them are (#1309).
  const target = "max-md:min-h-11 max-md:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11";
  const failing = status === "error" || retry !== null;
  const why = failing && !elsewhere ? failedWhy(error) : "";
  const ghostBtn = `${target} shrink-0 rounded-full border border-fg/10 bg-fg/5 px-3 py-1.5 text-sm text-ink-80 transition-colors hover:bg-fg/10 disabled:pointer-events-none disabled:opacity-40`;
  const more = useBarPopover();
  const revert = (
    <button
      type="button"
      // Held rather than off, so it can be found and says why (#1250).
      aria-disabled={!canRevert || undefined}
      onClick={() => {
        if (!canRevert) return;
        more.putAway();
        onRevert();
      }}
      title={canRevert ? "Go back to how the layout was when you started editing" : "Nothing has changed since you started editing"}
      className={`${ghostBtn} aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-fg/5`}
    >
      Revert
    </button>
  );
  return (
    // The room there is for it, which is the settings' panel's too, on a large
    // screen.
    <div
      // Whether it has more to say than a place is kept for.
      data-failing={failing || undefined}
      className="@container/editorbar pointer-events-none fixed inset-x-0 bottom-0 z-[45] text-[length:calc(1rem*var(--text-grow))] lg:right-[calc(0.75rem+var(--editor-panel,0px))] lg:bottom-5 lg:left-3"
    >
      <div
        role="toolbar"
        aria-label="Layout editor"
        data-editor-keep
        data-editor-bar
        data-saves-here
        className="pointer-events-auto relative flex flex-col gap-2 border-t border-fg/10 bg-[var(--background)] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-base shadow-lg backdrop-blur-xl lg:mx-auto lg:w-max lg:max-w-full lg:flex-row lg:items-center lg:justify-center lg:gap-x-3 lg:gap-y-1 lg:rounded-full lg:border lg:bg-[var(--background)]/90 lg:py-2 lg:pr-2 lg:pl-4 bar-short:gap-x-1.5 bar-least:flex-wrap bar-least:pl-2 bar-bare:pr-1.5 bar-bare:pl-2.5"
      >
        {/* The live region says it, so it's for the eye alone here. And why a
            change can't be saved, on a large screen, whose bar has no line for
            it. */}
        {words && (
          <p aria-hidden data-editor-words className={WORDS}>
            {words}
          </p>
        )}
        {why && !words && !unsaved && (
          <p aria-hidden className={`${WORDS} max-lg:hidden`}>
            Couldn&apos;t save: {why}
          </p>
        )}
        {elsewhere && (
          <div
            role="alert"
            data-changed-elsewhere
            className={ASKS}
          >
            <p className="min-w-0 max-lg:basis-full">This board was changed elsewhere meanwhile, and both changes can&apos;t be kept. Yours isn&apos;t saved yet.</p>
            <button type="button" onClick={(e) => pick(e, elsewhere.onNewer)} title="Undo brings your change back" className={buttonClasses("primary", "sm")}>
              Show the newer one
            </button>
            <button type="button" onClick={(e) => pick(e, elsewhere.onMine)} title="Save the board as you have it here, over the other change" className={buttonClasses("ghost", "sm")}>
              Keep mine
            </button>
          </div>
        )}
        {unsaved && !elsewhere && (
          <LeaveWithout onStay={unsaved.onStay} onLeave={unsaved.onLeave} leaveTitle="Put the board back as it was last saved, and leave" className={ASKS} />
        )}
        {/* Where the selected card's controls dock on small screens (#313). */}
        <div id={SELECTION_SLOT_ID} className="empty:hidden lg:hidden" />
        {/* A phone's own has few enough to show them all, wrapped where larger
            text needs it (#1392: Revert was cut off at the edge). */}
        <div className={`-mx-3 flex items-center gap-2 px-3 pb-0.5 lg:contents ${onPhone ? "max-lg:flex-wrap" : "max-md:overflow-x-auto md:max-lg:flex-wrap"}`}>
          <div className="contents bar-bare:hidden">
            {leading}
            {onPhone && revert}
          </div>
          {!onPhone && (
            <BarMore popover={more} buttonClass={ghostBtn}>
              <PageSteppers buttonClass={ghostBtn}>
                <ToolbarStepper
                  label="Scale"
                  title="UI scale — resizes every element, site-wide"
                  display={`${scale}%`}
                  decLabel="Smaller UI"
                  incLabel="Larger UI"
                  onDec={() => onScale(Math.max(MIN_UI_SCALE, scale - UI_SCALE_STEP))}
                  onInc={() => onScale(Math.min(MAX_UI_SCALE, scale + UI_SCALE_STEP))}
                  canDec={scale > MIN_UI_SCALE}
                  canInc={scale < MAX_UI_SCALE}
                />
                <ToolbarStepper
                  label="Card gap"
                  title="Spacing between cards"
                  display={`${gap}px`}
                  decLabel="Less spacing between cards"
                  incLabel="More spacing between cards"
                  onDec={() => onGap(Math.max(MIN_GRID_GAP, gap - GRID_GAP_STEP))}
                  onInc={() => onGap(Math.min(MAX_GRID_GAP, gap + GRID_GAP_STEP))}
                  canDec={gap > MIN_GRID_GAP}
                  canInc={gap < MAX_GRID_GAP}
                />
                <ToolbarStepper
                  label="Top gap"
                  title="Space above the first row of widgets — small screens cap it at 48px"
                  display={`${topGap}px`}
                  decLabel="Less space above the first row"
                  incLabel="More space above the first row"
                  onDec={() => onTopGap(Math.max(MIN_TOP_GAP, topGap - TOP_GAP_STEP))}
                  onInc={() => onTopGap(Math.min(MAX_TOP_GAP, topGap + TOP_GAP_STEP))}
                  canDec={topGap > MIN_TOP_GAP}
                  canInc={topGap < MAX_TOP_GAP}
                />
              </PageSteppers>
              {revert}
              <button
                type="button"
                onClick={async () => {
                  more.putAway();
                  const and = `${sectionsToo ? " Its sections are taken apart." : ""}${phoneToo ? " A phone's own order goes too." : ""}`;
                  const ok = await confirm({
                    title: resetsToEmpty ? "Clear this board?" : "Reset the layout to its defaults?",
                    message: resetsToEmpty
                      ? `Every widget leaves this board for the tray below, and the UI scale and card spacing go back to their defaults.${and} Ctrl+Z can still undo this while you're editing.`
                      : `Every widget returns to its stock position, size and visibility, and the UI scale and card spacing go back to their defaults.${and} Ctrl+Z can still undo this while you're editing.`,
                    confirmLabel: resetsToEmpty ? "Clear board" : "Reset layout",
                    danger: true,
                  });
                  if (ok) onReset();
                }}
                title={resetsToEmpty ? "Move every widget to the tray" : "Restore the stock arrangement"}
                className={ghostBtn}
              >
                Reset
              </button>
            </BarMore>
          )}
        </div>
        {/* What went wrong has a line of its own over the buttons on a small
            screen, as anything does where there's no room beside them: with
            larger text, Done ran off the edge (#1313). */}
        <div className="@container flex items-center gap-2 max-lg:flex-wrap lg:contents">
          {/* In the pill only where there's room to spare (#738): the toolbar's
              own name says it, as it does on the narrowest phones. */}
          <span className="text-sm font-medium whitespace-nowrap text-ink-80 max-lg:@max-[22.5rem]:hidden lg:order-first lg:hidden bar-roomy:inline">Editing layout</span>
          {/* Its place is kept in the pill, so nothing moves as Saving… and
              Saved come and go (#1250); a dot, with its words under a pointer
              and for a screen reader, where they don't fit. What went wrong is
              always in words, and why is over the bar. */}
          <span
            title={status === "saving" ? "Saving…" : status === "saved" ? "Saved" : undefined}
            className={
              failing
                ? "flex items-center gap-2 max-lg:order-first max-lg:basis-full max-lg:justify-between lg:shrink-0 lg:whitespace-nowrap lg:[&_[data-save-why]]:sr-only"
                : `${KEPT} ${status === "idle" ? "" : "max-lg:@max-[17rem]:order-first max-lg:@max-[17rem]:basis-full"}`
            }
          >
            <SaveStatus status={status} error={elsewhere ? null : error} />
            {retry && !elsewhere && <TryAgain saveNow={retry} className="bar-bare:px-2" />}
          </span>
          <span className="flex-1 lg:hidden" aria-hidden />
          <button
            type="button"
            disabled={!canUndo}
            data-history="undo"
            // Undone to the start, the button disables itself: the focus goes
            // to Redo, which has just woken, not to the page (#1209).
            onClick={(e) => stepHistory(e, onUndo, "redo")}
            title="Undo the last change (Ctrl+Z)"
            className={ghostBtn}
          >
            <span aria-hidden className="hidden max-lg:inline bar-short:inline">
              ↶
            </span>
            <span className="max-lg:sr-only bar-short:sr-only">Undo</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            data-history="redo"
            onClick={(e) => stepHistory(e, onRedo, "undo")}
            title="Redo what you undid (Ctrl+Shift+Z)"
            className={ghostBtn}
          >
            <span aria-hidden className="hidden max-lg:inline bar-short:inline">
              ↷
            </span>
            <span className="max-lg:sr-only bar-short:sr-only">Redo</span>
          </button>
          <button
            type="button"
            data-done
            onClick={onDone}
            className={`${target} btn-accent shrink-0 rounded-full px-4 py-1.5 text-sm font-medium bar-short:px-3`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
