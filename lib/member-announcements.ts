// Maintenance and announcements, for the people who want them (#635): a
// status announcement once it begins, and the site banner when it goes up
// or its words change. Maintenance on an app someone follows always comes
// to them; the rest comes to those who left Maintenance and announcements
// on. Each is told once: the ones told are kept in alert-state.json, so a
// restart doesn't tell them again, and forgotten once they're over.
import { createHash } from "node:crypto";
import { announcementState } from "./status-announcements";
import { loadAlertState, readBook, writeBook } from "./alert-state";
import { readMemberNotifications, type FeedEntry, type MemberNotifications } from "./member-notifications";
import { tellMembers, type MemberSite } from "./member-email";
import { notifiedAccounts, type FollowedApp } from "./member-alerts";
import { canSee, type Viewing } from "./visibility";
import { log, errorReason } from "./log";
import type { AnnouncementConfig, StatusAnnouncement } from "./schema";
import type { AuthConfig } from "./schema/auth";

type Told = { at: number };
const isTold = (v: unknown): v is Told => !!v && typeof v === "object" && typeof (v as Told).at === "number";

// Something up now that someone may be told of, by a key that holds while
// it's up: a status announcement by its id (an edit to fix a typo doesn't
// tell everyone again), the banner by its words.
export type Notice = {
  key: string;
  kind: "maintenance" | "announcement";
  title: string;
  detail?: string;
  until?: number;
  apps: string[];
};

const KIND_WORD: Record<StatusAnnouncement["kind"], string> = { maintenance: "Maintenance", incident: "Incident", info: "Notice" };

export function currentNotices(list: readonly StatusAnnouncement[], banner: AnnouncementConfig, now: number): Notice[] {
  const out: Notice[] = [];
  for (const a of list) {
    if (announcementState(a, now) !== "active") continue;
    const end = Date.parse(a.endsAt);
    const title = a.title.trim();
    out.push({
      key: `status:${a.id}`,
      kind: a.kind === "maintenance" ? "maintenance" : "announcement",
      title: title ? `${KIND_WORD[a.kind]}: ${title}` : KIND_WORD[a.kind],
      ...(a.body.trim() ? { detail: a.body.trim() } : {}),
      ...(Number.isFinite(end) ? { until: end } : {}),
      apps: a.apps,
    });
  }
  const words = banner.message.trim();
  if (banner.enabled && words) {
    out.push({
      key: `banner:${createHash("sha256").update(words).digest("hex").slice(0, 16)}`,
      kind: "announcement",
      title: words,
      apps: [],
    });
  }
  return out;
}

let seq = 0;

// Who is told of which: maintenance on an app they follow and can see, and,
// with Maintenance and announcements on, maintenance for the whole site and
// every announcement.
export function noticeFeeds(
  notices: readonly Notice[],
  apps: readonly FollowedApp[],
  accounts: readonly (Viewing & { id: string })[],
  choices: ReadonlyMap<string, Pick<MemberNotifications, "apps" | "announcements">>,
  at: number
): Map<string, FeedEntry[]> {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const out = new Map<string, FeedEntry[]>();
  for (const account of accounts) {
    const c = choices.get(account.id);
    if (!c) continue;
    const follows = new Set(c.apps);
    const add: FeedEntry[] = [];
    for (const n of notices) {
      const theirs = n.apps.filter((id) => {
        const app = byId.get(id);
        return follows.has(id) && app !== undefined && canSee(app, account);
      });
      const wanted = theirs.length > 0 || (c.announcements && (n.kind === "announcement" || n.apps.length === 0));
      if (!wanted) continue;
      add.push({
        id: `${at.toString(36)}-n${(++seq).toString(36)}`,
        at,
        kind: n.kind,
        title: n.title,
        ...(n.detail ? { detail: n.detail } : {}),
        ...(n.until !== undefined ? { until: n.until } : {}),
        ...(theirs.length > 0 ? { app: theirs[0] } : {}),
      });
    }
    if (add.length > 0) out.set(account.id, add);
  }
  return out;
}

// Each poller tick, while members' notifications are on: tell whoever wants
// it what has begun since the last. Best-effort, as the alerts are.
export async function announceToMembers(
  o: MemberSite & { statusAnnouncements: readonly StatusAnnouncement[]; announcement: AnnouncementConfig },
  apps: readonly FollowedApp[],
  auth: AuthConfig,
  now = Date.now()
): Promise<void> {
  try {
    await loadAlertState();
    const told = readBook("announced", isTold);
    const notices = currentNotices(o.statusAnnouncements, o.announcement, now);
    // What is up now, and when each was first told; what's over is let go.
    writeBook("announced", new Map(notices.map((n) => [n.key, told.get(n.key) ?? { at: now }])));
    const fresh = notices.filter((n) => !told.has(n.key));
    if (fresh.length === 0) return;
    const accounts = notifiedAccounts(auth);
    const choices = new Map(await Promise.all(accounts.map(async (a) => [a.id, await readMemberNotifications(a.id)] as const)));
    await tellMembers(noticeFeeds(fresh, apps, accounts, choices, now), o, now);
  } catch (e) {
    log.warn("members' announcements failed", { reason: errorReason(e) });
  }
}
