"use client";

import type { CSSProperties, ReactNode } from "react";
import { useRovingFocus } from "@/components/useRovingFocus";

// A named grid of option tiles (#350), one Tab stop for the lot (#795): the
// arrow keys move between the tiles, Up and Down by the rows on screen, and
// Enter or Space picks one. Each tile was a Tab stop of its own, so passing
// 25 scenes took 25 presses. The tiles stay buttons, so the group's
// description says the arrows move. `className` lays the tiles out; without
// it the group wraps a list that does.
export function OptionGrid({
  labelledBy,
  className,
  children,
}: {
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  const rove = useRovingFocus({ grid: true });
  return (
    <div role="group" aria-labelledby={labelledBy} {...rove.props} className={className}>
      {rove.hint}
      {children}
    </div>
  );
}

// The card box shared by every option tile and by its rename state, so a shell
// restyle (padding, radius, gap) can't leave one behind (#144).
// As tall as its row, so a one-line name's card isn't shorter than a
// two-line one's beside it (#1094).
const CARD_SHELL = "flex h-full w-full flex-col gap-1.5 rounded-lg border p-2";

// The shared shape of every option tile: swatch on top (children), name +
// optional description below, an optional corner badge, and an accent check
// when it's the active choice. Options that are one-shot actions rather than
// state (packs, palettes) simply omit `selected`. Pass `editingField` to render
// the same shell as a non-interactive card with an inline rename input where the
// name would be — an input can't live inside the tile's <button> (#144).
export function OptionCard({
  onClick,
  name,
  fullName,
  selected,
  desc,
  title,
  badge,
  nameStyle,
  children,
  editingField,
  expanded,
  controls,
}: {
  onClick?: () => void;
  name: string;
  // The whole name, when name is cut to fit (#1094): what a screen reader
  // reads, as hover is no help to one.
  fullName?: string;
  selected?: boolean;
  // A theme tile whose editor opens under its row (#639): whether it's open,
  // and the editor it opens.
  expanded?: boolean;
  controls?: string;
  desc?: string;
  title?: string;
  badge?: string;
  nameStyle?: CSSProperties;
  children: ReactNode;
  editingField?: ReactNode;
}) {
  if (editingField) {
    return (
      <div className={`${CARD_SHELL} border-fg/10`}>
        {children}
        {editingField}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-rove-item
      onClick={onClick}
      aria-pressed={selected}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      title={title}
      className={`group relative ${CARD_SHELL} text-left transition-colors ${
        selected ? "border-[color:var(--accent-from)]" : "border-fg/10 hover:border-fg/30"
      }`}
    >
      {children}
      <span className="min-w-0">
        {/* Two lines, as a card is about 160px wide and a theme's name runs
            to 40 characters (#1094): cut to one line, it lost the words that
            tell two themes apart. */}
        <span
          className={`line-clamp-2 text-xs [overflow-wrap:anywhere] ${
            selected ? "text-ink-90" : "text-ink-60 group-hover:text-ink-90"
          }`}
          style={nameStyle}
        >
          {fullName && fullName !== name ? (
            <>
              <span aria-hidden="true">{name}</span>
              <span className="sr-only">{fullName}</span>
            </>
          ) : (
            name
          )}
        </span>
        {desc && (
          <span className="block truncate text-[10px] text-ink-40">{desc}</span>
        )}
      </span>
      {badge && (
        // Clear of the tick when the card is chosen too: the site's own
        // theme in use had its Default under it (#864).
        <span
          className={`absolute top-1 ${selected ? "right-3.5" : "right-1"} rounded bg-fg/15 px-1 text-[9px] font-medium tracking-wide text-ink-70 uppercase`}
        >
          {badge}
        </span>
      )}
      {selected && (
        <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[color:var(--accent-from)] text-[color:var(--accent-fg)] shadow-sm">
          <svg
            width="9"
            height="9"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2.5 6.5 5 9l4.5-6" />
          </svg>
        </span>
      )}
    </button>
  );
}
