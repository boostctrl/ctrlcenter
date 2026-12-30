// The site bar's shared shapes (#640, #641): a menu or result row, its icon
// tile, a group heading, and a drop-down's frame. bar-item, bar-icon and bar-drop round
// them as far as the design does (globals.css).
export const ITEM =
  "marks-chosen flex min-h-11 w-full items-center gap-2.5 bar-item px-3 text-left text-[0.95rem] text-fg transition-colors hover:bg-fg/[0.07] focus-visible:bg-fg/[0.07]";
export const ITEM_ICON = "inline-flex h-[1.875rem] w-[1.875rem] shrink-0 items-center justify-center bar-icon bg-fg/[0.06] text-ink-80";
export const GROUP = "px-3 pt-2.5 pb-1 text-xs font-bold tracking-[0.14em] text-ink-60 section-label";
// The account's own column, headed by its name as it's written (#1054): in
// the group headings' capitals, the account named admin read as a role.
export const GROUP_NAME = "truncate px-3 pt-2.5 pb-1 text-xs font-bold text-ink-60";
export const DROP = "absolute top-[3.375rem] z-40 bar-drop border border-fg/15 bg-[var(--background)] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.45)]";
export const CURRENT = "bg-[color-mix(in_srgb,var(--accent-from)_16%,transparent)]";
