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
import { PERMISSIONS, inOrder, type GroupSet, type Permission, type PermissionsUpdate, type PermissionSets } from "./schema/permissions";
import { whoOf, type Viewing, type Who } from "./visibility";

export type { Permission };

// What someone looking may see: who they are, for an item's own audience,
// and what their set gives.
export type Access = { who: Who; can: ReadonlySet<Permission> };

type Source = { auth: Pick<Config["auth"], "permissions">; settings: { media: Pick<Config["settings"]["media"], "who"> } };

// What each saw before there were sets, and sees until an admin changes
// theirs. The Media page had a setting of its own for who opens it.
export const defaultEveryone = (media: "members" | "everyone"): Permission[] =>
  inOrder(["counts", "calendarPage", "readingPage", ...(media === "everyone" ? ["mediaPage"] : [])]);
export const DEFAULT_MEMBERS: readonly Permission[] = ["mediaPage", "playing", "health"];

// The sets as they stand: Everyone's, and all that Members have.
export type ResolvedSets = Required<PermissionSets>;
export function setsOf({ auth, settings }: Source): ResolvedSets {
  const sets = auth.permissions ?? {};
  const everyone = sets.everyone ?? defaultEveryone(settings.media.who);
  return { everyone, members: inOrder([...everyone, ...(sets.members ?? DEFAULT_MEMBERS)]), groups: sets.groups ?? {} };
}

const ALL: ReadonlySet<Permission> = new Set(PERMISSIONS);
export const ADMIN_ACCESS: Access = { who: "admin", can: ALL };

export function accessOf(source: Source, viewer: Viewing | null): Access {
  const who = whoOf(viewer);
  if (who === "admin") return ADMIN_ACCESS;
  const { everyone, members, groups } = setsOf(source);
  if (viewer === null) return { who, can: new Set(everyone) };
  // Someone in several groups has all that any of them gives. A group with
  // Everyone's set or Members' has nothing they don't have already.
  const theirs = viewer.account.groups.flatMap((g) => {
    const set = Object.hasOwn(groups, g) ? groups[g] : [];
    return typeof set === "string" ? [] : set;
  });
  return { who, can: new Set([...members, ...theirs]) };
}

// Anyone signed in, in no group: whether signing in would show a visitor
// something.
export const memberAccess = (source: Source): Access => accessOf(source, { account: { id: "", groups: [] }, isAdmin: false });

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

// An admin's change to the sets: each one sent replaces what was there.
export function changeSets(config: Pick<Config, "auth" | "settings">, { everyone, members, groups }: PermissionsUpdate): void {
  const next: PermissionSets = { ...config.auth.permissions };
  if (everyone) next.everyone = everyone;
  if (members) next.members = members;
  if (groups) {
    const kept = Object.entries({ ...next.groups, ...groups }).filter((e): e is [string, GroupSet] => e[1] !== null);
    if (kept.length > 0) next.groups = Object.fromEntries(kept);
    else delete next.groups;
  }
  config.auth = { ...config.auth, permissions: next };
  keepMediaWho(config);
}
