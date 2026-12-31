// The permission sets (#1183), as config.yaml stores them under
// auth.permissions: what a signed-out visitor sees (`everyone`), what anyone
// signed in sees besides (`members`), and what a group of accounts sees
// besides that. Only what's safe to share has a name here: a host, an error
// message, a setting or an action has none, so no file can give one away,
// and the admins' set isn't written down, as it's everything.
//
// Absent, a set is its default, which is what each saw before there were
// sets (lib/permissions.ts). Anything there that can't be read gives
// nothing: a mistake in the file never widens what someone sees.
import { z } from "zod";
import { USER_ID_PATTERN } from "./auth-names";
import { writtenAs } from "./shared";

export const PERMISSIONS = ["counts", "calendarPage", "readingPage", "mediaPage", "playing", "health"] as const;
export type Permission = (typeof PERMISSIONS)[number];

// A group's set by name: no more than Members have, whatever that is.
export const GROUP_SETS = ["everyone", "members"] as const;
export type GroupSet = (typeof GROUP_SETS)[number] | Permission[];

// In the order above, each once, whatever order the file has them in.
export const inOrder = (names: Iterable<unknown>): Permission[] => {
  const has = new Set(names);
  return PERMISSIONS.filter((p) => has.has(p));
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const readSet = (v: unknown): Permission[] => (Array.isArray(v) ? inOrder(v) : []);
const readGroupSet = (v: unknown): GroupSet => (GROUP_SETS.some((s) => s === v) ? (v as GroupSet) : readSet(v));

export type PermissionSets = { everyone?: Permission[]; members?: Permission[]; groups?: Record<string, GroupSet> };

export function readPermissions(v: unknown): PermissionSets {
  // There, and not a section of sets: nobody is given anything by it.
  if (!isRecord(v)) return { everyone: [], members: [] };
  const groups = isRecord(v.groups) ? Object.entries(v.groups).filter(([name]) => USER_ID_PATTERN.test(name)) : [];
  return {
    ...("everyone" in v ? { everyone: readSet(v.everyone) } : {}),
    ...("members" in v ? { members: readSet(v.members) } : {}),
    ...(groups.length > 0 ? { groups: Object.fromEntries(groups.map(([name, set]) => [name, readGroupSet(set)])) } : {}),
  };
}

const writtenSet = z.array(z.enum(PERMISSIONS));
export const permissionsSchema = z
  .unknown()
  .transform((v): PermissionSets | undefined => (v === undefined ? undefined : readPermissions(v)))
  .register(writtenAs, {
    as: z.object({
      everyone: writtenSet.optional(),
      members: writtenSet.optional(),
      groups: z.record(z.string().regex(USER_ID_PATTERN), z.union([z.enum(GROUP_SETS), writtenSet])).optional(),
    }),
  })
  .optional();

// One that 3.10.0 was written with and came out without (#1437). A file has it
// only from a build of that week, and nothing in it is a mistake.
const NOT_YET = "fullArticles";

// What the read above leaves out, for the Overview to name (#885). `at`: a
// set by a name it doesn't know, which a save keeps in the file by its path.
type Unread = { what: string; why: string; at?: string[] };
export function unreadPermissions(v: unknown): Unread[] {
  const at = "auth.permissions";
  if (v === undefined) return [];
  if (!isRecord(v)) return [{ what: at, why: "it isn't a section of permission sets" }];
  const out: Unread[] = [];
  const list = (what: string, set: unknown) => {
    if (!Array.isArray(set)) return void out.push({ what, why: "it isn't a list" });
    set.forEach((p, i) => {
      if (p !== NOT_YET && !PERMISSIONS.some((known) => known === p)) out.push({ what: `${what}, item ${i + 1}`, why: "there's no permission by that name" });
    });
  };
  for (const [key, set] of Object.entries(v)) {
    if (key === "everyone" || key === "members") list(`${at}.${key}`, set);
    else if (key !== "groups") out.push({ what: `${at}.${key}`, why: "a set is for everyone, members or groups", at: ["auth", "permissions", key] });
  }
  if (v.groups !== undefined && !isRecord(v.groups)) out.push({ what: `${at}.groups`, why: "it isn't a section of groups", at: ["auth", "permissions", "groups"] });
  for (const [name, set] of Object.entries(isRecord(v.groups) ? v.groups : {})) {
    const what = `${at}.groups.${name}`;
    if (!USER_ID_PATTERN.test(name)) out.push({ what, why: "it isn't a group's name", at: ["auth", "permissions", "groups", name] });
    else if (!GROUP_SETS.some((s) => s === set)) list(what, set);
  }
  return out;
}

// What the admin sends (PATCH /api/permissions): what to give and what to
// take, set by set, so a page opened before another admin's change doesn't
// put back what they took. Strict, so a name that isn't one is refused
// rather than dropped.
const names = z.array(z.enum(PERMISSIONS)).transform(inOrder);
const change = z
  .strictObject({ give: names.optional(), take: names.optional() })
  .refine((c) => (c.give?.length ?? 0) + (c.take?.length ?? 0) > 0, "Say what to give or take");
export type SetChange = z.infer<typeof change>;
export const permissionsUpdateSchema = z.strictObject({
  everyone: change.optional(),
  members: change.optional(),
  groups: z.record(z.string().regex(USER_ID_PATTERN, "Not a group name"), change).optional(),
});
export type PermissionsUpdate = z.infer<typeof permissionsUpdateSchema>;

export const changed = (set: readonly Permission[], { give = [], take = [] }: SetChange): Permission[] =>
  inOrder([...set.filter((p) => !take.includes(p)), ...give]);
