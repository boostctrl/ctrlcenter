"use client";

import type { ReactNode } from "react";
import { useRovingFocus } from "./useRovingFocus";

export type ChipOption<T extends string | number> = {
  value: T;
  label: ReactNode;
};

type ChipSize = "2xs" | "xs" | "snug" | "sm" | "md" | "lg";

// What makes a chip a finger's width on a phone (#979, #824): its label is
// at least 44px less the chip's own padding. On the label, not the chip: a
// minimum on a chip takes the place of the one it has by itself, its
// words' width, so chips sharing a row shrank under their words and never
// took a second line (the heading choices at 320px with large text).
// The padding is taken off as it is, less in a compact page (#1297).
const CHIP_LABEL_MIN: Record<ChipSize, string> = {
  "2xs": "min-w-[calc(2.75rem-var(--spacing)*5)]",
  xs: "min-w-[calc(2.75rem-var(--spacing)*5)]",
  snug: "min-w-[calc(2.75rem-var(--spacing)*3.5)]",
  sm: "min-w-[calc(2.75rem-var(--spacing)*6)]",
  md: "min-w-[calc(2.75rem-var(--spacing)*6)]",
  lg: "min-w-[calc(2.75rem-var(--spacing)*8)]",
};

// The padding/text size of each chip. The selected/muted colors and the border
// shell are invariant — only the scale differs between call sites.
const CHIP_SIZE: Record<ChipSize, string> = {
  "2xs": "px-2.5 py-1 text-[10px]",
  xs: "px-2.5 py-1 text-xs",
  // sm, closer on a phone, where five choices (what's behind the icons,
  // "Standard" to "Squircle") put the last on a line of its own (#1330).
  snug: "px-1.75 py-1.5 text-xs md:px-3",
  sm: "px-3 py-1.5 text-xs",
  // Closer on a phone, where four choices ("As themed" to "Large") took a
  // second line by a few pixels.
  md: "px-3 py-2 text-xs md:px-4",
  lg: "px-4 py-2 text-sm",
};

// The app's segmented single-select toggle: a bordered row of chips where the
// selected one reads bg-fg/15, the rest are muted with a hover, each carrying
// aria-pressed for assistive tech (#116). One component so the dozen call sites
// (status range, appearance mode, check interval, announcement kind, …) can't
// drift in their selected styling or accessibility wiring as they're edited
// apart (#140).
//
// A value that matches no option — only possible where a schema is wider than
// its presets, e.g. a hand-edited config interval — renders through `offLabel`
// as a trailing read-only chip, so the control never reads as "nothing
// selected" (#117). It's a span, not a button: a readout of the current value,
// not a choice, so it isn't a keyboard trap. It vanishes once a preset is picked.
//
// One Tab stop for the row, on the chosen chip, and the arrow keys move
// between the chips (#795), which Enter or Space then picks: each chip was a
// Tab stop of its own. The group's description says so, as toggle buttons
// don't promise arrows the way radios do.
//
// `radio`: a choice of one among them, as a radio group is, for a choice
// that changes what's on screen rather than a setting (Customize's Just for
// me and For everyone, #1389). The arrows choose as they move, as a radio
// group promises, so there's nothing to say of them.

// The one that's chosen, in a contrast theme of the system's: its own color
// for that, where a shade behind it was the same as the rest.
const CHOSEN = "forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none";

export function ChipGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
  size = "sm",
  equal = false,
  fit = false,
  shrink = false,
  rounded = "lg",
  capitalize = false,
  onPage = false,
  radio = false,
  offLabel,
}: {
  label: string;
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: ChipSize;
  /** Chips share the row width equally (flex-1). */
  equal?: boolean;
  /** Shrink the row to its content instead of filling its container (w-fit). */
  fit?: boolean;
  /** Keep the row intact next to a flexible sibling (shrink-0), up to the
   *  width of what it's in: past that its chips take a second line. */
  shrink?: boolean;
  rounded?: "md" | "lg";
  capitalize?: boolean;
  /** Set straight on the page, outside any card (.page-control). */
  onPage?: boolean;
  /** A radio group: role radio on each chip, and the arrows choose. */
  radio?: boolean;
  offLabel?: (value: T) => ReactNode;
}) {
  // 44px tall for a finger, on a phone (#1042, #979) or a tablet (#1340), and
  // on a phone as wide: a short name ("1h") made a chip 31px across, and a
  // theme's small text took "30d" under 44 too (#824); its label holds that
  // width (CHIP_LABEL_MIN). A chip is never narrower than its words: the ones
  // sharing a row take what's left equally, and a second line when the
  // row can't hold them all. The focus ring is drawn inside each chip,
  // where the row's rounded clip can't cut it to a line (#1025).
  const chip = `inline-flex min-h-11 items-center justify-center -outline-offset-2 transition-colors md:not-pointer-coarse:min-h-0 ${
    CHIP_SIZE[size]
  }${equal ? " flex-1" : ""}${capitalize ? " capitalize" : ""}`;
  const text = `inline-flex items-center justify-center gap-1.5 ${CHIP_LABEL_MIN[size]} md:min-w-0`;
  const isOff = !options.some((o) => o.value === value);
  const rove = useRovingFocus(radio ? { select: true, hint: false } : {});
  return (
    <div
      role={radio ? "radiogroup" : "group"}
      aria-label={label}
      {...rove.props}
      // The chips take a second line where one doesn't hold them (a 320px
      // phone with a theme's large text, #824): the last was cut off.
      className={`flex flex-wrap overflow-hidden border border-fg/10 ${
        rounded === "md" ? "rounded-md" : "rounded-lg"
      }${fit ? " w-fit" : ""}${shrink ? " max-w-full shrink-0" : ""}${onPage ? " page-control" : ""}`}
    >
      {rove.hint}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-rove-item
          role={radio ? "radio" : undefined}
          aria-pressed={radio ? undefined : value === o.value}
          aria-checked={radio ? value === o.value : undefined}
          onClick={() => onChange(o.value)}
          className={`${chip} ${
            value === o.value
              ? `bg-fg/15 text-fg ${CHOSEN}`
              : "text-ink-50 hover:text-ink-80"
          }`}
        >
          <span className={text}>{o.label}</span>
        </button>
      ))}
      {isOff && offLabel && (
        <span className={`${chip} bg-fg/15 text-fg ${CHOSEN}`}>
          <span className={text}>{offLabel(value)}</span>
        </span>
      )}
    </div>
  );
}

// The multi-select sibling of ChipGroup: each chip toggles on its own
// (aria-pressed), for picking any number of things, like which events or apps
// an alert channel takes. Wraps, so a long list stays inside its container.
//
// Each chip keeps a Tab stop of its own, where ChipGroup's row has one
// (#1087). These are toggles, each on or off by itself as a checkbox in a
// group is, not one choice among them: there's no chosen chip to hold a
// single stop when several are on, or none, and Tab reaching each one, with
// Space or Enter to flip it, is what a set of checkboxes does.
export function ChipToggles<T extends string>({
  label,
  options,
  selected,
  onChange,
  size = "xs",
  onPage = false,
}: {
  label: string;
  options: readonly ChipOption<T>[];
  selected: readonly T[];
  onChange: (selected: T[]) => void;
  size?: ChipSize;
  /** Set straight on the page, outside any card (.page-control). */
  onPage?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 max-w-full flex-wrap gap-1.5">
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() =>
              onChange(on ? selected.filter((v) => v !== o.value) : [...selected, o.value])
            }
            // A chip that's on is ticked and edged too, not only a shade
            // darker, which in light mode was hard to tell from the rest
            // (#958); 44px tall on a phone, as ChipGroup's are, and on a
            // tablet, where a finger presses it too (#1241).
            // A long name without a space is cut short, not let push the
            // page sideways on a phone (#841's try-out).
            className={`inline-flex min-h-11 max-w-full min-w-0 items-center gap-1 rounded-lg border transition-colors md:not-pointer-coarse:min-h-0 ${CHIP_SIZE[size]} ${
              on ? "border-fg/40 bg-fg/15 font-medium text-fg" : "border-fg/10 text-ink-50 hover:text-ink-80"
            }${onPage ? " page-control" : ""}`}
          >
            {on && (
              <svg aria-hidden viewBox="0 0 16 16" className="-ml-0.5 h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            )}
            {/* A name is cut short with "…"; a label made of parts (a
                calendar's dot, its name and its state) keeps its gaps. */}
            {typeof o.label === "string" ? (
              <span className="min-w-0 truncate">{o.label}</span>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap">{o.label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
