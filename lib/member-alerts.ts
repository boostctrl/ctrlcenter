// What each person is told (#635): an app they follow, and can see, going
// down or coming back. Warnings stay with the admin's channels. The poller
// hands over each round's transitions; the pure part below picks who gets
// what, and notifyMembers adds it to their feeds.
import { downtimeWords, type AlertEvent } from "./alerts";
import { accountsOf } from "./accounts";
import { canSee, type Viewing, type Visible } from "./visibility";
import { readMemberNotifications, type FeedEntry, type MemberNotifications } from "./member-notifications";
import { tellMembers, type MemberSite } from "./member-email";
import { log, errorReason } from "./log";
import { outageForHousehold } from "./status";
import type { AuthConfig } from "./schema/auth";

export type FollowedApp = Visible & { id: string; name: string };

// The accounts that can be told anything: every one that can sign in.
export function notifiedAccounts(auth: AuthConfig): (Viewing & { id: string })[] {
  return accountsOf(auth)
    .filter((u) => u.enabled)
    .map((u) => ({ id: u.id, account: { id: u.id, groups: u.groups }, isAdmin: u.role === "admin" }));
}

let seq = 0;
const entryId = (at: number) => `${at.toString(36)}-${(++seq).toString(36)}`;

// An app's down or recovery, as a feed says it: why in full to an admin, and
// to anyone else in the words the pages have for them (#1183).
export function appEntry(event: AlertEvent, app: { id: string; name: string }, at: number, isAdmin: boolean): FeedEntry | null {
  if (event.type === "down") {
    const { reason } = isAdmin ? event : outageForHousehold({ reason: event.reason });
    return { id: entryId(at), at, kind: "down", title: `${app.name} is down`, ...(reason ? { detail: reason } : {}), app: app.id };
  }
  if (event.type !== "up") return null;
  return {
    id: entryId(at),
    at,
    kind: "up",
    title: `${app.name} is back up`,
    ...(event.downtime !== undefined ? { detail: `Down for about ${downtimeWords(event.downtime)}` } : {}),
    app: app.id,
  };
}

// A feed as its account reads it: an entry from before 3.10, or from while
// they were an admin, has the reason in full.
export const feedFor = (feed: readonly FeedEntry[], isAdmin: boolean): FeedEntry[] =>
  feed.map((e) => {
    if (isAdmin || e.kind !== "down" || e.detail === undefined) return e;
    const { detail, ...rest } = e;
    const { reason } = outageForHousehold({ reason: detail });
    return reason ? { ...rest, detail: reason } : rest;
  });

// Who is told of which transitions: each account that follows the app and
// can see it now.
export function appFeeds(
  events: readonly AlertEvent[],
  apps: readonly FollowedApp[],
  accounts: readonly (Viewing & { id: string })[],
  choices: ReadonlyMap<string, Pick<MemberNotifications, "apps">>,
  at: number
): Map<string, FeedEntry[]> {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const out = new Map<string, FeedEntry[]>();
  for (const account of accounts) {
    const follows = new Set(choices.get(account.id)?.apps ?? []);
    if (follows.size === 0) continue;
    const add: FeedEntry[] = [];
    for (const event of events) {
      const app = byId.get(event.id);
      if (!app || !follows.has(app.id) || !canSee(app, account)) continue;
      const entry = appEntry(event, app, at, account.isAdmin);
      if (entry) add.push(entry);
    }
    if (add.length > 0) out.set(account.id, add);
  }
  return out;
}

// Tell those who follow the apps of a round's transitions: in their feeds,
// and by email for whoever has it on. Best-effort: none of it stops the
// poller.
export async function notifyMembers(
  events: readonly AlertEvent[],
  apps: readonly FollowedApp[],
  auth: AuthConfig,
  site: MemberSite,
  at = Date.now()
): Promise<void> {
  if (events.length === 0) return;
  try {
    const accounts = notifiedAccounts(auth);
    const choices = new Map(await Promise.all(accounts.map(async (a) => [a.id, await readMemberNotifications(a.id)] as const)));
    await tellMembers(appFeeds(events, apps, accounts, choices, at), site, at);
  } catch (e) {
    log.warn("members' notifications failed", { reason: errorReason(e) });
  }
}
