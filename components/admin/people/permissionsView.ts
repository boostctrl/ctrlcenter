import { PERMISSIONS, changed, inOrder, type Permission, type PermissionsUpdate, type SetChange } from "@/lib/schema/permissions";
import { DEFAULT_MEMBERS, PERMISSION_LABELS, defaultEveryone, ownSet, type ResolvedSets } from "@/lib/permissions";

// What people see (#1183), as the Accounts & groups page draws and changes
// it. Plain functions over the sets GET /api/accounts answers, tested
// without a browser.

// A line each, beside its ticks. The pages' say what stays: a card on a
// board has a Who sees it of its own, but for the Media page's cards.
export const PERMISSION_HINTS: Record<Permission, string> = {
  counts: "On a service’s tile, a sensors card or an app’s card",
  calendarPage: "The page, not the cards on boards",
  readingPage: "The page, not the cards on boards",
  fullArticles: "Fetched when a story is opened",
  mediaPage: "Its cards and releases too",
  playing: "Titles, never who’s watching",
  health: "Problems reported, amber tiles",
};

// Everyone's, Members' and each group's as it's stored. `members` is all
// they have to begin with, and then what's ticked in their own column:
// `membersHave` is what they'd see.
export type SetsDraft = ResolvedSets;

export const membersHave = (d: SetsDraft): Permission[] => inOrder([...d.everyone, ...d.members]);

const ticked = (set: readonly Permission[], p: Permission, on: boolean) => changed(set, on ? { give: [p] } : { take: [p] });

// Members have whatever everyone has, for as long as everyone does.
// Unticking it takes it from visitors alone: what members had stays theirs,
// to untick in its own column, and what they only had with everyone goes.
export const withEveryone = (d: SetsDraft, p: Permission, on: boolean): SetsDraft => ({ ...d, everyone: ticked(d.everyone, p, on) });
export const withMembers = (d: SetsDraft, p: Permission, on: boolean): SetsDraft => (d.everyone.includes(p) ? d : { ...d, members: ticked(d.members, p, on) });

// What a group can add: what Members don't have.
export const toGive = (d: SetsDraft): Permission[] => PERMISSIONS.filter((p) => !membersHave(d).includes(p));
const setOf = (d: SetsDraft, group: string): Permission[] => ownSet(Object.hasOwn(d.groups, group) ? d.groups[group] : undefined);
export const groupAdds = (d: SetsDraft, group: string): Permission[] => {
  const adds = toGive(d);
  return setOf(d, group).filter((p) => adds.includes(p));
};
export function withGroup(d: SetsDraft, group: string, p: Permission, on: boolean): SetsDraft {
  const next = ticked(setOf(d, group), p, on);
  const groups = { ...d.groups };
  if (next.length > 0) groups[group] = next;
  else delete groups[group];
  return { ...d, groups };
}

// Everyone's and Members' as they were before anyone chose, each group's as
// it is.
export const withDefaults = (d: SetsDraft): SetsDraft => {
  const everyone = defaultEveryone("members");
  return { ...d, everyone, members: inOrder([...everyone, ...DEFAULT_MEMBERS]) };
};
export const isDefault = (d: SetsDraft): boolean => {
  const as = withDefaults(d);
  return changeOf(as, d) === null;
};

// Whose What's playing or Health does nothing, as they add to a tile that
// only those with its counts get: "everyone", "members", or a group's name.
export function withoutCounts(d: SetsDraft): string[] {
  const idle = (set: readonly Permission[]) => !set.includes("counts") && (set.includes("playing") || set.includes("health"));
  const members = membersHave(d);
  if (idle(d.everyone)) return ["everyone"];
  if (idle(members)) return ["members"];
  return Object.keys(d.groups).filter((g) => idle([...members, ...setOf(d, g)]));
}
// What a set comes to, for the same reason; and an article is opened from the
// Reading page, so it's nothing without that.
export const comesTo = (set: readonly Permission[]): Permission[] =>
  set.filter((p) => (p === "playing" || p === "health" ? set.includes("counts") : p !== "fullArticles" || set.includes("readingPage")));

const diff = (was: readonly Permission[], now: readonly Permission[]): SetChange | null => {
  const give = now.filter((p) => !was.includes(p));
  const take = was.filter((p) => !now.includes(p));
  return give.length + take.length === 0 ? null : { ...(give.length > 0 ? { give } : {}), ...(take.length > 0 ? { take } : {}) };
};

// What to send for a draft, or null when it's as stored.
export function changeOf(stored: SetsDraft, draft: SetsDraft): PermissionsUpdate | null {
  const everyone = diff(stored.everyone, draft.everyone);
  const members = diff(stored.members, draft.members);
  const groups: Record<string, SetChange> = {};
  for (const g of new Set([...Object.keys(stored.groups), ...Object.keys(draft.groups)])) {
    const c = diff(setOf(stored, g), setOf(draft, g));
    if (c) groups[g] = c;
  }
  const inGroups = Object.keys(groups).length > 0;
  if (!everyone && !members && !inGroups) return null;
  return { ...(everyone ? { everyone } : {}), ...(members ? { members } : {}), ...(inGroups ? { groups } : {}) };
}

// Changes made to the sets as they stand now, one permission at a time, as the
// server makes them. A group renamed or removed under Groups isn't asked for
// by a name that's gone.
export function withChange(stored: SetsDraft, change: PermissionsUpdate | null, known: readonly string[]): SetsDraft {
  const { everyone = {}, members = {}, groups: byGroup = {} } = change ?? {};
  const groups = { ...stored.groups };
  for (const [g, c] of Object.entries(byGroup)) {
    if (!known.includes(g)) continue;
    const next = changed(setOf(stored, g), c);
    if (next.length > 0) groups[g] = next;
    else delete groups[g];
  }
  return { everyone: changed(stored.everyone, everyone), members: changed(stored.members, members), groups };
}

// A draft's changes, so: what another admin ticked or unticked since stays as
// they left it. `from`: the sets the draft was made to.
export type SetsEdit = { from: SetsDraft; draft: SetsDraft };
export const rebased = ({ from, draft }: SetsEdit, stored: SetsDraft, known: readonly string[]): SetsDraft => withChange(stored, changeOf(from, draft), known);

export const permissionList = (set: readonly Permission[]): string => set.map((p) => PERMISSION_LABELS[p]).join(", ");
// What a group's members see that others don't, for its row under Groups and
// before it goes.
export const alsoSees = (d: SetsDraft, group: string): string | null => permissionList(groupAdds(d, group)) || null;
