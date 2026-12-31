// Members' notifications by email (#635), the second way to be told after
// the bell: off until they turn it on, and only to an address that answered
// a code sent to it. It goes through the email channel the admin picked for
// members (its server and From), with the person's own quiet hours, by their
// own time zone, and is tried again as an alert is (#565).
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { readConfigInternal } from "./config";
import { emailMember, emailOnce, memberChannel, type MemberChannel } from "./alerts";
import { readAccountPrefs } from "./account-prefs";
import { PREFS_KEY, sanitizePrefs, type VisitorPrefs } from "./prefs";
import { accountsOf } from "./accounts";
import { visibleTo, type Viewing } from "./visibility";
import { formatInZone, normalizeIntlSpaces, timeOpts, type TimeFormat } from "./datetime";
import {
  EMAIL_PATTERN,
  NO_QUIET,
  addToFeeds,
  readMemberNotifications,
  updateMemberNotifications,
  type FeedEntry,
  type MemberNotifications,
} from "./member-notifications";
import { log, errorReason } from "./log";
import type { AlertChannel, AlertConfig, Settings } from "./schema";
import type { AuthConfig } from "./schema/auth";
import type { WebhookNotification } from "./webhooks";

// A code works for half an hour and five tries; another can be asked for
// after a minute, five a day.
export const CODE_TTL_MS = 30 * 60_000;
export const CODE_TRIES = 5;
export const CODE_GAP_MS = 60_000;
export const CODES_PER_DAY = 5;

export type MemberSite = Pick<Settings, "alerts" | "timezone" | "timeFormat" | "title" | "siteUrl">;
type Site = MemberSite;

// The email channel members' email goes through: the one the admin picked,
// while it's an email channel with its server and From set (its To is the
// admin's, and theirs replaces it). Its own switch is about the admin's
// alerts, so it needn't be on.
export function memberMailer(alerts: AlertConfig): AlertChannel | null {
  const id = alerts.members.emailChannel;
  if (!alerts.members.enabled || !id) return null;
  const ch = alerts.channels.find((c) => c.id === id && c.type === "email");
  return ch && ch.smtp.host.trim() && ch.smtp.from.trim() ? ch : null;
}

// Whether members are offered email at all, for their account page.
export async function emailOffered(): Promise<boolean> {
  return memberMailer((await readConfigInternal()).settings.alerts) !== null;
}

// What a signed-in account's own notifications rest on: whether they're on,
// the apps it may follow (the ones it can see), and whether email is offered.
export async function memberContext(viewer: Viewing): Promise<{ enabled: boolean; visible: Set<string>; emailOffered: boolean }> {
  const { settings, apps } = await readConfigInternal();
  return {
    enabled: settings.alerts.members.enabled,
    visible: new Set(visibleTo(apps, viewer).map((a) => a.id)),
    emailOffered: memberMailer(settings.alerts) !== null,
  };
}

// The time zone and the clock (#1225) they chose, as their preferences keep
// them. A browser's own zone is only shown, never kept, so it isn't one.
async function chosenTimes(account: string): Promise<Pick<VisitorPrefs, "timezone" | "timeFormat">> {
  const raw = (await readAccountPrefs(account).catch(() => null))?.[PREFS_KEY];
  if (!raw) return {};
  try {
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return {};
  }
}
export const chosenZone = async (account: string): Promise<string | undefined> => (await chosenTimes(account)).timezone;

// An account's email as a channel, while it's on and confirmed.
export async function memberEmailChannel(site: Site, account: string, n?: MemberNotifications): Promise<MemberChannel | null> {
  const mailer = memberMailer(site.alerts);
  if (!mailer) return null;
  const mine = n ?? (await readMemberNotifications(account));
  if (!mine.email.on || !mine.email.confirmed) return null;
  // Theirs, else the site's: what their quiet hours and their email's times
  // are told in.
  const { timezone, timeFormat } = await chosenTimes(account);
  return memberChannel(mailer, account, mine.email.address, mine.quiet, timezone ?? (site.timezone || "UTC"), timeFormat ?? site.timeFormat);
}

// Every account's, for the deliveries waiting to be tried again.
export async function memberEmailChannels(site: Site, auth: AuthConfig): Promise<MemberChannel[]> {
  if (!memberMailer(site.alerts)) return [];
  const out: MemberChannel[] = [];
  for (const u of accountsOf(auth)) {
    if (!u.enabled) continue;
    const ch = await memberEmailChannel(site, u.id);
    if (ch) out.push(ch);
  }
  return out;
}

const siteLink = (siteUrl: string) => (/^https?:\/\//i.test(siteUrl) ? `${siteUrl.replace(/\/+$/, "")}/notifications` : undefined);

// One of the feed's entries as an email: its title, its line, when it ends,
// and the way to the feed when the site knows its own address.
export function entryEmail(e: FeedEntry, siteUrl: string, timeZone: string, format: TimeFormat = "12h"): WebhookNotification {
  const until =
    e.until !== undefined
      ? `Until ${normalizeIntlSpaces(formatInZone(new Date(e.until), timeZone, { weekday: "short", month: "short", day: "numeric", ...timeOpts(format) }))}`
      : "";
  const body = [e.detail ?? "", until].filter(Boolean).join("\n\n");
  const url = siteLink(siteUrl);
  return { title: e.title, ...(body ? { body } : {}), ...(url ? { url } : {}) };
}

// Tell each account what's new: in its feed, and by email when it has that
// on. Best-effort: nothing here stops the poller.
export async function tellMembers(feeds: ReadonlyMap<string, FeedEntry[]>, site: Site, at = Date.now()): Promise<void> {
  if (feeds.size === 0) return;
  await addToFeeds(feeds, at);
  for (const [account, entries] of feeds) {
    try {
      const ch = await memberEmailChannel(site, account);
      if (!ch) continue;
      const timeZone = ch.timeZone || site.timezone || "UTC";
      const timeFormat = ch.timeFormat ?? site.timeFormat;
      for (const e of entries) await emailMember(ch, entryEmail(e, site.siteUrl, timeZone, timeFormat), { at, timeZone, timeFormat, siteTitle: site.title });
    } catch (e) {
      log.warn("a member's email failed", { reason: errorReason(e) });
    }
  }
}

// What the browser is told of an account's email: never the code, only
// whether one is waiting.
export type EmailView = { address: string; confirmed: boolean; on: boolean; pending: boolean };
export function emailView(email: MemberNotifications["email"], now = Date.now()): EmailView {
  return {
    address: email.address,
    confirmed: email.confirmed,
    on: email.on,
    pending: Boolean(email.code && email.codeAt !== undefined && now - email.codeAt <= CODE_TTL_MS),
  };
}

const hashOf = (account: string, code: string) => createHash("sha256").update(`${account}:${code}`).digest("hex");
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

export type EmailStep = { ok: true; n: MemberNotifications } | { ok: false; status: number; error: string };

// Send a code to the address, to confirm it's theirs. Until it's entered,
// nothing else goes there.
export async function startMemberEmail(account: string, address: string, now = Date.now()): Promise<EmailStep> {
  const { settings } = await readConfigInternal();
  const mailer = memberMailer(settings.alerts);
  if (!mailer) return { ok: false, status: 409, error: "Email isn't offered on this site." };
  const to = address.trim();
  if (!EMAIL_PATTERN.test(to)) return { ok: false, status: 400, error: "That doesn't look like an email address." };
  const cur = (await readMemberNotifications(account)).email;
  if (cur.codeAt !== undefined && now - cur.codeAt < CODE_GAP_MS) {
    return { ok: false, status: 429, error: "A code went out a moment ago. Wait a minute before asking for another." };
  }
  const day = dayOf(now);
  const sent = cur.day === day ? (cur.sent ?? 0) : 0;
  if (sent >= CODES_PER_DAY) return { ok: false, status: 429, error: "That's as many codes as a day allows. Try again tomorrow." };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Kept before it's sent, so two asks at once send one.
  await updateMemberNotifications(account, (n) => ({
    ...n,
    email: { on: false, address: to, confirmed: false, code: hashOf(account, code), codeAt: now, tries: 0, day, sent: sent + 1 },
  }));
  const result = await emailOnce(
    memberChannel(mailer, account, to, NO_QUIET),
    {
      title: `Your code for ${settings.title}: ${code}`,
      body: `Enter ${code} under My account → Notifications to get your notifications from ${settings.title} by email. It works for 30 minutes.\n\nIf you didn't ask for it, you can ignore this email: nothing is sent to this address until the code is entered.`,
    },
    { at: now, timeZone: settings.timezone || "UTC", timeFormat: settings.timeFormat, siteTitle: settings.title }
  );
  if (!result.ok) {
    log.warn("a member's email code couldn't be sent", { reason: result.detail });
    await updateMemberNotifications(account, (m) => ({ ...m, email: { ...m.email, code: undefined, tries: undefined } }));
    return { ok: false, status: 502, error: "The code couldn't be sent. Check the address, or ask an admin: the server's log says why." };
  }
  return { ok: true, n: await readMemberNotifications(account) };
}

// The code they were sent: right, and the address is theirs, and email on.
export async function confirmMemberEmail(account: string, code: string, now = Date.now()): Promise<EmailStep> {
  const { email } = await readMemberNotifications(account);
  if (!email.code || email.codeAt === undefined) return { ok: false, status: 400, error: "Ask for a code first." };
  if (now - email.codeAt > CODE_TTL_MS) return { ok: false, status: 400, error: "That code has run out. Ask for a new one." };
  if ((email.tries ?? 0) >= CODE_TRIES) return { ok: false, status: 429, error: "That's too many tries. Ask for a new code." };
  const given = Buffer.from(hashOf(account, code.trim()), "hex");
  const kept = Buffer.from(email.code, "hex");
  if (given.length !== kept.length || !timingSafeEqual(given, kept)) {
    await updateMemberNotifications(account, (n) => ({ ...n, email: { ...n.email, tries: (n.email.tries ?? 0) + 1 } }));
    return { ok: false, status: 400, error: "That isn't the code. Check the email, and try again." };
  }
  const n = await updateMemberNotifications(account, (m) => ({
    ...m,
    email: { on: true, address: m.email.address, confirmed: true, codeAt: m.email.codeAt, day: m.email.day, sent: m.email.sent },
  }));
  return { ok: true, n };
}
