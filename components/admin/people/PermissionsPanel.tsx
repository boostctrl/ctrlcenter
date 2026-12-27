"use client";

import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { ChipToggles } from "@/components/ChipGroup";
import { PERMISSIONS, type Permission } from "@/lib/schema/permissions";
import { VISITOR_ID, viewAsHref } from "@/lib/what-they-see";
import { Hint, fieldLabelClasses } from "../ui";
import { PERMISSION_WORDS, groupAdds, membersHave, permissionList, toGive, withEveryone, withGroup, withMembers, type SetsDraft } from "./permissionsView";
import { plural, type GroupUsage } from "./peopleView";

// What people see (#1183): a table of the permissions, a column for
// everyone, one for members and the admins' that has them all, then what
// each group adds. Nothing changes until it's saved, as one tick changes
// what everybody sees.
export default function PermissionsPanel({
  draft,
  groups,
  changed,
  saving,
  onChange,
  onSave,
  onPutBack,
}: {
  draft: SetsDraft;
  groups: readonly GroupUsage[];
  changed: boolean;
  saving: boolean;
  onChange: (next: SetsDraft) => void;
  onSave: () => void;
  onPutBack: () => void;
}) {
  const extras = toGive(draft);
  const members = membersHave(draft);
  return (
    <div className="flex flex-col gap-5 px-3 py-2">
      <p className="max-w-prose text-sm text-ink-70">
        Who gets a board, an app or a tile is set on each one. This is what they see on it, and which pages they can open. Members are anyone signed in;
        everyone takes in visitors who aren&apos;t.
      </p>
      <table className="w-full max-w-3xl table-fixed text-left text-sm">
        <thead>
          <tr className="align-bottom">
            <th scope="col" className="pb-2">
              <span className="sr-only">Permission</span>
            </th>
            {["Everyone", "Members", "Admins"].map((who) => (
              <th key={who} scope="col" className="w-15 pb-2 text-center text-xs font-semibold text-ink-90 md:w-32 md:text-sm">
                {who}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSIONS.map((p) => {
            const everyone = draft.everyone.includes(p);
            const { label, hint } = PERMISSION_WORDS[p];
            return (
              <tr key={p} className="border-t border-fg/10">
                <th scope="row" className="py-2 pr-2 font-normal">
                  <span className="block text-ink-90">{label}</span>
                  <span className="block text-xs text-ink-50">{hint}</span>
                </th>
                <Tick label={`${label}, for everyone`} checked={everyone} disabled={saving} onChange={(on) => onChange(withEveryone(draft, p, on))} />
                {/* Theirs as everyone's: there's nothing to untick here. */}
                <Tick
                  label={`${label}, for members${everyone ? " (everyone has it)" : ""}`}
                  checked={members.includes(p)}
                  disabled={saving || everyone}
                  onChange={(on) => onChange(withMembers(draft, p, on))}
                />
                <td className="text-center">
                  <svg role="img" aria-label="Yes" viewBox="0 0 16 16" className="mx-auto h-4 w-4 text-ink-50" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="flex max-w-3xl flex-col gap-3">
        <span className={fieldLabelClasses}>Groups, besides what members see</span>
        {groups.length === 0 ? (
          <Hint>No groups yet. Add one under Groups to give some people more than other members.</Hint>
        ) : extras.length === 0 ? (
          <Hint>Members have all of it, so a group has nothing to add. Untick something for members, and you can give it to a group here.</Hint>
        ) : (
          groups.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="min-w-0 basis-40 text-sm">
                <span className="block truncate font-mono text-ink-90">{g.id}</span>
                <span className="block text-xs text-ink-50">{g.members.length > 0 ? plural(g.members.length, "account") : "Nobody in it"}</span>
              </span>
              <ChipToggles
                label={`What ${g.id} sees besides`}
                options={extras.map((p) => ({ value: p, label: PERMISSION_WORDS[p].label }))}
                selected={groupAdds(draft, g.id)}
                onChange={(next: Permission[]) => onChange(withGroup(draft, g.id, next))}
              />
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-fg/10 pt-3">
        <button type="button" disabled={!changed || saving} onClick={onSave} className={buttonClasses("primary", "sm")}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={!changed || saving} onClick={onPutBack} className={buttonClasses("ghost", "sm")}>
          Put back
        </button>
        <span role="status" className="min-w-0 flex-1 basis-48 text-xs text-ink-70 empty:basis-0">
          {changed ? "Not saved yet: everyone sees what they did before." : ""}
        </span>
        <Link href={viewAsHref(VISITOR_ID)} className={`${buttonClasses("ghost", "sm")} inline-flex items-center`}>
          View as a visitor
        </Link>
      </div>
      <Hint>A server&apos;s name or address, an error message, a setting and an action are for admins alone, whatever is ticked here.</Hint>
    </div>
  );
}

function Tick({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <td className="text-center">
      {/* A finger's target around the box. */}
      <label className={`inline-flex min-h-11 min-w-11 items-center justify-center ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
        <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-focus h-4 w-4" />
      </label>
    </td>
  );
}

// What a group sees besides, for its row under Groups.
export const besides = (sets: SetsDraft, group: string): string | null => permissionList(groupAdds(sets, group)) || null;
