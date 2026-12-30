"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { PERMISSION_LABELS } from "@/lib/permissions";
import { PERMISSIONS } from "@/lib/schema/permissions";
import { VISITOR_ID, permissionsHref, rememberViewAsFrom, viewAsHref } from "@/lib/what-they-see";
import { STUCK } from "../editor/InPlaceEditor";
import { andList } from "../settings/AlertChannelEditor";
import { Hint, controlClasses, fieldLabelClasses } from "../ui";
import { PERMISSION_HINTS, groupAdds, isDefault, membersHave, toGive, withDefaults, withEveryone, withGroup, withMembers, withoutCounts, type SetsDraft } from "./permissionsView";
import { plural, type GroupUsage } from "./peopleView";

// What people see (#1183): a table of the permissions, a column for
// everyone, one for members and the admins' that has them all, then what
// each group gets on top. Nothing changes until it's saved, as one tick
// changes what everybody sees.
export default function PermissionsPanel({
  draft,
  groups,
  members: people,
  mediaOff,
  changed,
  restored,
  saving,
  onChange,
  onSave,
  onPutBack,
  onGroups,
  lookAs,
  onLookAs,
  onTry,
}: {
  draft: SetsDraft;
  groups: readonly GroupUsage[];
  // The accounts there are to look at the site as.
  members: readonly Someone[];
  // The Media page is off for the site, whoever has it here.
  mediaOff: boolean;
  changed: boolean;
  // The changes are those of a look at the site with them (#1404), here again.
  restored: boolean;
  saving: boolean;
  onChange: (next: SetsDraft) => void;
  onSave: () => void;
  onPutBack: () => void;
  onGroups: () => void;
  // Whom to look at the site as: an account's name, or VISITOR_ID.
  lookAs: string;
  onLookAs: (account: string) => void;
  // Look at it, with the changes that aren't saved (#1404).
  onTry: (account: string) => void;
}) {
  const extras = toGive(draft);
  const members = membersHave(draft);
  const idle = withoutCounts(draft);
  return (
    <div className="flex flex-col gap-5 px-3 py-2">
      <p className="max-w-prose text-sm text-ink-70">
        Who gets a board, an app or a tile is set on each one. This is what they see on it, and which pages they can open. Everyone takes in visitors who
        aren&apos;t signed in. Members are anyone signed in, and have whatever everyone has.
      </p>
      <table className="w-full max-w-3xl table-fixed text-left text-sm">
        <thead>
          <tr className="align-bottom">
            <th scope="col" className="pb-2">
              <span className="sr-only">Permission</span>
            </th>
            {["Everyone", "Members", "Admins"].map((who) => (
              <th key={who} scope="col" className="w-16 pb-2 text-center text-xs font-semibold text-ink-90 md:w-32 md:text-sm">
                {who}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSIONS.map((p) => {
            const everyone = draft.everyone.includes(p);
            const label = PERMISSION_LABELS[p];
            return (
              <tr key={p} className="border-t border-fg/10">
                <th scope="row" className="py-2 pr-2 font-normal">
                  <span className="block text-ink-90">{label}</span>
                  <span className="block text-xs text-ink-50">{p === "mediaPage" && mediaOff ? "Off for now, on General" : PERMISSION_HINTS[p]}</span>
                </th>
                <Tick label={`${label}, for everyone`} checked={everyone} disabled={saving} onChange={(on) => onChange(withEveryone(draft, p, on))} />
                {/* Theirs as everyone's: there's nothing to untick here. */}
                <Tick
                  label={`${label}, for members${everyone ? " (everyone has it)" : ""}`}
                  checked={members.includes(p)}
                  disabled={saving || everyone}
                  title={everyone ? "Everyone has it" : undefined}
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
      {idle.length > 0 && (
        <p role="status" className="max-w-prose text-xs text-status-warning">
          What’s playing and Health add to a service’s tile, which only those with Counts and states get: {andList(idle)} {idle.length === 1 && idle[0] !== "members" ? "doesn’t" : "don’t"} have it, so there they do nothing.
        </p>
      )}

      <div className="flex max-w-3xl flex-col gap-3">
        <span className={fieldLabelClasses}>What a group gets on top</span>
        {groups.length === 0 ? (
          <Hint>
            No groups yet. Add one under{" "}
            <button type="button" onClick={onGroups} className="underline underline-offset-2 hover:text-ink-80">
              Groups
            </button>{" "}
            to give some people more than other members.
          </Hint>
        ) : extras.length === 0 ? (
          <Hint>Members have all of it, so a group has nothing to add. Untick something for members, and you can give it to a group here.</Hint>
        ) : (
          groups.map((g) => {
            const has = groupAdds(draft, g.id);
            return (
              <div key={g.id} role="group" aria-label={`What ${g.id} gets on top`} className="flex flex-wrap items-center gap-x-4 border-t border-fg/10 pt-2">
                <span className="min-w-0 basis-40 text-sm max-md:basis-full">
                  <span className="block font-mono text-ink-90 [overflow-wrap:anywhere]">{g.id}</span>
                  <span className="block text-xs text-ink-50">{g.members.length > 0 ? plural(g.members.length, "member") : "No members"}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap gap-x-5">
                  {extras.map((p) => (
                    <label key={p} className={`inline-flex min-h-11 items-center gap-2 text-sm text-ink-80 ${saving ? "cursor-not-allowed" : "cursor-pointer"}`}>
                      <input
                        type="checkbox"
                        checked={has.includes(p)}
                        disabled={saving}
                        onChange={(e) => onChange(withGroup(draft, g.id, p, e.target.checked))}
                        className="accent-focus h-4 w-4"
                      />
                      {PERMISSION_LABELS[p]}
                    </label>
                  ))}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* At the foot of the screen while there's something to save, however
          many groups are above it, and what it would change is a look away. */}
      <div className={`-mx-3 flex flex-wrap items-center gap-2 border-t border-fg/10 px-3 py-3 ${changed ? `glass-card-solid rounded-xl ${STUCK}` : ""}`}>
        <Held off={!changed || saving} onPress={onSave} primary>
          {saving ? "Saving…" : "Save"}
        </Held>
        <Held off={!changed || saving} onPress={onPutBack}>
          Put back
        </Held>
        <span role="status" className="min-w-0 flex-1 basis-48 text-xs text-ink-70 empty:basis-0">
          {changed ? `${restored ? "Here again as you left them. " : ""}Not saved yet: everyone sees what they did before.` : ""}
        </span>
        <SeeItAs members={people} who={lookAs} onWho={onLookAs} changed={changed} busy={saving} onTry={onTry} />
      </div>
      <Hint>
        Tick something and see the site with it before you save: only you do, and your changes are here when you&apos;re done looking.
      </Hint>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-72">
          <Hint>A server&apos;s name or address, an error message, a setting and an action are for admins alone, whatever is ticked here.</Hint>
        </span>
        {!isDefault(draft) && (
          <button type="button" onClick={() => onChange(withDefaults(draft))} className={buttonClasses("ghost", "sm")}>
            Use the defaults
          </button>
        )}
      </div>
    </div>
  );
}

type Someone = { id: string; label: string; groups: readonly string[] };

// The site as a visitor or a member has it, or would with the changes that
// aren't saved (#1404). Those go with the look, so it needs no Save first.
function SeeItAs({
  members,
  who,
  onWho,
  changed,
  busy,
  onTry,
}: {
  members: readonly Someone[];
  who: string;
  onWho: (account: string) => void;
  changed: boolean;
  busy: boolean;
  onTry: (account: string) => void;
}) {
  // One removed since is a visitor again.
  const member = members.find((m) => m.id === who);
  const as = member?.id ?? VISITOR_ID;
  const label = `View as ${member?.label ?? "a visitor"}`;
  return (
    <div className="flex min-w-0 items-center gap-2 max-md:basis-full">
      {members.length > 0 && (
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-ink-70">
          <span className="shrink-0">See the site as</span>
          {/* A person is their name and groups, for as much as there's room. */}
          <select value={as} onChange={(e) => onWho(e.target.value)} className={`${controlClasses} min-w-0 flex-1 truncate text-sm md:w-52`}>
            <option value={VISITOR_ID}>A visitor</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.groups.length > 0 ? `${m.label} (${m.groups.join(", ")})` : m.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {changed ? (
        <Held off={busy} onPress={() => onTry(as)} look={label}>
          {members.length > 0 ? "View" : label}
        </Held>
      ) : (
        <Link
          data-look
          href={viewAsHref(as)}
          aria-label={label}
          onClick={() => rememberViewAsFrom(permissionsHref({ account: as, unsaved: false }), as)}
          className={`${buttonClasses("ghost", "sm")} inline-flex shrink-0 items-center`}
        >
          {members.length > 0 ? "View" : label}
        </Link>
      )}
    </div>
  );
}

function Tick({ label, title, checked, disabled, onChange }: { label: string; title?: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <td className="text-center">
      {/* A finger's target around the box. */}
      <label title={title} className={`inline-flex min-h-11 min-w-11 items-center justify-center ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
        <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-focus h-4 w-4" />
      </label>
    </td>
  );
}

// A button that says it's off and stays where it is: a disabled one lets go
// of the keyboard, which a save then left at the top of the page.
// `look`: it's the one that looks at the site as someone, by its full name.
export function Held({ off, onPress, primary = false, look, children }: { off: boolean; onPress: () => void; primary?: boolean; look?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      data-look={look === undefined ? undefined : ""}
      aria-label={look}
      aria-disabled={off || undefined}
      onClick={() => {
        if (!off) onPress();
      }}
      className={`${buttonClasses(primary ? "primary" : "ghost", "sm")} aria-disabled:cursor-default aria-disabled:opacity-50`}
    >
      {children}
    </button>
  );
}
