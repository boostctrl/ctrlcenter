// Who sees what kind of thing (#1183). Everyone (a signed-out visitor),
// Members (anyone signed in) and Admins each have a permission set, and they
// nest: a member has what a visitor has and more, an admin has everything. A
// group of accounts can have a set too, which adds to Members'. An admin
// chooses what's in every set but their own, from the permissions that are
// safe to share (lib/schema/permissions.ts).
//
// Who gets an item (a board, an app, a tile) is still the item's own
// setting (lib/visibility.ts). The set says what they see on it, and which
// pages they can open. This is the one place that works a viewer's out.
import type { Config } from "./schema";
import { PERMISSIONS, changed, inOrder, type GroupSet, type Permission, type PermissionsUpdate, type PermissionSets, type SetChange } from "./schema/permissions";
import { whoOf, type Viewing, type Who } from "./visibility";

export type { Permission };

export const PERMISSION_LABELS: Record<Permission, string> = {
  counts: "Counts and states",
  calendarPage: "Calendar page",
  readingPage: "Reading page",
  // Whether opening a story can send the server to its site for the article
  // (#1437), on a feed card set to do that.
  fullArticles: "Full articles",
  mediaPage: "Media page",
  playing: "What’s playing",
  // Not "Problems": some tiles, such as Proxmox's, count theirs among their
  // counts, for anyone who has those.
  health: "Health",
};

// What someone looking may see: who they are, for an item's own audience,
// and what their set gives.
export type Access = { who: Who; can: ReadonlySet<Permission> };

type Source = { auth: Pick<Config["auth"], "permissions">; settings: { media: Pick<Config["settings"]["media"], "who"> } };

// What each saw before there were sets, and sees until an admin changes
// theirs. The Media page had a setting of its own for who opens it. Full
// articles came later, for members: nothing is fetched until a feed card is
// set to.
export const defaultEveryone = (media: "members" | "everyone"): Permission[] =>
  inOrder(["counts", "calendarPage", "readingPage", ...(media === "everyone" ? ["mediaPage"] : [])]);
export const DEFAULT_MEMBERS: readonly Permission[] = ["fullArticles", "mediaPage", "playing", "health"];

// The sets as they stand: Everyone's, and all that Members have.
export type ResolvedSets = Required<PermissionSets>;
export function setsOf({ auth, settings }: Source): ResolvedSets {
  const sets = auth.permissions ?? {};
  const everyone = sets.everyone ?? defaultEveryone(settings.media.who);
  return { everyone, members: inOrder([...everyone, ...(sets.members ?? DEFAULT_MEMBERS)]), groups: sets.groups ?? {} };
}

// What a group's set adds of its own. One given Everyone's or Members' by
// name has nothing they don't have already.
export const ownSet = (set: GroupSet | undefined): Permission[] => (Array.isArray(set) ? set : []);

// Who has one, at the widest: everyone, members, some of the groups, or the
// admins alone. For the admin's pages to say who gets what needs it.
export type Reach = "everyone" | "members" | "groups" | "admins";
export const reachOf = ({ everyone, members, groups }: ResolvedSets, p: Permission): Reach =>
  everyone.includes(p) ? "everyone" : members.includes(p) ? "members" : Object.values(groups).some((g) => ownSet(g).includes(p)) ? "groups" : "admins";

// Who gets what's set to `to` and takes a permission to see: the fewer of
// the two.
const NARROWEST: readonly Reach[] = ["admins", "groups", "members", "everyone"];
export const fewer = (to: Reach, has: Reach): Reach => NARROWEST[Math.min(NARROWEST.indexOf(to), NARROWEST.indexOf(has))];

const ALL: ReadonlySet<Permission> = new Set(PERMISSIONS);
export const ADMIN_ACCESS: Access = { who: "admin", can: ALL };

export function accessOf(source: Source, viewer: Viewing | null): Access {
  const who = whoOf(viewer);
  if (who === "admin") return ADMIN_ACCESS;
  const { everyone, members, groups } = setsOf(source);
  if (viewer === null) return { who, can: new Set(everyone) };
  // Someone in several groups has all that any of them gives.
  const theirs = viewer.account.groups.flatMap((g) => ownSet(Object.hasOwn(groups, g) ? groups[g] : undefined));
  return { who, can: new Set([...members, ...theirs]) };
}

// All that signing in could give a visitor, as a member of whichever group:
// whether to offer it.
export function signedInAccess(source: Source): Access {
  const { members, groups } = setsOf(source);
  return { who: "member", can: new Set([...members, ...Object.values(groups).flatMap(ownSet)]) };
}

// Everyone but an admin, signed in and not, with the most either is given.
export const othersOf = ({ everyone, members, groups }: ResolvedSets): Access[] => [
  { who: "member", can: new Set([...members, ...Object.values(groups).flatMap(ownSet)]) },
  { who: "visitor", can: new Set(everyone) },
];

// `settings.media.who` says whether Everyone's set has the Media page, for
// 3.9, which has no sets and reads that. Kept so on every read and write; a
// file whose set is still the default goes by the setting instead.
export function keepMediaWho(config: { auth: Pick<Config["auth"], "permissions">; settings: Pick<Config["settings"], "media"> }): void {
  const everyone = config.auth.permissions?.everyone;
  if (!everyone) return;
  const who = everyone.includes("mediaPage") ? "everyone" : "members";
  if (config.settings.media.who !== who) config.settings.media = { ...config.settings.media, who };
}

// The Media page's own switch for who opens it, as a change to the sets.
export function setMediaWho(config: Pick<Config, "auth" | "settings">, who: "members" | "everyone"): void {
  config.settings.media = { ...config.settings.media, who };
  const sets = config.auth.permissions;
  if (!sets) return;
  const next = { ...sets };
  if (sets.everyone) next.everyone = inOrder([...sets.everyone.filter((p) => p !== "mediaPage"), ...(who === "everyone" ? ["mediaPage"] : [])]);
  // "Members" there has always meant members do.
  if (sets.members) next.members = inOrder([...sets.members, "mediaPage"]);
  config.auth = { ...config.auth, permissions: next };
}

// The same change to the sets as an admin's page holds them.
export function withMediaWho(sets: ResolvedSets, who: "members" | "everyone"): ResolvedSets {
  if (sets.everyone.includes("mediaPage") === (who === "everyone")) return sets;
  return {
    ...sets,
    everyone: changed(sets.everyone, who === "everyone" ? { give: ["mediaPage"] } : { take: ["mediaPage"] }),
    members: changed(sets.members, { give: ["mediaPage"] }),
  };
}

// An admin's change to the sets as they stand. Members' is written with
// Everyone's: what everyone loses, members had too, and keep. A group left
// with nothing has no set.
export function changeSets(config: Pick<Config, "auth" | "settings">, { everyone, members, groups = {} }: PermissionsUpdate): void {
  const now = setsOf(config);
  const next: PermissionSets = { ...config.auth.permissions };
  if (everyone) next.everyone = changed(now.everyone, everyone);
  if (everyone || members) next.members = changed(now.members, members ?? {});
  const sets = { ...now.groups };
  for (const [g, c] of Object.entries(groups)) {
    const set = changed(ownSet(Object.hasOwn(sets, g) ? sets[g] : undefined), c);
    if (set.length > 0) sets[g] = set;
    else delete sets[g];
  }
  if (Object.keys(sets).length > 0) next.groups = sets;
  else delete next.groups;
  config.auth = { ...config.auth, permissions: next };
  keepMediaWho(config);
}

// What a change did, for the security log: "everyone got Health and lost
// Reading page; the group ops lost What's playing".
export function changeInWords({ everyone, members, groups = {} }: PermissionsUpdate): string {
  const list = (set: readonly Permission[] = []) => set.map((p) => PERMISSION_LABELS[p]).join(", ");
  const one = (who: string, c: SetChange | undefined) => {
    const did = [c?.give?.length ? `got ${list(c.give)}` : null, c?.take?.length ? `lost ${list(c.take)}` : null].filter(Boolean);
    return did.length > 0 ? [`${who} ${did.join(" and ")}`] : [];
  };
  return [...one("everyone", everyone), ...one("members", members), ...Object.entries(groups).flatMap(([g, c]) => one(`the group ${g}`, c))].join("; ");
}
