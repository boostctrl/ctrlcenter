import { PERMISSIONS, inOrder, type GroupSet, type Permission, type PermissionsUpdate } from "@/lib/schema/permissions";
import type { ResolvedSets } from "@/lib/permissions";

// What people see (#1183), as the Accounts & groups page draws and changes
// it. Plain functions over the sets GET /api/accounts answers, tested
// without a browser.

export const PERMISSION_WORDS: Record<Permission, { label: string; hint: string }> = {
  counts: { label: "Counts and states", hint: "On a service’s tile: 3 streams" },
  calendarPage: { label: "Calendar page", hint: "With their boards’ calendars" },
  readingPage: { label: "Reading page", hint: "With their boards’ feeds" },
  mediaPage: { label: "Media page", hint: "Its cards and releases too" },
  playing: { label: "What’s playing", hint: "Titles, never who’s watching" },
  health: { label: "Problems", hint: "How many, and tiles in amber" },
};

// Everyone's and all that Members have, and each group's as it's stored.
export type SetsDraft = ResolvedSets;

const without = (set: readonly Permission[], p: Permission) => set.filter((x) => x !== p);

// Members have whatever everyone has, so ticking Everyone's ticks theirs.
// Unticking it takes it from visitors alone: what members had stays theirs,
// to untick in its own column.
export const withEveryone = (d: SetsDraft, p: Permission, on: boolean): SetsDraft => ({
  ...d,
  everyone: on ? inOrder([...d.everyone, p]) : without(d.everyone, p),
  members: inOrder([...d.members, p]),
});
export const withMembers = (d: SetsDraft, p: Permission, on: boolean): SetsDraft =>
  d.everyone.includes(p) ? d : { ...d, members: on ? inOrder([...d.members, p]) : without(d.members, p) };

// What a group can add: what Members don't have. One given Everyone's set or
// Members' by name adds nothing.
export const toGive = (d: SetsDraft): Permission[] => PERMISSIONS.filter((p) => !d.members.includes(p));
const own = (set: GroupSet | undefined): Permission[] => (Array.isArray(set) ? set : []);
export const groupAdds = (d: SetsDraft, group: string): Permission[] => own(Object.hasOwn(d.groups, group) ? d.groups[group] : undefined).filter((p) => !d.members.includes(p));
// `adds`: those of `toGive` the group has now. What it was given that
// members have too stays with it, for when they don't.
export function withGroup(d: SetsDraft, group: string, adds: readonly Permission[]): SetsDraft {
  const before = Object.hasOwn(d.groups, group) ? d.groups[group] : undefined;
  const next = inOrder([...own(before).filter((p) => d.members.includes(p)), ...adds]);
  const groups = { ...d.groups };
  if (next.length > 0) groups[group] = next;
  else delete groups[group];
  return { ...d, groups };
}

// What to send for a draft, or null when it's as stored. Everyone's and
// Members' go together, as one says what the other has.
export function changeOf(stored: SetsDraft, draft: SetsDraft): PermissionsUpdate | null {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const groups: NonNullable<PermissionsUpdate["groups"]> = {};
  for (const g of new Set([...Object.keys(stored.groups), ...Object.keys(draft.groups)])) {
    const now = Object.hasOwn(draft.groups, g) ? draft.groups[g] : null;
    if (!same(Object.hasOwn(stored.groups, g) ? stored.groups[g] : null, now)) groups[g] = now;
  }
  const sets = !same(stored.everyone, draft.everyone) || !same(stored.members, draft.members);
  if (!sets && Object.keys(groups).length === 0) return null;
  return { ...(sets ? { everyone: draft.everyone, members: draft.members } : {}), ...(Object.keys(groups).length > 0 ? { groups } : {}) };
}

export const permissionList = (set: readonly Permission[]): string => set.map((p) => PERMISSION_WORDS[p].label).join(", ");
