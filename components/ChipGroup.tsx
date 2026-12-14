"use client";

import type { ReactNode } from "react";
import { useRovingFocus } from "./useRovingFocus";

export type ChipOption<T extends string | number> = {
  value: T;
  label: ReactNode;
};

type ChipSize = "2xs" | "xs" | "sm" | "md" | "lg";

// The padding/text size of each chip. The selected/muted colors and the border
// shell are invariant — only the scale differs between call sites.
const CHIP_SIZE: Record<ChipSize, string> = {
  "2xs": "px-2.5 py-1 text-[10px]",
  xs: "px-2.5 py-1 text-xs",
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-xs",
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
  /** Keep the row intact next to a flexible sibling (shrink-0). */
  shrink?: boolean;
  rounded?: "md" | "lg";
  capitalize?: boolean;
  offLabel?: (value: T) => ReactNode;
}) {
  // 44px tall on a phone, a finger's target (#1042, #979); the focus ring
  // drawn inside each chip, where the row's rounded clip can't cut it to a
  // line (#1025).
  const chip = `inline-flex min-h-11 items-center justify-center gap-1.5 -outline-offset-2 transition-colors md:min-h-0 ${
    CHIP_SIZE[size]
  }${equal ? " flex-1" : ""}${capitalize ? " capitalize" : ""}`;
  const isOff = !options.some((o) => o.value === value);
  const rove = useRovingFocus();
  return (
    <div
      role="group"
      aria-label={label}
      {...rove.props}
      className={`flex overflow-hidden border border-fg/10 ${
        rounded === "md" ? "rounded-md" : "rounded-lg"
      }${fit ? " w-fit" : ""}${shrink ? " shrink-0" : ""}`}
    >
      {rove.hint}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-rove-item
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`${chip} ${
            value === o.value
              ? "bg-fg/15 text-fg"
              : "text-ink-50 hover:text-ink-80"
          }`}
        >
          {o.label}
        </button>
      ))}
      {isOff && offLabel && (
        <span className={`${chip} bg-fg/15 text-fg`}>{offLabel(value)}</span>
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
}: {
  label: string;
  options: readonly ChipOption<T>[];
  selected: readonly T[];
  onChange: (selected: T[]) => void;
  size?: ChipSize;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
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
            // (#958); 44px tall on a phone, as ChipGroup's are.
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border transition-colors md:min-h-0 ${CHIP_SIZE[size]} ${
              on ? "border-fg/40 bg-fg/15 font-medium text-fg" : "border-fg/10 text-ink-50 hover:text-ink-80"
            }`}
          >
            {on && (
              <svg aria-hidden viewBox="0 0 16 16" className="-ml-0.5 h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
