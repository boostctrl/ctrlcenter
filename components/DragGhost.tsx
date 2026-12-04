"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardDrag } from "./usePointerReorder";

// The card being dragged (#312), floating under the pointer, slightly lifted:
// a grid card at its own size (scaled down when it's big, so the preview
// underneath stays visible), a tray widget as its chip. A portal, fixed to
// the viewport; inert.
export function DragGhost({ drag, label, node }: { drag: CardDrag; label: string; node: ReactNode }) {
  if (drag.from === null) {
    return createPortal(
      <div
        aria-hidden
        className="pointer-events-none fixed z-[60] rounded-lg border border-violet-400 bg-[var(--background)] px-2.5 py-1.5 text-xs font-medium text-ink-80 shadow-xl"
        style={{ left: drag.x + 8, top: drag.y + 8 }}
      >
        {label}
      </div>,
      document.body
    );
  }
  const scale = Math.min(1, 420 / drag.width, 320 / drag.height);
  return createPortal(
    <div
      aria-hidden
      inert
      className="pointer-events-none fixed top-0 left-0 z-[60] origin-top-left rounded-2xl opacity-90 shadow-2xl ring-2 ring-violet-400"
      style={{
        width: drag.width,
        height: drag.height,
        transform: `translate(${drag.x - drag.grabX * scale}px, ${drag.y - drag.grabY * scale}px) scale(${scale})`,
      }}
    >
      {node}
    </div>,
    document.body
  );
}
