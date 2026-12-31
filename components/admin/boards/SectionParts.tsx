"use client";

import { useId, useState } from "react";
import { MAX_AREA_TITLE, type Area } from "@/lib/areas";
import RowMenu, { type RowAction } from "../editor/RowMenu";
import { MaxLengthNote, TextField } from "../ui";

// A section's title as it's typed: kept on Enter, or once the field's left,
// as on the board. One emptied is what it was, since a section is opened by it.
function useTitle(title: string, onTitle: (title: string) => void) {
  const [draft, setDraft] = useState(title);
  const [was, setWas] = useState(title);
  if (was !== title) {
    setWas(title);
    setDraft(title);
  }
  const keep = () => {
    const next = draft.trim();
    if (next === "" || next === title) setDraft(title);
    else onTitle(next);
  };
  return {
    value: draft,
    maxLength: MAX_AREA_TITLE,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: keep,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        keep();
      }
      // Only what was typed goes, not the editor it's in.
      if (e.key === "Escape" && draft !== title) {
        e.stopPropagation();
        setDraft(title);
      }
    },
  };
}

// In a widget's editor, for the section it's in.
export function SectionTitleField({ section, onTitle }: { section: Area; onTitle: (title: string) => void }) {
  return <TextField label="Section title" hint="For every widget in it." {...useTitle(section.title, onTitle)} />;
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
  const field = useTitle(section.title, onTitle);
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
          className="max-w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-ink-90 hover:border-fg/20 max-md:min-h-11 max-md:text-base pointer-coarse:min-h-11 pointer-coarse:text-base"
        />
        {section.collapsed && <span className="px-2 text-xs text-ink-60">Starts closed</span>}
        <MaxLengthNote id={note} value={field.value === section.title ? "" : field.value} max={MAX_AREA_TITLE} />
      </span>
      <RowMenu label={`More for the ${section.title} section`} actions={actions} />
    </div>
  );
}
