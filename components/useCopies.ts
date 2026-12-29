"use client";

import { useCallback, useEffect, useRef } from "react";
import type { LayoutWidget } from "@/lib/layout";
import type { WidgetInstance } from "@/lib/schema";
import { widgetStamp } from "@/lib/widget-stamp";
import { deleteWidget } from "./admin/settingsApi";

// The copies Duplicate made in the layout editor (#830), and the cards added
// there, for as long as they may be taken back. One that Undo or Revert takes
// off the board is deleted there and then, rather than wait in every board's
// tray, and Redo hasn't got it (#1295): kept until the editor was left, another
// board's was already offering a card that was about to go. One that's been
// hidden is in the tray, and stays; one with settings of its own goes there, as
// does one that has been put on another board meanwhile (#1313), or set up
// somewhere else, as in another tab: the server says so.
export function useCopies({
  layout,
  boardId,
  editing,
  forgetWidget,
  adoptWidget,
  onStays,
  onGone,
}: {
  layout: { sections: LayoutWidget[] };
  boardId: string;
  editing: boolean;
  forgetWidget: (id: string) => void;
  // Into the tray of this layout, and of every step back and forward.
  adoptWidget: (row: LayoutWidget) => void;
  // One stays after all: the page has yet to say which board has it.
  onStays: () => void;
  // One's gone, and Redo with it, which may have had the keyboard.
  onGone: () => void;
}) {
  // Each with what was in it as it was made.
  const copies = useRef(new Map<string, { row: LayoutWidget; as: string }>());
  const add = useCallback((row: LayoutWidget, made: WidgetInstance) => void copies.current.set(row.id, { row, as: widgetStamp(made) }), []);
  // One that has been deleted by itself, as from its settings.
  const forget = useCallback((id: string) => void copies.current.delete(id), []);
  // It's a card like any other now, in the tray of the steps before it.
  const keep = useCallback(
    (id: string) => {
      const copy = copies.current.get(id);
      if (copy && copies.current.delete(id)) adoptWidget(copy.row);
    },
    [adoptWidget]
  );
  const keepAll = useCallback(() => [...copies.current.keys()].forEach(keep), [keep]);

  const told = useRef({ onStays, onGone });
  useEffect(() => {
    told.current = { onStays, onGone };
  });
  const { sections } = layout;
  useEffect(() => {
    for (const { row, as } of [...copies.current.values()]) {
      if (sections.some((w) => w.id === row.id)) continue;
      copies.current.delete(row.id);
      forgetWidget(row.id);
      // One that can't be deleted is in the tray.
      deleteWidget(row.id, { keepalive: true, onlyOn: boardId, as }).catch(() => {
        adoptWidget(row);
        told.current.onStays();
      });
      told.current.onGone();
    }
  }, [sections, boardId, forgetWidget, adoptWidget]);
  // What was made in an editing that's over stays.
  useEffect(() => {
    if (!editing) copies.current.clear();
  }, [editing]);

  return { add, keep, keepAll, forget };
}
