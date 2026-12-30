import type { AlertChannel, InstanceOf, QuietHours, WebhookButton, WidgetInstance } from "./schema";

// Which saves change where a secret is sent, and so need a recent
// confirmation (#378) — the same rule /api/integrations applies to an
// integration's address and credentials (#366). A secret held in the
// environment is resolved on the server at use time and sent to the host the
// config names, so a session that could re-point that host without the
// password could collect the secret there. Edits that don't move a secret —
// titles, display options, refresh, a feed's URL — pass on the session alone,
// so autosave only asks when it matters.

// An API widget's request (#302): its URL and header values may hold `${ENV}`
// references, and its body goes wherever the URL says.
function apiRequest(w: Pick<InstanceOf<"api">, "url" | "method" | "headers" | "body">): string {
  return JSON.stringify([w.url, w.method, w.headers.map((h) => [h.name, h.value]), w.body]);
}

// A calendar's address and sign-in: Basic auth (and, for the migrated 2.x
// calendar, CTRLCENTER_CALDAV_PASS) goes to that address.
function calendarTarget(w: Pick<InstanceOf<"calendar">, "url" | "username" | "password">): string {
  return JSON.stringify([w.url, w.username, w.password]);
}

const EMPTY_API = apiRequest({ url: "", method: "GET", headers: [], body: "" });
const EMPTY_CALENDAR = calendarTarget({ url: "", username: "", password: "" });

function widgetTarget(w: WidgetInstance): { kind: string; target: string; empty: string } | null {
  if (w.type === "api") return { kind: "api", target: apiRequest(w), empty: EMPTY_API };
  if (w.type === "calendar") return { kind: "calendar", target: calendarTarget(w), empty: EMPTY_CALENDAR };
  return null;
}

// Whether saving `next` over `stored` changes an API widget's request or a
// calendar's address or sign-in. A new widget counts once it has any of
// those set (the palette's fresh, empty one doesn't); removing one never
// does.
export function widgetsChangeTarget(next: WidgetInstance[], stored: WidgetInstance[]): boolean {
  return next.some((w) => {
    const now = widgetTarget(w);
    if (!now) return false;
    const was = stored.find((o) => o.id === w.id);
    const before = was ? widgetTarget(was) : null;
    if (!before || before.kind !== now.kind) return now.target !== now.empty;
    return now.target !== before.target;
  });
}

// Whether a channel list re-points an email channel's SMTP server: the
// password (CTRLCENTER_SMTP_PASS, when set, beats the stored one) is sent to
// that host to sign in. A new email channel counts once it names a host, as
// does a channel switched to email.
type ChannelTarget = Pick<AlertChannel, "id" | "type"> & { smtp?: { host?: string } };
export function alertChannelsChangeTarget(next: ChannelTarget[], stored: ChannelTarget[]): boolean {
  return next.some((c) => {
    const host = c.type === "email" ? (c.smtp?.host ?? "").trim() : "";
    if (!host) return false;
    const was = stored.find((o) => o.id === c.id);
    if (!was || was.type !== "email") return true;
    return host !== (was.smtp?.host ?? "").trim();
  });
}

// Whether a channel list sends a saved channel's stored credential to a new
// place, or its messages to someone new (#621). The form sends a stored
// credential back as a placeholder, and the save puts the stored value in
// its place by the channel's id, whatever else changed: so a session that
// could switch a Telegram channel to Gotify at its own address, keeping the
// bot token, would collect the token with a test send. Counted for a saved
// channel only: one that is new has no stored credential to carry.
//  - its type changes;
//  - its address changes while it keeps a stored token or user key;
//  - its Telegram chat or its Pushover user changes, which is where its
//    messages (the Security notifications among them) go.
type ChannelRoute = Pick<AlertChannel, "id" | "type"> & { url?: string; token?: string; chatId?: string; userKey?: string };
export function alertChannelsRedirect(next: ChannelRoute[], stored: ChannelRoute[]): boolean {
  const t = (v: string | undefined) => (v ?? "").trim();
  return next.some((c) => {
    const was = stored.find((o) => o.id === c.id);
    if (!was) return false;
    if (c.type !== was.type) return true;
    const keeps = (t(c.token) !== "" && t(c.token) === t(was.token)) || (t(c.userKey) !== "" && t(c.userKey) === t(was.userKey));
    if (keeps && t(c.url) !== t(was.url)) return true;
    return t(c.chatId) !== t(was.chatId) || t(c.userKey) !== t(was.userKey);
  });
}

// The channels whose address or credentials a save changes (#768), for
// Recent activity to name: a saved one whose type, address, token, chat,
// user key or mail server, account or recipient changes, and a new one
// with an address. Renaming one, or its switches, is no credential edit.
type ChannelCredentials = Pick<AlertChannel, "id" | "type" | "name"> & {
  url?: string;
  token?: string;
  chatId?: string;
  userKey?: string;
  smtp?: { host?: string; port?: number; user?: string; pass?: string; to?: string };
};
export function alertChannelsCredentialsChanged<T extends ChannelCredentials>(next: T[], stored: ChannelCredentials[]): T[] {
  const t = (v: string | undefined) => (v ?? "").trim();
  const where = (c: ChannelCredentials) =>
    JSON.stringify([c.type, t(c.url), t(c.token), t(c.chatId), t(c.userKey), t(c.smtp?.host), c.smtp?.port ?? null, t(c.smtp?.user), t(c.smtp?.pass), t(c.smtp?.to)]);
  return next.filter((c) => {
    const was = stored.find((o) => o.id === c.id);
    if (!was) return [c.url, c.token, c.userKey, c.smtp?.host].some((v) => t(v) !== "");
    return where(c) !== where(was);
  });
}

// Whether a channel list silences the Security notifications (#382): a
// stored channel that carried them, enabled, is gone, switched off, or has
// its Security switch turned off. A stolen session could otherwise quiet the
// one thing that would announce it.
type ChannelSecurity = Pick<AlertChannel, "id" | "enabled" | "onSecurity">;
export function alertChannelsDropSecurity(next: ChannelSecurity[], stored: ChannelSecurity[]): boolean {
  return stored.some((was) => {
    if (!was.enabled || !was.onSecurity) return false;
    const now = next.find((c) => c.id === was.id);
    return !now || !now.enabled || !now.onSecurity;
  });
}

// Whether a channel list takes the Security notifications away from where a
// saved channel sends them, or keeps them from going out: a channel that
// carries them has its address, credentials or recipient changed, or how it
// sends them (an email's sender and TLS, a webhook's format: a wrong one
// delivers nothing), or its quiet hours come to hold them, or hold them for
// other hours, or drop them. A channel without them may be edited freely.
type ChannelRoutes = ChannelCredentials &
  ChannelSecurity & { quiet?: QuietHours; format?: string; smtp?: { from?: string; secure?: boolean } };
const carries = (c: ChannelSecurity) => c.enabled && c.onSecurity;
const sentAs = (c: ChannelRoutes) => JSON.stringify([c.format ?? null, (c.smtp?.from ?? "").trim(), c.smtp?.secure ?? null]);
const heldBy = (q: QuietHours | undefined) => (q?.enabled && q.hold.includes("security") ? JSON.stringify([q.start, q.end, q.drop]) : null);
export function alertChannelsDivertSecurity(next: ChannelRoutes[], stored: ChannelRoutes[]): boolean {
  const carried = stored.filter(carries);
  const kept = next.filter((c) => carried.some((was) => was.id === c.id));
  if (alertChannelsCredentialsChanged(kept, carried).length > 0) return true;
  return kept.some((c) => {
    const was = carried.find((o) => o.id === c.id)!;
    return sentAs(c) !== sentAs(was) || (heldBy(c.quiet) !== null && heldBy(c.quiet) !== heldBy(was.quiet));
  });
}

// The channels whose quiet hours hold the Security notifications: a new time
// zone for the site moves those hours, as a change to the hours does.
export function alertChannelsHoldSecurity<T extends ChannelRoutes>(channels: T[]): T[] {
  return channels.filter((c) => carries(c) && heldBy(c.quiet) !== null);
}

// Whether a channel goes to the same place in the same way in both lists, so
// what became of a send through the one holds for the other.
export function sendsAlike(a: ChannelRoutes, b: ChannelRoutes): boolean {
  return a.id === b.id && alertChannelsCredentialsChanged([a], [b]).length === 0 && sentAs(a) === sentAs(b);
}

// What a save, a restore or an import changes about the channels, for Recent
// activity and the Security notification to say: each channel's address or
// credentials, or that it's new, and whatever changes where, when or whether
// it sends the Security notifications. A channel and what changed, in a few
// words, in the order of the list. `zone`: the site's time
// zone changed with it.
export type ChannelChange<T> = { channel: T; what: string };
export function alertChannelChanges<T extends ChannelRoutes>(next: T[], stored: T[], { zone = false } = {}): ChannelChange<T>[] {
  const changed = new Set(alertChannelsCredentialsChanged(next, stored).map((c) => c.id));
  const kept = next.flatMap((c): ChannelChange<T>[] => {
    const was = stored.find((o) => o.id === c.id);
    if (!was) return changed.has(c.id) ? [{ channel: c, what: "added" }] : [];
    const what: string[] = [];
    if (changed.has(c.id)) what.push("address or credentials");
    if (carries(was)) {
      if (sentAs(c) !== sentAs(was)) what.push("how it sends");
      if (!carries(c)) what.push("no longer sends security notifications");
      else if (heldBy(c.quiet) !== heldBy(was.quiet)) what.push("quiet hours");
      else if (zone && heldBy(c.quiet) !== null) what.push("quiet hours, by the site's new time zone");
    } else if (carries(c)) what.push("now sends security notifications");
    return what.length > 0 ? [{ channel: c, what: what.join(", ") }] : [];
  });
  const gone = stored.filter((was) => carries(was) && !next.some((c) => c.id === was.id));
  return [...kept, ...gone.map((channel) => ({ channel, what: "removed" }))];
}

// Whether a button list changes where an outbound button (#546) sends its
// request, or what it sends: its address can name `${ENV}` variables
// (#656), so a session that could point one elsewhere and run it would
// collect them there (#711). A new button counts once it has an address; a
// saved one when its address, method or body changes, or when it stops
// asking first, which is what keeps a reboot behind a confirmation.
// Renaming, reordering or removing one never does.
type ButtonTarget = Pick<WebhookButton, "id" | "url" | "method" | "body" | "confirm">;
export function webhookButtonsChangeTarget(next: ButtonTarget[], stored: ButtonTarget[]): boolean {
  const request = (b: ButtonTarget) => JSON.stringify([b.url.trim(), b.method, b.body]);
  return next.some((b) => {
    const was = stored.find((o) => o.id === b.id);
    if (!was) return b.url.trim() !== "";
    return request(b) !== request(was) || (was.confirm && !b.confirm);
  });
}
