// What an import would bring back of who gets in and what they may do: the
// accounts the file has and the site doesn't, what people see changed with its
// permissions or with who each board, card, app and bookmark is for, and
// actions on a service turned on. Said before it's done, and
// in the security log after it. Pure.
import { accountNames, accountsOf } from "../accounts";
import { withGroups } from "../account-groups";
import { andList } from "../format";
import { changeInWords, keepMediaWho, setMediaWho, setsOf, ownSet } from "../permissions";
import type { AuthConfig, Config } from "../schema";
import type { Permission } from "../schema/permissions";
import { integrationLabels } from "../services/ids";
import { mergeImportedAccounts } from "./redact";
import { moreSeen, type MoreSeen } from "./more-seen";
import { samePlace } from "./same-place";

// The file's `config`, with who gets in as it is after the import: the site's
// own accounts stay (the admin's credential among them), and the file may add
// accounts it lacks (#423), and groups (#505). The permission sets (#1183) are
// part of who sees what, which an import replaces, with none where the file
// says each is its default; a file from before them has only the Media page's.
export function withImportedAuth(config: Config, now: AuthConfig): void {
  const sets = config.auth.permissions;
  config.auth = {
    ...now,
    users: mergeImportedAccounts(now, config.auth.users),
    groups: withGroups(now.groups, config.auth.groups),
    permissions: sets ? (Object.keys(sets).length > 0 ? sets : undefined) : now.permissions,
  };
  if (sets) keepMediaWho(config);
  else setMediaWho(config, config.settings.media.who);
}

export type Brings = {
  // Accounts that are added, by name: those that can sign in with the password
  // they had, and those an admin has to give one.
  accounts: { name: string; admin: boolean; signsIn: boolean }[];
  // "everyone got Health; members lost Reading page", or "".
  permissions: string;
  // The services whose actions are turned on, by name.
  actions: string[];
  // What's here now and more people would see, by its kind and who they are.
  wider: MoreSeen[];
};

export function importBrings(file: Config, now: Config): Brings {
  const then = structuredClone(file);
  withImportedAuth(then, now.auth);
  const have = new Set(accountsOf(now.auth).map((u) => u.id));
  const users = accountsOf(then.auth);
  const names = accountNames(users);
  const [had, gets] = [setsOf(now), setsOf(then)];
  const change = (was: readonly Permission[], is: readonly Permission[]) => ({ give: is.filter((p) => !was.includes(p)), take: was.filter((p) => !is.includes(p)) });
  const groups = [...new Set([...Object.keys(had.groups), ...Object.keys(gets.groups)])];
  const setOf = (sets: typeof had, g: string) => ownSet(Object.hasOwn(sets.groups, g) ? sets.groups[g] : undefined);
  // On now, for the service that's there now.
  const on = (i: Config["integrations"][number]) => now.integrations.some((o) => o.id === i.id && o.allowActions && samePlace(i, o, (v) => v === ""));
  const labels = integrationLabels(then.integrations);
  return {
    accounts: users.filter((u) => !have.has(u.id)).map((u) => ({ name: names.get(u.id)!, admin: u.role === "admin", signsIn: u.enabled && u.passwordHash !== "" })),
    permissions: changeInWords({
      everyone: change(had.everyone, gets.everyone),
      members: change(had.members, gets.members),
      groups: Object.fromEntries(groups.map((g) => [g, change(setOf(had, g), setOf(gets, g))])),
    }),
    actions: then.integrations.filter((i) => i.allowActions && !on(i)).map((i) => labels[i.id]),
    wider: moreSeen(now, then, Date.now(), true),
  };
}

const MOST = 10;
const few = (names: string[]): string => (names.length > MOST + 1 ? `${names.slice(0, MOST).join(", ")} and ${names.length - MOST} more` : andList(names));

// "boards: Server room (everyone); Attic (all members)", for each kind.
const seen = (wider: MoreSeen[]): string[] =>
  [...new Set(wider.map((w) => w.what))].map((what) => `${what.toLowerCase()}: ${wider.filter((w) => w.what === what).map((w) => `${few(w.names)} (${w.for})`).join("; ")}`);

// Each as a sentence, for the question before the import.
export function bringsWords({ accounts, permissions, actions, wider }: Brings): string[] {
  const named = (list: Brings["accounts"]) => few(list.map((a) => (a.admin ? `${a.name} (an admin)` : a.name)));
  const some = (signsIn: boolean, rest: (one: boolean) => string) => {
    const list = accounts.filter((a) => a.signsIn === signsIn);
    return list.length === 0 ? [] : [`${list.length === 1 ? "An account comes" : `${list.length} accounts come`} back: ${named(list)}. ${rest(list.length === 1)}`];
  };
  return [
    ...some(true, (one) => `${one ? "It" : "Each"} can sign in with the password it had.`),
    ...some(false, (one) => `${one ? "It" : "Each"} can't sign in until you give it a password.`),
    ...(permissions ? [`Permissions change: ${permissions}.`] : []),
    ...seen(wider).map((s) => `More people would see ${s}.`),
    ...(actions.length > 0 ? [`Actions are turned on for ${few(actions)}.`] : []),
  ];
}

// And in a line, for the security log.
export function bringsLine({ accounts, permissions, actions, wider }: Brings): string {
  return [
    ...(accounts.length > 0 ? [`added ${few(accounts.map((a) => (a.admin ? `${a.name} (admin)` : a.name)))}`] : []),
    ...(permissions ? [permissions] : []),
    ...seen(wider).map((s) => `more people see ${s}`),
    ...(actions.length > 0 ? [`actions turned on for ${few(actions)}`] : []),
  ].join("; ");
}
