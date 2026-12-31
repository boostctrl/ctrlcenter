"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MAX_AREA_TITLE, type Area } from "@/lib/areas";
import RowMenu, { type RowAction } from "../editor/RowMenu";
import { MaxLengthNote, TextField } from "../ui";

// A section's title, kept as it's typed like all else here (#1313): it waited
// for the field to be left, and a page left before that lost it. One emptied
// is what it was, since a section is opened by it, and so is one on Escape.
function useTitle(title: string, onTitle: (title: string) => void) {
  const [draft, setDraft] = useState(title);
  // What it was as the field was come to, or as Enter left it: null elsewhere.
  const [before, setBefore] = useState<string | null>(null);
  const [was, setWas] = useState(title);
  if (was !== title) {
    setWas(title);
    // Not from here, where a space at its end is still being typed.
    if (title !== draft.trim()) setDraft(title);
  }
  const back = () => {
    const to = before ?? title;
    setDraft(to);
    if (to !== title) onTitle(to);
  };
  return {
    // Being changed, and so far changed at all.
    changed: before !== null && draft !== before,
    field: {
      value: draft,
      maxLength: MAX_AREA_TITLE,
      onFocus: () => setBefore(title),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const next = e.target.value.trim();
        setDraft(e.target.value);
        if (next !== "" && next !== title) onTitle(next);
      },
      onBlur: () => {
        if (draft.trim() === "") back();
        else setDraft(title);
        setBefore(null);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (draft.trim() === "") back();
          else setBefore(draft);
        }
        // Only what was typed goes, not the editor it's in.
        if (e.key === "Escape" && before !== null && draft !== before) {
          e.stopPropagation();
          back();
        }
      },
    },
  };
}

// In a widget's editor, for the section it's in. `made`: just now, so its title
// is in sight and ready to type over, as on the board.
export function SectionTitleField({ section, onTitle, made, onMade }: { section: Area; onTitle: (title: string) => void; made: boolean; onMade: () => void }) {
  const { field } = useTitle(section.title, onTitle);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!made) return;
    onMade();
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    // No further than that takes, so the open settings stay where they are.
    input.current?.scrollIntoView?.({ block: "nearest" });
  }, [made, onMade]);
  return <TextField ref={input} label="Section title" hint="For every widget in it." {...field} />;
}

// Over a section's widgets in the board's list: its title, to type over, and
// what else can be done to it.
export function SectionHeading({
  section,
  onTitle,
  dragProps,
  indicator,
  actions,
}: {
  section: Area;
  onTitle: (title: string) => void;
  // A row can be let go of over it, and the line where one would land.
  dragProps: object;
  indicator: string;
  actions: RowAction[];
}) {
  const { field, changed } = useTitle(section.title, onTitle);
  const note = useId();
  return (
    <div data-section={section.id} data-steps-aside {...dragProps} className={`flex min-h-11 items-center gap-3 rounded-xl px-2 pt-2 ${indicator}`}>
      {/* The rows' switches line up under one another, so it keeps its own words
          to the left of the menu. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <input
          {...field}
          aria-label="Section title"
          aria-describedby={note}
          size={Math.max(12, field.value.length + 1)}
          // Drawn as a field: as plain words until it was hovered, nothing said
          // that it could be typed in.
          className="accent-focus max-w-full min-w-0 rounded-lg border border-fg/10 bg-fg/[0.06] px-2 py-1 text-sm font-semibold text-ink-90 outline-none transition-colors hover:border-fg/25 max-md:min-h-11 max-md:text-base pointer-coarse:min-h-11 pointer-coarse:text-base"
        />
        {section.collapsed && <span className="px-2 text-xs text-ink-60">Starts closed</span>}
        <MaxLengthNote id={note} value={changed ? field.value : ""} max={MAX_AREA_TITLE} />
      </span>
      <RowMenu label={`More for the section ${section.title}`} actions={actions} />
    </div>
  );
}
