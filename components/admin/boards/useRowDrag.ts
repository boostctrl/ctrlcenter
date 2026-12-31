"use client";

import { useState, type DragEvent } from "react";
import { sameValue } from "@/lib/same-value";
import { DROP_LINE, useGrip } from "../useReorder";
import { placeOver, type Over, type Place } from "./sections";

const halfOf = (e: DragEvent) => {
  const { top, height } = e.currentTarget.getBoundingClientRect();
  return e.clientY < top + height / 2 ? "top" : "bottom";
};

// Dragging a board's rows by their grips, some of them in sections (#1313): a
// row lands where the line is, in the section it's drawn in, or in none. Over
// the lower half of a section's title it's over its first row, and over the
// upper half before the section. `line` is the line's classes for a row, a
// title or the end of the list, and nothing where a drop would change nothing.
export function useRowDrag(shown: readonly { id: string; area?: string }[], onDrop: (from: number, place: Place) => void) {
  const { armedIndex, disarm, grip } = useGrip();
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const placeAt = (at: Over | null): Place | null =>
    // The list may be shorter by now.
    from === null || at === null || from >= shown.length || (typeof at === "object" && "row" in at && at.row >= shown.length) ? null : placeOver(shown, from, at);

  const reset = () => {
    setFrom(null);
    setOver(null);
    disarm();
  };
  const target = (overAt: (e: DragEvent) => Over) => ({
    onDragOver: (e: DragEvent) => {
      if (from === null) return;
      e.preventDefault();
      const next = overAt(e);
      setOver((was) => (sameValue(was, next) ? was : next));
    },
    onDrop: (e: DragEvent) => {
      if (from === null) return;
      e.preventDefault();
      const place = placeAt(overAt(e));
      reset();
      if (place) onDrop(from, place);
    },
  });

  return {
    grip,
    from,
    row: (index: number) => ({
      draggable: armedIndex === index,
      onDragStart: () => setFrom(index),
      onDragEnd: reset,
      ...target((e) => ({ row: index, half: halfOf(e) })),
    }),
    title: (section: string) => target((e) => (halfOf(e) === "top" ? { title: section } : { row: shown.findIndex((w) => w.area === section), half: "top" })),
    end: target(() => "end"),
    line: (at: number | { title: string } | "end") => {
      if (over === null || placeAt(over) === null) return "";
      const half = typeof over === "object" && "row" in over ? over.half : "top";
      return sameValue(typeof at === "number" ? { row: at, half } : at, over) ? DROP_LINE[half] : "";
    },
  };
}
