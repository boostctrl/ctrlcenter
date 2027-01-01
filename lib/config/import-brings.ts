// What an import would bring back of who gets in and what they may do: the
// accounts the file has and the site doesn't, what people see changed with its
// permissions or with who each board, card, app and bookmark is for, actions
// on a service turned on, and what guards something here turned off. Said
// before it's done, and in the security log after it. Pure.
import { isDeepStrictEqual } from "node:util";
import { accountNames, accountsOf } from "../accounts";
import { withGroups } from "../account-groups";
import { andList } from "../format";
import { changeInWords, keepMediaWho, setMediaWho, setsOf, ownSet } from "../permissions";
import { WEBHOOK_SERVICES, type AuthConfig, type Config, type Settings, type User } from "../schema";
import type { Permission } from "../schema/permissions";
import { integrationLabels, SERVICE_LABELS } from "../services/ids";
import { mergeImportedAccounts, restoreImportSecrets } from "./redact";
import { fewerSeen, moreSeen, newlySeen, type MoreSeen } from "./more-seen";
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

// What each account that comes back can do, for one and for several.
const COMES = {
  ready: ["It can sign in with the password it had", "Each can sign in with the password it had"],
  link: ["It has no password, and signs in with its passkey or provider", "None has a password, and each signs in with its passkey or provider"],
  bare: ["It has no password until you give it one", "None has a password until you give it one"],
  off: ["It's disabled until you enable it", "Each is disabled until you enable it"],
} as const;

export type Brings = {
  // Accounts that are added, by name, and how each comes: with the password it
  // had, with a passkey or a provider alone, with no way in, or disabled.
  accounts: { name: string; admin: boolean; as: keyof typeof COMES }[];
  // "everyone got Health; members lost Reading page", or "".
  permissions: string;
  // The services whose actions are turned on, by name.
  actions: string[];
  // What's here now and more people would see, by its kind and who they are.
  wider: MoreSeen[];
  // And what fewer would, as when a slip in the file closes the home board.
  narrower: MoreSeen[];
  // What comes with the file, for more than the admins.
  fresh: MoreSeen[];
  // The ways in besides a password, and for programs, and what of each changes.
  ways: string[];
  // What looked after something here, and wouldn't any more.
  unguarded: string[];
};

const provider = (o: Settings["signIn"]["oidc"]) => o.enabled && o.issuer.trim() !== "" && o.clientId.trim() !== "";

// How people sign in is the file's too, whether other programs may read the
// site or post to it, and whether search engines are asked to leave it out. A
// way in that isn't set up lets nobody in, on or off.
function waysIn(now: Config, then: Config): string[] {
  const [was, is] = [now.settings, then.settings];
  const way = <T extends { createAccounts: boolean }>(name: string, a: T, b: T, works: (w: T) => boolean): string[] => {
    const [did, does] = [works(a), works(b)];
    if ((!did && !does) || isDeepStrictEqual(a, b)) return [];
    return [`signing in through ${name} ${does ? (did ? "is set up differently" : "is turned on") : "is turned off"}${does && b.createAccounts ? ", and makes an account for anyone new" : ""}`];
  };
  const posts = ({ settings: { webhooks }, integrations }: Config) => {
    const labels = integrationLabels(integrations);
    return new Map(webhooks.enabled ? [...WEBHOOK_SERVICES.filter((s) => webhooks[s].enabled && webhooks[s].token).map((s) => [s, SERVICE_LABELS[s]] as const), ...integrations.filter((i) => i.webhook?.enabled).map((i) => [`i ${i.id}`, labels[i.id]] as const)] : []);
  };
  const [posted, post] = [posts(now), posts(then)];
  const more = [...new Set([...post].flatMap(([id, name]) => (posted.has(id) ? [] : [name])))];
  return [
    ...way((provider(is.signIn.oidc) ? is : was).signIn.oidc.label || "a provider", was.signIn.oidc, is.signIn.oidc, provider),
    ...way("the reverse proxy", was.signIn.forwardAuth, is.signIn.forwardAuth, (f) => f.enabled && f.proxies.length > 0),
    ...(was.mcp.enabled === is.mcp.enabled ? [] : [`the MCP endpoint is turned ${is.mcp.enabled ? "on" : "off"}`]),
    ...(more.length > 0 ? [`inbound webhooks are turned on for ${few(more)}`] : []),
    ...(was.hideFromSearchEngines && !is.hideFromSearchEngines ? ["search engines aren't asked to leave the site out any more"] : []),
  ];
}

// A service here whose certificate isn't checked any more, and a button that no
// longer asks before it runs.
function unguarded(now: Config, then: Config, labels: Record<string, string>): string[] {
  const off = <T extends { id: string }>(was: readonly T[], is: readonly T[], on: (x: T) => boolean) => is.filter((x) => !on(x) && was.some((o) => o.id === x.id && on(o)));
  const open = off(now.integrations, then.integrations, (i) => !i.allowInsecureTls).map((i) => labels[i.id]);
  const buttons = off(now.settings.webhooks.buttons, then.settings.webhooks.buttons, (b) => b.confirm).map((b) => b.name || b.id);
  return [
    ...(open.length > 0 ? [`certificates aren't checked any more for ${few(open)}`] : []),
    ...(buttons.length > 0 ? [`${buttons.length === 1 ? "a button runs" : "buttons run"} without asking first: ${few(buttons)}`] : []),
  ];
}

// A passkey is for the address it was made at.
const comesAs = (u: User, { signIn }: Settings, host?: string) => (!u.enabled ? "off" : u.passwordHash !== "" ? "ready" : u.passkeys.some((p) => p.rpId === host) || (u.provider && provider(signIn.oidc)) ? "link" : "bare");

// `host`: the address this is asked at, which a passkey has to be for.
export function importBrings(file: Config, now: Config, host?: string): Brings {
  const then = structuredClone(file);
  withImportedAuth(then, now.auth);
  // As it's stored: one exported without its secrets has no feeds' addresses,
  // and a card without one shows nothing.
  const { integrations, widgets, settings } = restoreImportSecrets(then, now);
  Object.assign(then, { integrations, widgets, settings });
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
    // The admins first, as a long list is cut short.
    accounts: [...users].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin")).filter((u) => !have.has(u.id)).map((u) => ({ name: names.get(u.id)!, admin: u.role === "admin", as: comesAs(u, settings, host) })),
    permissions: changeInWords({
      everyone: change(had.everyone, gets.everyone),
      members: change(had.members, gets.members),
      groups: Object.fromEntries(groups.map((g) => [g, change(setOf(had, g), setOf(gets, g))])),
    }),
    actions: then.integrations.filter((i) => i.allowActions && !on(i)).map((i) => labels[i.id]),
    wider: moreSeen(now, then, Date.now(), true),
    narrower: fewerSeen(now, then),
    fresh: newlySeen(now, then),
    ways: waysIn(now, then),
    unguarded: unguarded(now, then, labels),
  };
}

const MOST = 10;
const few = (names: string[]): string => (names.length > MOST + 1 ? `${names.slice(0, MOST).join(", ")} and ${names.length - MOST} more` : andList(names));

// "boards: Server room (everyone); Attic (all members)", for each kind.
const seen = (wider: MoreSeen[]): string[] =>
  [...new Set(wider.map((w) => w.what))].map((what) => `${what.toLowerCase()}: ${wider.filter((w) => w.what === what).map((w) => `${few(w.names)} (${w.for})`).join("; ")}`);

const sentence = (s: string): string => `${s[0].toUpperCase()}${s.slice(1)}.`;

// Each as a sentence, for the question before the import.
export function bringsWords({ accounts, permissions, actions, wider, narrower, fresh, ways, unguarded }: Brings): string[] {
  const named = (list: Brings["accounts"]) => few(list.map((a) => (a.admin ? `${a.name} (an admin)` : a.name)));
  return [
    ...(["ready", "link", "bare", "off"] as const).flatMap((as) => {
      const list = accounts.filter((a) => a.as === as);
      if (list.length === 0) return [];
      return [list.length === 1 ? `An account comes back: ${named(list)}. ${COMES[as][0]}.` : `${list.length} accounts come back: ${named(list)}. ${COMES[as][1]}.`];
    }),
    ...ways.map(sentence),
    ...(permissions ? [`Permissions change: ${permissions}.`] : []),
    ...seen(wider).map((s) => `More people would see ${s}.`),
    ...seen(narrower).map((s) => `Fewer people would see ${s}.`),
    ...seen(fresh).map((s) => `New ${s}.`),
    ...(actions.length > 0 ? [`Actions are turned on for ${few(actions)}.`] : []),
    ...unguarded.map(sentence),
  ];
}

// And in a line, for the security log.
export function bringsLine({ accounts, permissions, actions, wider, narrower, fresh, ways, unguarded }: Brings): string {
  return [
    ...(accounts.length > 0 ? [`added ${few(accounts.map((a) => (a.admin ? `${a.name} (admin)` : a.name)))}`] : []),
    ...ways,
    ...(permissions ? [permissions] : []),
    ...seen(wider).map((s) => `more people see ${s}`),
    ...seen(narrower).map((s) => `fewer people see ${s}`),
    ...seen(fresh).map((s) => `new ${s}`),
    ...(actions.length > 0 ? [`actions turned on for ${few(actions)}`] : []),
    ...unguarded,
  ].join("; ");
}
