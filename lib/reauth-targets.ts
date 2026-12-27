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
export function alertChannelsDivertSecurity(next: ChannelRoutes[], stored: ChannelRoutes[]): boolean {
  const carried = stored.filter((c) => c.enabled && c.onSecurity);
  const kept = next.filter((c) => carried.some((was) => was.id === c.id));
  if (alertChannelsCredentialsChanged(kept, carried).length > 0) return true;
  const how = (c: ChannelRoutes) => JSON.stringify([c.format ?? null, (c.smtp?.from ?? "").trim(), c.smtp?.secure ?? null]);
  if (kept.some((c) => how(c) !== how(carried.find((was) => was.id === c.id)!))) return true;
  const held = (q: QuietHours | undefined) => (q?.enabled && q.hold.includes("security") ? JSON.stringify([q.start, q.end, q.drop]) : null);
  return kept.some((c) => {
    const now = held(c.quiet);
    return now !== null && now !== held(carried.find((was) => was.id === c.id)!.quiet);
  });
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
