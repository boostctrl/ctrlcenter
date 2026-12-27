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
  // Not "Problems": some tiles, such as Proxmox's, count theirs among their
  // counts, for anyone who has those.
  health: { label: "Health", hint: "Reported problems, amber tiles" },
};

// Everyone's, Members' and each group's as it's stored. `members` is all
// they have to begin with, and then what's ticked in their own column:
// `membersHave` is what they'd see.
export type SetsDraft = ResolvedSets;

export const membersHave = (d: SetsDraft): Permission[] => inOrder([...d.everyone, ...d.members]);

const without = (set: readonly Permission[], p: Permission) => set.filter((x) => x !== p);

// Members have whatever everyone has, for as long as everyone does.
// Unticking it takes it from visitors alone: what members had stays theirs,
// to untick in its own column, and what they only had with everyone goes.
export const withEveryone = (d: SetsDraft, p: Permission, on: boolean): SetsDraft => ({
  ...d,
  everyone: on ? inOrder([...d.everyone, p]) : without(d.everyone, p),
});
export const withMembers = (d: SetsDraft, p: Permission, on: boolean): SetsDraft =>
  d.everyone.includes(p) ? d : { ...d, members: on ? inOrder([...d.members, p]) : without(d.members, p) };

// What a group can add: what Members don't have. One given Everyone's set or
// Members' by name adds nothing.
export const toGive = (d: SetsDraft): Permission[] => PERMISSIONS.filter((p) => !membersHave(d).includes(p));
const own = (set: GroupSet | undefined): Permission[] => (Array.isArray(set) ? set : []);
export const groupAdds = (d: SetsDraft, group: string): Permission[] => {
  const adds = toGive(d);
  return own(Object.hasOwn(d.groups, group) ? d.groups[group] : undefined).filter((p) => adds.includes(p));
};
// `adds`: those of `toGive` the group has now. What it was given that
// members have too stays with it, for when they don't.
export function withGroup(d: SetsDraft, group: string, adds: readonly Permission[]): SetsDraft {
  const before = Object.hasOwn(d.groups, group) ? d.groups[group] : undefined;
  const next = inOrder([...own(before).filter((p) => membersHave(d).includes(p)), ...adds]);
  const groups = { ...d.groups };
  if (next.length > 0) groups[group] = next;
  else delete groups[group];
  return { ...d, groups };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// A draft's changes, made to the sets as they stand now, one permission at a
// time: what another admin ticked or unticked since stays so, and a group
// renamed or removed under Groups isn't asked for by a name that's gone.
// `from`: the sets the draft was made to.
export type SetsEdit = { from: SetsDraft; draft: SetsDraft };
export function rebased({ from, draft }: SetsEdit, stored: SetsDraft, known: readonly string[]): SetsDraft {
  const changed = (was: readonly Permission[], now: readonly Permission[], to: readonly Permission[]) =>
    inOrder([...to.filter((p) => now.includes(p) || !was.includes(p)), ...now.filter((p) => !was.includes(p))]);
  const groups = { ...stored.groups };
  for (const g of new Set([...Object.keys(from.groups), ...Object.keys(draft.groups)])) {
    const [was, now, to] = [from, draft, stored].map((s) => (Object.hasOwn(s.groups, g) ? s.groups[g] : undefined));
    if (!known.includes(g) || same(was, now)) continue;
    const next = changed(own(was), own(now), own(to));
    if (next.length > 0) groups[g] = next;
    else delete groups[g];
  }
  return { everyone: changed(from.everyone, draft.everyone, stored.everyone), members: changed(from.members, draft.members, stored.members), groups };
}

// What to send for a draft, or null when it's as stored. Everyone's and
// Members' go together, as one says what the other has.
export function changeOf(stored: SetsDraft, draft: SetsDraft): PermissionsUpdate | null {
  const members = membersHave(draft);
  const groups: NonNullable<PermissionsUpdate["groups"]> = {};
  for (const g of new Set([...Object.keys(stored.groups), ...Object.keys(draft.groups)])) {
    const now = Object.hasOwn(draft.groups, g) ? draft.groups[g] : null;
    if (!same(Object.hasOwn(stored.groups, g) ? stored.groups[g] : null, now)) groups[g] = now;
  }
  const sets = !same(stored.everyone, draft.everyone) || !same(membersHave(stored), members);
  if (!sets && Object.keys(groups).length === 0) return null;
  return { ...(sets ? { everyone: draft.everyone, members } : {}), ...(Object.keys(groups).length > 0 ? { groups } : {}) };
}

export const permissionList = (set: readonly Permission[]): string => set.map((p) => PERMISSION_WORDS[p].label).join(", ");
