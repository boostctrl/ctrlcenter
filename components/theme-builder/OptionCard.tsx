"use client";

import type { ReactNode } from "react";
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
// restyle (padding, radius, gap) can't leave one behind (#144). As tall as its
// row: beside one whose name or tag took a line more, it was shorter (#1197).
const CARD_SHELL = "flex h-full scroll-my-2 w-full flex-col gap-1.5 rounded-lg border p-2";

// The shared shape of every option tile: swatch on top (children), name +
// optional description below, an optional tag after the name, and an accent check
// when it's the active choice. Options that are one-shot actions rather than
// state (packs, palettes) simply omit `selected`. Pass `editingField` to render
// the same shell as a non-interactive card with an inline rename input where the
// name would be — an input can't live inside the tile's <button> (#144).
// `label` stands where the name is drawn, for a tile whose name is a picture
// (a font's, in its own face, #823): the name is still the button's.
export function OptionCard({
  onClick,
  name,
  selected,
  madeInto,
  desc,
  title,
  badge,
  label,
  children,
  editingField,
  expanded,
  controls,
}: {
  onClick?: () => void;
  name: string;
  selected?: boolean;
  // Not the choice as it is, but what's on was made from it, and how
  // ("Changed"): marked as the one, with how under its name. Without the
  // tick, none looked picked, nor sounded it (#1371).
  madeInto?: string;
  // A theme tile whose editor opens under its row (#639): whether it's open,
  // and the editor it opens.
  expanded?: boolean;
  controls?: string;
  desc?: string;
  title?: string;
  badge?: string;
  label?: ReactNode;
  children: ReactNode;
  editingField?: ReactNode;
}) {
  const picked = madeInto ? true : selected;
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
      aria-pressed={picked}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      // Not what's under the name anyway, which it was read out after.
      title={title === desc ? undefined : title}
      className={`group relative ${CARD_SHELL} text-left transition-colors ${
        picked ? "border-[color:var(--accent-from)]" : "border-fg/10 hover:border-fg/30"
      }`}
    >
      {children}
      <span className="min-w-0">
        {label ? (
          <>
            <span className="sr-only">{name}</span>
            {label}
          </>
        ) : (
          // Whole, on as many lines as it takes (#1094): cut, two alike
          // couldn't be told apart, and a phone has no tooltip to say.
          <span
            className={`text-xs [overflow-wrap:anywhere] ${badge ? "mr-1.5" : "block"} ${
              picked ? "text-ink-90" : "text-ink-60 group-hover:text-ink-90"
            }`}
          >
            {name}
          </span>
        )}
        {/* After the name, under it where there's no room: on the picture it
            hid what the picture shows (#1347), a theme's accent and letters
            whatever corner it was put in. One longer than a tile wraps. */}
        {badge && <span className="inline-block rounded bg-fg/10 px-1 py-px align-[1px] text-[length:calc(11px*var(--text-grow))] leading-3.5 font-medium tracking-wide text-ink-70 uppercase md:text-[length:calc(10px*var(--text-grow))]">{badge}</span>}
        {madeInto && <span className="block text-xs text-ink-60 md:text-[length:calc(11px*var(--text-grow))]">{madeInto}</span>}
        {desc && (
          <span className="block text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">{desc}</span>
        )}
      </span>
      {picked && (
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
