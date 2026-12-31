"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useOnWall } from "../useAppLink";
import { watchContent } from "./watchContent";

// The focusable descendants a keyboard user could already Tab to, which
// scroll the box into view on their own.
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

// The live grid cell of a content widget at an explicit height (#353): the
// box that scrolls is the widget's own last box (section > .glass-card or
// section > .widget-tiles), or what's in the card (CardScroll). While that box actually overflows and holds
// nothing focusable — a Notes card, a System stats card, a Countdown — it is
// made a Tab stop (tabindex 0, a region named after the section's heading),
// so a keyboard user can scroll it in every browser: Chrome and Firefox do
// this for such scrollers on their own, Safari does not (#355). A box whose
// rows fit, or one with links or buttons inside, gets no extra stop.
// Measured whenever the box or its content changes, like TilesBox (#494): a
// card at a fixed height keeps its size while its content grows, shrinks or
// gains a link. Re-checked on every render too, which also finds a box the
// widget swapped. A card is marked while it overflows, for the fade one with
// neither fill nor border has at its ends (#831), in the layout editor's
// preview of it too.
//
// The cell is marked with the ends there's more past (#1256), for the fade
// there and the mark on that edge (below), which is all a card cut between
// two rows has to say so. On a wall screen, where nobody scrolls, it answers
// how many rows are past the foot, from the lists that say what a row is
// (data-rows); 0 where none does.
export function useSizedBox(ref: RefObject<HTMLElement | null>): number {
  const wall = useOnWall();
  const [past, setPast] = useState(0);
  const watched = useRef<{ box: HTMLElement; measure: () => void; stop: () => void } | null>(null);
  useEffect(() => {
    // Again as what's in it changes, too: a card can swap its rows for a word on
    // why there are none, and with them what scrolls (#1439's try-out).
    const check = () => {
      const cell = ref.current;
      const own = (cell?.matches(".widget-sized") && cell.querySelector<HTMLElement>(":scope > section > .glass-card, :scope > section > .widget-tiles")) || null;
      // With neither fill nor border, the card is a box in the open and scrolls
      // itself, and this is no box at all.
      const within = own?.querySelector<HTMLElement>(":scope > .card-scroll");
      const box = within && getComputedStyle(within).display !== "contents" ? within : own;
      if (watched.current?.box === box) {
        watched.current.measure();
        return;
      }
      watched.current?.stop();
      watched.current = null;
      if (!cell || !own || !box) {
        cell?.removeAttribute("data-more-top");
        cell?.removeAttribute("data-more-foot");
        return;
      }
      // The card's edges: a box in the open reaches past them by its padding,
      // the room its shadows take.
      let bleed = { top: 0, foot: 0 };
      const mark = () => {
        const { top, bottom } = box.getBoundingClientRect();
        const foot = bottom - bleed.foot;
        // Not one that isn't shown, as a group folded on a phone is.
        const rows = bottom > top ? (within ?? own).firstElementChild?.getBoundingClientRect() : undefined;
        const more = !!rows && rows.bottom > foot + SLACK;
        cell.toggleAttribute("data-more-top", !!rows && rows.top < top + bleed.top - SLACK);
        cell.toggleAttribute("data-more-foot", more);
        if (wall) setPast(more ? rowsUnder(box, foot) : 0);
      };
      const measure = () => {
        const heading = cell.querySelector("section h2, section h3")?.textContent?.trim();
        const overflows = box.scrollHeight > box.clientHeight + 1;
        // A tile grid's box says so itself (TilesBox).
        if (own.matches(".glass-card")) own.toggleAttribute("data-overflow", overflows);
        const scrolls = overflows && !box.querySelector(FOCUSABLE);
        if (scrolls) {
          box.setAttribute("tabindex", "0");
          box.setAttribute("role", "region");
          box.setAttribute("aria-label", heading || "Scrollable content");
        } else {
          box.removeAttribute("tabindex");
          box.removeAttribute("role");
          box.removeAttribute("aria-label");
        }
        if (box === own) {
          const { paddingTop, paddingBottom } = getComputedStyle(box);
          bleed = { top: parseFloat(paddingTop) || 0, foot: parseFloat(paddingBottom) || 0 };
        }
        // Where the card starts, under its heading, for the mark on that edge.
        cell.style.setProperty("--card-top", `${Math.round(own.getBoundingClientRect().top - cell.getBoundingClientRect().top + bleed.top)}px`);
        mark();
      };
      measure();
      box.addEventListener("scroll", mark, { passive: true });
      const unwatch = watchContent(box, check);
      watched.current = {
        box,
        measure,
        stop: () => {
          unwatch();
          box.removeEventListener("scroll", mark);
        },
      };
    };
    check();
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    []
  );
  return past;
}

// A row this little past an edge is whole to look at.
const SLACK = 4;

// The rows with their middle past the foot: one cut lower can still be read.
function rowsUnder(box: HTMLElement, foot: number): number {
  return [...box.querySelectorAll("[data-rows] > *")].filter((row) => {
    const { top, bottom, height } = row.getBoundingClientRect();
    return height > 0 && (top + bottom) / 2 > foot;
  }).length;
}

// On the card's edge while there's more past it, whatever the rows do there
// (#1256): their fade shows only on what it happens to cut. Not a button, and
// not for a screen reader, which has the rows themselves.
function MoreMark({ end, children }: { end: "top" | "foot"; children?: ReactNode }) {
  return (
    <span aria-hidden className="more-mark" data-end={end}>
      {children}
      <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d={end === "top" ? "M1 5l4-4 4 4" : "M1 1l4 4 4-4"} />
      </svg>
    </span>
  );
}

export default function SizedCell({
  className,
  style,
  children,
  ...rest
}: {
  className: string;
  style?: CSSProperties;
  inert?: boolean;
  children: ReactNode;
  [data: `data-${string}`]: string | number | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const past = useSizedBox(ref);
  // For a phone, where a card of tiles is no taller than they are (globals.css).
  const sized = style?.height ? ({ ...style, "--set-height": `${style.height}px` } as CSSProperties) : style;
  return (
    <div ref={ref} className={className} style={sized} {...rest}>
      {children}
      <MoreMark end="top" />
      <MoreMark end="foot">{past > 0 && `${past} more`}</MoreMark>
    </div>
  );
}
