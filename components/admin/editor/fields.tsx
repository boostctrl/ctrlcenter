"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Group } from "@/lib/schema";
import AudiencePicker from "../AudiencePicker";
import { visibilityLevel, withLevel, type Visibility } from "./visibility";
import { Hint, TextField, controlClasses, fieldLabelClasses } from "../ui";

// Fields the in-place editors share (#585).

const NEW_GROUP = "\u0000new";

// The group an app or a bookmark belongs to, by name. A select of the groups
// there are, with "New group…" for one that isn't there yet. The new name is
// taken when the field is left or Enter is pressed, not letter by letter: an
// existing item saves as it changes, and each save of a half-typed name would
// start a group of its own.
export function GroupField({
  value,
  onChange,
  groups,
  optional = false,
  hint,
  note,
}: {
  value: string;
  onChange: (name: string) => void;
  groups: Group[];
  // Whether "None" is offered (an app needn't be in a group; a bookmark is).
  optional?: boolean;
  hint?: string;
  // What the group chosen means for it (#1521), said as it changes.
  note?: ReactNode;
}) {
  const id = useId();
  const known = groups.some((g) => g.name === value);
  // Naming a new group: the select shows "New group…" and the name is typed
  // below it.
  const [naming, setNaming] = useState(value !== "" && !known);
  const [typed, setTyped] = useState(naming ? value : "");
  const showNew = naming || (value !== "" && !known);
  const commit = () => {
    const name = typed.trim();
    if (name !== value) onChange(name);
  };
  // The page going away leaves the field too (#1532): the name goes with what
  // the editor stores then, so this is heard before the editor's own.
  const leaving = useRef<() => unknown>(commit);
  useEffect(() => {
    // With none typed yet, it stays in the group it's in.
    leaving.current = () => typed.trim() && commit();
  });
  useEffect(() => {
    if (!naming) return;
    const left = () => leaving.current();
    window.addEventListener("beforeunload", left, true);
    window.addEventListener("pagehide", left, true);
    return () => {
      window.removeEventListener("beforeunload", left, true);
      window.removeEventListener("pagehide", left, true);
    };
  }, [naming]);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={fieldLabelClasses}>
        Group
      </label>
      <select
        id={id}
        data-field="group"
        aria-describedby={[hint && `${id}-hint`, note && `${id}-note`].filter(Boolean).join(" ") || undefined}
        className={controlClasses}
        value={showNew ? NEW_GROUP : value}
        onChange={(e) => {
          if (e.target.value === NEW_GROUP) {
            setNaming(true);
            setTyped("");
            return;
          }
          setNaming(false);
          onChange(e.target.value);
        }}
      >
        {(optional || value === "") && <option value="">{optional ? "None" : "Choose a group"}</option>}
        {groups.map((g) => (
          <option key={g.id} value={g.name}>
            {g.name}
          </option>
        ))}
        <option value={NEW_GROUP}>New group…</option>
      </select>
      {showNew && (
        <input
          aria-label="New group's name"
          placeholder="New group's name"
          className={controlClasses}
          value={naming ? typed : value}
          onChange={(e) => {
            setNaming(true);
            setTyped(e.target.value);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
        />
      )}
      {hint && <Hint id={`${id}-hint`}>{hint}</Hint>}
      <div id={`${id}-note`} role="status" className="empty:-mt-1.5">
        {note}
      </div>
    </div>
  );
}

// Who sees an item (#423): everyone, every signed-in account (#720), admins
// and the accounts and groups ticked, or admins alone.
export function VisibilityFields({
  value,
  onChange,
  idPrefix,
  noun,
  note,
  legend = `Who sees this ${noun}`,
}: {
  value: Visibility;
  onChange: (next: Visibility) => void;
  idPrefix: string;
  noun: string;
  note: string;
  // Several items at once (#594): "Who sees them".
  legend?: string;
}) {
  const mode = visibilityLevel(value);
  const options = [
    { id: "everyone", label: "Everyone", hint: "Signed-out visitors included." },
    {
      id: "members",
      label: "Members",
      hint: "Everyone signed in, and no signed-out visitor: a wall tablet or kiosk that isn't signed in won't show it.",
    },
    { id: "some", label: "Admins and the people you choose", hint: "The accounts and groups you tick below." },
    { id: "admins", label: "Admins only", hint: "Hidden from visitors and members." },
  ] as const;
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className={`${fieldLabelClasses} mb-2`}>{legend}</legend>
        {options.map((o) => (
          <label
            key={o.id}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
              mode === o.id ? "border-fg/25 bg-fg/[0.06]" : "border-fg/10 hover:bg-fg/[0.03]"
            }`}
          >
            <input
              type="radio"
              name={`${idPrefix}-visibility`}
              className="accent-focus mt-0.5"
              checked={mode === o.id}
              onChange={() => onChange(withLevel(value, o.id))}
            />
            <span className="flex flex-col">
              <span className="font-medium text-ink-90">{o.label}</span>
              <span className="text-xs text-ink-50">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === "some" && (
        <AudiencePicker idPrefix={idPrefix} value={value.audience} onChange={(audience) => onChange({ ...value, audience })} />
      )}
      <Hint>{note}</Hint>
    </>
  );
}

// A web address field: a bare host ("plex.local:32400") gets http:// when the
// field is left (#277).
export function AddressField({
  value,
  required = true,
  hint,
  onChange,
  onBlur,
}: {
  value: string;
  required?: boolean;
  hint?: string;
  onChange: (value: string) => void;
  onBlur: (value: string) => void;
}) {
  return (
    <TextField
      label="URL"
      required={required}
      hint={hint}
      inputMode="url"
      autoCapitalize="off"
      spellCheck={false}
      placeholder="https://"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => onBlur(e.target.value)}
    />
  );
}
