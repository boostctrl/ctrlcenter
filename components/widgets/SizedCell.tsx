"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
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
// preview of it too. Any other's fades at the end there's more past (#1256),
// which the browser tells as a line at that end comes into sight or leaves
// it: nothing runs as it scrolls.
export function useSizedBox(ref: RefObject<HTMLElement | null>) {
  const watched = useRef<{ box: HTMLElement; measure: () => void; stop: () => void } | null>(null);
  useEffect(() => {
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
    if (!cell || !own || !box) return;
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
    };
    measure();
    const stops = [watchContent(box, measure), box === within ? watchEnds(box) : () => {}];
    watched.current = { box, measure, stop: () => stops.forEach((stop) => stop()) };
  });
  useEffect(() => () => watched.current?.stop(), []);
}

// Marks a card's box with the ends there's more past.
function watchEnds(box: HTMLElement): () => void {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const watch = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) box.toggleAttribute(`data-more-${(target as HTMLElement).dataset.end}`, !isIntersecting);
    },
    { root: box }
  );
  for (const end of box.querySelectorAll(":scope > [data-end]")) watch.observe(end);
  return () => watch.disconnect();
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
  useSizedBox(ref);
  return (
    <div ref={ref} className={className} style={style} {...rest}>
      {children}
    </div>
  );
}
