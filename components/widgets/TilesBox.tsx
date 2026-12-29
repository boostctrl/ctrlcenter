"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { watchContent } from "./watchContent";

// The box around a tile grid (favorites, apps, bookmarks): nothing at auto
// height; at an explicit height the scroll box, padded out so the tiles'
// shadows aren't cut at the cell edge (.widget-sized in globals.css, #353).
// Inside the @container section, so its padding never moves the column
// thresholds.
//
// `data-overflow` marks the box only while its rows actually overflow it: the
// fade that dissolves a cut-off row is a mask, and a masked box is a backdrop
// root, so the frosted designs' tiles would lose their blur even when every
// row fits (and the stylesheet leaves those designs unmasked altogether,
// #356). Measured in an effect — absent on the server and at auto height,
// where nothing scrolls — whenever the box or its rows change (#493): a
// search that narrows the rows leaves the box itself the same size.
// `data-fits` marks one with all its rows in it, once that's measured: it
// needs no scrolling box, which cuts the tiles' shadows to straight edges.
export default function TilesBox({ children, id, className = "" }: { children: ReactNode; id?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState<boolean | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // From the rows' own height: a box that doesn't scroll leaves its padding
    // out of what it says it holds.
    const measure = () => {
      const { paddingTop, paddingBottom } = getComputedStyle(el);
      const room = el.clientHeight - (parseFloat(paddingTop) || 0) - (parseFloat(paddingBottom) || 0);
      setOverflow((el.firstElementChild as HTMLElement).offsetHeight > room + 1);
    };
    measure();
    return watchContent(el, measure);
  }, []);

  return (
    <div ref={ref} id={id} className={`widget-tiles ${className}`} data-overflow={overflow || undefined} data-fits={overflow === false || undefined}>
      {children}
    </div>
  );
}
