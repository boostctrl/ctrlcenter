"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { buttonClasses } from "@/lib/buttons";
import { useScrollFade } from "../useScrollFade";
import { placeMenu } from "./menuPlacement";

// A row's "…" menu (#585): what can be done to the row without opening it.
// It also holds the moves a drag makes (up, down, to the top, to the end),
// so a keyboard or a touch screen can reorder too.
// `hint` is a second, quieter line under the label (what a kind of widget
// shows, in the Add widget menu).
export type RowAction = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; hint?: string };
// One that's disabled with a hint keeps its place in the arrows' order, so
// the hint, which says why, is reached and read (#1241).

export default function RowMenu({
  label,
  actions,
  text,
  align = "right",
  onOpenChange,
}: {
  label: string;
  actions: RowAction[];
  // A worded trigger ("Add widget") in place of the three dots.
  text?: string;
  align?: "left" | "right";
  // Told as it opens and closes, for a list that mustn't move meanwhile. One
  // function for as long as the menu's there.
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (open && buttonRef.current && menuRef.current) placeMenu(buttonRef.current, menuRef.current);
  }, [open]);
  // Where it goes on below what fits, its edge fades: on a phone a theme's
  // Delete was cut off at the foot, with nothing to say so (#1371).
  useScrollFade(listRef, open);

  useEffect(() => {
    if (!open || !onOpenChange) return;
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    // Opened: the first thing that can be chosen takes the focus.
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={ref} className="relative shrink-0" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={text ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className={text ? buttonClasses("primary", "sm") : buttonClasses("plain", "icon")}
      >
        {text ?? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="19" cy="12" r="1.6" />
          </svg>
        )}
      </button>
      {open && (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          data-row-menu
          aria-label={label}
          className={`absolute top-full z-20 mt-1 flex max-h-96 flex-col rounded-xl border border-fg/10 bg-[var(--background)] shadow-lg ${
            actions.some((a) => a.hint) ? "w-72 max-w-[calc(100vw-2rem)]" : "min-w-44"
          } ${align === "left" ? "left-0" : "right-0"}`}
        >
          <div ref={listRef} role="none" className="flex min-h-0 scroll-py-10 flex-col overflow-y-auto rounded-xl p-1">
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                disabled={a.disabled && !a.hint}
                aria-disabled={(a.disabled && a.hint !== undefined) || undefined}
                onClick={() => {
                  if (a.disabled) return;
                  setOpen(false);
                  buttonRef.current?.focus();
                  a.onSelect();
                }}
                // 44px tall on a phone, as the row's buttons are, or as tall as
                // what it says: a menu that scrolls had squeezed them.
                className={`shrink-0 rounded-lg px-3 py-2 text-left text-sm transition-colors max-md:min-h-11 disabled:opacity-40 ${
                  a.disabled && a.hint ? "cursor-not-allowed text-ink-40" : a.danger ? "text-status-down hover:bg-status-down/10" : "text-ink-80 hover:bg-fg/10 hover:text-fg"
                }`}
              >
                {a.label}
                {a.hint && <span className={`block text-xs ${a.disabled ? "text-ink-60" : "text-ink-50"}`}>{a.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
