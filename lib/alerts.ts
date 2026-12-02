import type { AlertChannel, AlertConfig, AlertType, Settings, SmtpConfig } from "./schema";
import {
  activeChannels,
  channelNamer,
  channelReady,
  sendsReports,
  wantsAlert,
  type AlertSubject,
  type AlertSubjectKind,
} from "./alert-channels";
import { loadAlertState, readBook, writeBook } from "./alert-state";
import { log, hostOf, errorReason } from "./log";
import { resolveSecret } from "./secrets";
import { readCappedBytes } from "./fetch-body";
import { ServiceError, serviceFetch } from "./services/http";
import {
  POSTER_HOSTS,
  reportOptions,
  type NotificationContext,
  type ReportFact,
  type ReportSheet,
  type WebhookNotification,
} from "./webhooks";
import { buildNotificationEmail, buildSubject, isHttp, sheetOf } from "./webhook-email";
import { appriseNotification, buildNotificationMarkdown, escapeMarkdown, type AppriseMessage } from "./webhook-markdown";
import {
  PUSHOVER_ATTACHMENT_MAX,
  discordReport,
  escapeSlack,
  pushPoster,
  pushoverReport,
  slackReport,
  telegramReport,
} from "./channel-reports";
import { sampleNotification, type SampleId } from "./notification-samples";
import { quietKindOf, quietUntil } from "./quiet-hours";
import { holdUntil } from "./webhook-digest";
import type { QuietKind } from "./schema";

// Outbound alerting. The background poller (lib/status-poller.ts) feeds
// each tick's results through here; we detect down/recovery transitions and
// notify the configured channels (lib/alert-channels.ts). The transition logic
// and payload shaping are pure (unit-tested); only the delivery functions at
// the bottom do IO. Every source of alerts sends through dispatchAlerts, each
// event about its subject (#559).

// "warning" and "cleared" are an up app entering and leaving the warning
// state (#310), e.g. a certificate near expiry; `detail` carries the text.
// Another source's events may carry a detail of any type: a widget's says
// where its number stands (#539). `id` is the key the event's source keeps
// its state under: for an app, its id.
export type AlertEventType = "down" | "up" | "warning" | "cleared";
// `facts` are what a report shows under the headline (#534): a pool and
// its status, a widget's number and its thresholds. `headline` is the
// report's own, where the detail runs long: one message for several
// problems names them all in its title and its first in the headline.
// `downtime` is how long an app's outage lasted, in seconds, on its
// recovery (#566). Its own field, not `detail`: an event with a detail leads
// the email subject with its title.
export type AlertEvent = {
  id: string;
  type: AlertEventType;
  detail?: string;
  downtime?: number;
  facts?: ReportFact[];
  headline?: string;
};

// Per-app state carried between ticks. `confirmed` is the last state we've
// committed to (and alerted on); `downStreak` counts consecutive failed polls so
// a single blip doesn't trip the `confirmations` threshold.
export type AppAlertState = { confirmed: "up" | "down" | null; downStreak: number };

// Pure transition step: given the prior per-app state and this tick's up/down
// results, return the next state and the alerts to fire. An app is declared
// "down" only after `confirmations` consecutive failures; recovery fires when a
// confirmed-down app reads up again (when notifyOnRecovery). Initial state
// (`confirmed: null`) never fires a recovery — only a real down→up does.
export function evaluateTransitions(
  prev: Map<string, AppAlertState>,
  results: { id: string; up: boolean }[],
  opts: { confirmations: number; notifyOnRecovery: boolean }
): { next: Map<string, AppAlertState>; events: AlertEvent[] } {
  const confirmations = Math.max(1, Math.floor(opts.confirmations));
  const next = new Map(prev);
  const events: AlertEvent[] = [];
  for (const r of results) {
    const cur = next.get(r.id) ?? { confirmed: null, downStreak: 0 };
    let confirmed = cur.confirmed;
    let downStreak = cur.downStreak;
    if (r.up) {
      downStreak = 0;
      if (confirmed === "down" && opts.notifyOnRecovery) {
        events.push({ id: r.id, type: "up" });
      }
      confirmed = "up";
    } else {
      downStreak += 1;
      if (confirmed !== "down" && downStreak >= confirmations) {
        events.push({ id: r.id, type: "down" });
        confirmed = "down";
      }
    }
    next.set(r.id, { confirmed, downStreak });
  }
  return { next, events };
}

// Warning state per app (#310): when the last warning alert went out, and
// whether a failed check has come between.
export type WarnState = { lastSent: number; failed?: boolean };

// While an app stays in warning, remind once a day: a certificate a week from
// lapsing deserves more than one notification, but not one per check.
export const WARNING_REMIND_MS = 24 * 60 * 60 * 1000;

// Pure warning step, alongside evaluateTransitions: alert when an up app starts
// warning, remind every `remindMs` while it stays that way, and note when the
// warning clears. A failed check keeps the state, so a blip doesn't re-announce
// the warning; and an app coming back from a failure without its warning gets
// no "cleared" note (its down/recovery alerts covered that stretch).
export function evaluateWarnings(
  prev: Map<string, WarnState>,
  results: { id: string; up: boolean; warning?: string }[],
  now: number,
  remindMs = WARNING_REMIND_MS
): { next: Map<string, WarnState>; events: AlertEvent[] } {
  const next = new Map(prev);
  const events: AlertEvent[] = [];
  for (const r of results) {
    const cur = next.get(r.id);
    if (!r.up) {
      if (cur) next.set(r.id, { ...cur, failed: true });
    } else if (r.warning) {
      if (!cur || now - cur.lastSent >= remindMs) {
        events.push({ id: r.id, type: "warning", detail: r.warning });
        next.set(r.id, { lastSent: now });
      } else if (cur.failed) {
        next.set(r.id, { lastSent: cur.lastSent });
      }
    } else if (cur) {
      if (!cur.failed) events.push({ id: r.id, type: "cleared" });
      next.delete(r.id);
    }
  }
  return { next, events };
}

// What an alert's words need of its subject (lib/alert-channels.ts):
// `kind` is left out by callers that only ever describe an app.
export type AlertApp = { name: string; url: string; kind?: AlertSubjectKind };
// `unattached` is the same message without its attachment, sent when the
// server refuses the attachment itself (an Apprise poster, #532).
export type AlertRequest = { url: string; init: RequestInit; unattached?: AlertRequest };

// A downtime in a recovery's words: "4 min", "2 hr 5 min", "3 days 4 hr".
// Never under a minute, and the title says "about": an outage began
// somewhere between the last good check and the first failed one, so it is
// known only to within a check interval.
export function downtimeWords(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return mins % 60 ? `${hrs} hr ${mins % 60} min` : `${hrs} hr`;
  const days = Math.floor(hrs / 24);
  const d = `${days} day${days === 1 ? "" : "s"}`;
  return hrs % 24 ? `${d} ${hrs % 24} hr` : d;
}

// The words and look of one event, shared by every format. `status` is what
// the email subject's {status} becomes. An event with a detail is titled
// "name: detail" whatever its type: an app's down, recovery and cleared
// events carry none, so they keep their words.
export function describeAlert(
  event: AlertEvent,
  app: AlertApp
): { title: string; emoji: string; status: string; label: string } {
  const detailed = event.detail ? `${app.name}: ${event.detail}` : "";
  switch (event.type) {
    case "down":
      return {
        title: detailed || `${app.name} is down`,
        emoji: "🔴",
        status: "down",
        // Something other than an app isn't a service that went down: a
        // widget past its critical threshold, say (#539).
        label: app.kind && app.kind !== "app" ? "Critical" : "Service down",
      };
    case "warning":
      return {
        title: detailed || `${app.name}: warning`,
        emoji: "🟠",
        status: "warning",
        label: "Warning",
      };
    case "cleared":
      return {
        title: detailed || `${app.name}: warning cleared`,
        emoji: "🟢",
        status: "up",
        label: "Cleared",
      };
    case "up":
    default:
      return {
        title:
          detailed ||
          (event.downtime !== undefined
            ? `${app.name} recovered after about ${downtimeWords(event.downtime)}`
            : `${app.name} recovered`),
        emoji: "🟢",
        status: "up",
        label: "Recovered",
      };
  }
}

// What an alert's report says of the site that sent it: the title in its
// footer, and the zone its time is told in.
export type AlertSite = { title: string; timeZone: string };

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// An alert as the report every channel renders (#534), laid out as a
// relayed event's is: the subject and how it stands in the band, what
// happened as the headline, the facts its source knows, and a link to the
// app, or to where CtrlCenter shows what the alert is about.
export function alertSheet(event: AlertEvent, app: AlertApp): ReportSheet {
  const { title, label } = describeAlert(event, app);
  const url = app.url.trim();
  return {
    app: app.name,
    event: label,
    level: event.type === "down" ? "error" : event.type === "warning" ? "warning" : "success",
    headline: sentence(event.headline ?? event.detail ?? title),
    summary: title,
    facts: event.facts ?? [],
    link: url
      ? { label: app.kind && app.kind !== "app" ? "Open in CtrlCenter" : `Open ${app.name}`, url }
      : undefined,
  };
}

// The alert as a notification: the one line a channel without reports gets,
// and the report for the rest.
export function alertNotification(event: AlertEvent, app: AlertApp): NotificationContent {
  const { title, emoji } = describeAlert(event, app);
  const url = app.url.trim();
  return { title: `${emoji} ${title}`, ...(url ? { url } : {}), sheet: alertSheet(event, app) };
}

const alertContext = (at: number, site?: AlertSite): NotificationContext => ({
  at,
  timeZone: site?.timeZone ?? "UTC",
  siteTitle: site?.title ?? "CtrlCenter",
});

// Shape one alert event into a webhook request for the chosen channel: the
// plain JSON envelope a "generic" webhook posts for a user's own handler,
// and the one line a Discord, Slack or ntfy channel sends with its Full
// report switch off (with it on: buildReportRequest, #534). `at` is passed
// in so this stays pure.
export function buildAlertRequest(
  type: AlertType,
  webhookUrl: string,
  event: AlertEvent,
  app: AlertSubject,
  at: number
): AlertRequest {
  const { title, emoji } = describeAlert(event, app);
  const text = `${emoji} ${title}`;
  switch (type) {
    // The title can carry a service's own words (#540): a torrent's name, a
    // health message, a TrueNAS alert, a container's name, any of which
    // whoever named it chose. Each chat reads it as written (#622): no
    // "<!channel>" paging a Slack channel, no "[label](url)" masking a link
    // in Discord. The app's own address follows as a plain link.
    case "discord":
      return jsonReq(webhookUrl, discordPayload(escapeMarkdown(text), app.url));
    case "slack":
      return jsonReq(webhookUrl, { text: app.url ? `${escapeSlack(text)}\n${app.url}` : escapeSlack(text) });
    case "ntfy": {
      // A header takes Latin-1 only, and fetch throws on anything else: a
      // title beyond ASCII goes in the RFC 2047 form ntfy reads (#561), so
      // "Pool used: 95 % (critical ≥ 90)" keeps its title as its recovery
      // does. The full message (emoji and all) rides in the UTF-8 body.
      return {
        url: webhookUrl,
        init: {
          method: "POST",
          headers: {
            Title: headerText(title),
            Priority: event.type === "down" ? "high" : "default",
            Tags:
              event.type === "down"
                ? "red_circle"
                : event.type === "warning"
                  ? "warning"
                  : "green_circle",
          },
          body: app.url ? `${text}\n${app.url}` : text,
        },
      };
    }
    case "generic":
    default:
      // A user's own handler reads these fields, so they only ever grow:
      // `kind` and `id` (#559) say what the alert is about by an id a
      // rename leaves alone, where `service` is the name it shows.
      return jsonReq(webhookUrl, {
        service: app.name,
        url: app.url,
        status: event.type,
        ...(event.detail ? { detail: event.detail } : {}),
        ...(event.downtime !== undefined ? { downtime: event.downtime } : {}),
        message: text,
        at: new Date(at).toISOString(),
        kind: app.kind,
        id: app.id,
      });
  }
}

// A free-form notification (an inbound webhook event, #204) rather than an
// up/down transition: a headline plus optional detail and a link, and the
// structured report the email renders (#345, lib/webhook-email.ts). The
// email builder lives there; it is re-exported so callers keep one import.
export type NotificationContent = WebhookNotification;
export { buildNotificationEmail };

// Discord caps a message's `content` at 2,000 characters and answers 400 past
// it, so a long relayed notification — a digest of many titles behind a long
// link, say — was dropped whole (#425). It counts characters, not bytes or
// UTF-16 units: an emoji is one.
const DISCORD_MAX_CONTENT = 2000;

// `s` cut to at most `max` characters as the chat APIs count them (Unicode
// code points, so a surrogate pair is never split), ending in an ellipsis
// that fits inside the cap.
function clipChars(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length > max ? `${chars.slice(0, Math.max(max - 1, 0)).join("")}…` : s;
}

// Discord's payload for `words` and an optional `link`, shared by the uptime
// alerts and the relayed notifications (#433). No mention in the text may
// page anyone (#401): without allowed_mentions an "@everyone" in a relayed
// comment, or in a service's name, rang the admin's whole channel. Past the
// cap the words are cut and the link kept whole, as Telegram's are (#425);
// only a link too long to leave any room is cut with them.
function discordPayload(words: string, link: string) {
  const room = DISCORD_MAX_CONTENT - (link ? Array.from(link).length + 1 : 0);
  const content =
    link && room > 0
      ? [clipChars(words, room), link].filter(Boolean).join("\n")
      : clipChars([words, link].filter(Boolean).join("\n"), DISCORD_MAX_CONTENT);
  return { content, allowed_mentions: { parse: [] } };
}

// Shape a notification into a request for the chosen channel — the counterpart
// to buildAlertRequest for events that aren't uptime transitions. Reuses each
// channel's body/header conventions so inbound events read like every other
// alert. Pure (no IO), so it's unit-tested directly.
export function buildNotificationRequest(
  type: AlertType,
  webhookUrl: string,
  c: NotificationContent
): AlertRequest {
  const detail = [c.body?.trim(), c.url?.trim()].filter(Boolean).join("\n");
  const text = [c.title, detail].filter(Boolean).join("\n");
  switch (type) {
    case "discord":
      // The text can be a sender's own words — a Seerr user's issue report —
      // so the shaping above keeps any mention in it from paging anyone, and
      // it reads as written: no "[label](url)" masking a link (#622).
      return jsonReq(
        webhookUrl,
        discordPayload(escapeMarkdown([c.title, c.body?.trim()].filter(Boolean).join("\n")), c.url?.trim() ?? "")
      );
    case "slack":
      // Slack reads <…> as a link or a command — "<!channel>" pages everyone
      // — and & as an entity, so relayed text is escaped to show as written.
      // Not cut: Slack sets no hard cap on `text` (it truncates past 40,000
      // characters, beyond the reach of the bounded title, body and link).
      return jsonReq(webhookUrl, { text: escapeSlack(text) });
    case "ntfy": {
      // The title as a header fetch will take (see buildAlertRequest), and
      // an optional link in the Click header ntfy honors, encoded the same.
      const click = headerUrl(c.url?.trim());
      return {
        url: webhookUrl,
        init: {
          method: "POST",
          headers: {
            Title: headerText(c.title),
            ...(click ? { Click: click } : {}),
          },
          // ntfy needs a non-empty body; fall back to the title when there's no
          // detail so the message never arrives blank.
          body: detail || c.title,
        },
      };
    }
    case "generic":
    default:
      return jsonReq(webhookUrl, {
        title: c.title,
        message: c.body ?? "",
        url: c.url ?? "",
        at: new Date().toISOString(),
      });
  }
}

// Render the subject from its template, substituting {service}/{status}
// (down, up or warning) in one pass with a replacer function, so "$&" in an
// app name isn't expanded and a "{status}" in it isn't substituted (#480).
// CR/LF are stripped (the service name is admin-controlled but flows into a
// header) and the length is capped; an empty template falls back to the
// default.
export function renderSubject(
  template: string,
  app: AlertApp,
  status: string
): string {
  const out = (template.trim() || "{service} is {status}")
    .replace(/\{(service|status)\}/gi, (_, key: string) =>
      key.toLowerCase() === "service" ? app.name : status
    )
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 200);
  return out || `${app.name} is ${status}`;
}

// Email content for an alert (pure, unit-tested): the subject from the
// channel's template, over the report a relayed event's email shows (#534) —
// the subject and its status in the band, what happened, the facts, a button
// to the app — dated in the site's own zone.
export function buildEmailMessage(
  event: AlertEvent,
  app: AlertApp,
  at: number,
  subjectTemplate = "",
  site?: AlertSite
): { subject: string; text: string; html: string } {
  const { title, status } = describeAlert(event, app);
  // A warning's subject leads with its detail, and so does any event that
  // carries one (a widget's, #539); a custom template still wins.
  const subject =
    event.type === "warning" || event.type === "cleared" || event.detail
      ? renderSubject(subjectTemplate || title, app, status)
      : renderSubject(subjectTemplate, app, status);
  return buildNotificationEmail(alertNotification(event, app), alertContext(at, site), subject);
}

function jsonReq(url: string, payload: unknown): AlertRequest {
  return {
    url,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  };
}

const ALERT_TIMEOUT_MS = 5000;

// The one line, for the services without a webhook-style payload
// (Telegram, Gotify, Pushover) on a channel whose Full report switch is off:
// a title, a body for services that show the title separately, the whole
// text for those that don't, an optional link, and how urgent it is. With
// the switch on they get the report (#534, buildReportRequest below).
export type PlainMessage = {
  title: string;
  body: string;
  text: string;
  url?: string;
  level: "down" | "warning" | "up" | "info";
};

export function plainAlert(event: AlertEvent, app: AlertApp): PlainMessage {
  const { title, emoji } = describeAlert(event, app);
  const body = `${emoji} ${title}`;
  const level = event.type === "down" || event.type === "warning" ? event.type : "up";
  return { title, body, text: body, url: app.url.trim() || undefined, level };
}

export function plainNotification(c: NotificationContent): PlainMessage {
  const detail = c.body?.trim() ?? "";
  return {
    title: c.title,
    body: detail || c.title,
    text: [c.title, detail].filter(Boolean).join("\n"),
    url: c.url?.trim() || undefined,
    level: "info",
  };
}

// Gotify sets no cap of its own; its body gets this bound, counted as
// characters, with the link appended whole.
const MAX_TEXT = 3500;

// Telegram caps a message at 4,096 characters, counted as UTF-16 units (an
// emoji is two), and refuses a longer one outright.
const TELEGRAM_MAX_TEXT = 4096;

// `s` cut to at most `max` UTF-16 units, as Telegram counts, ending in an
// ellipsis. The cut steps back off a high surrogate so an emoji is never
// split in two (#433); clipChars is the same cut counted in characters.
function clipUnits(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = Math.max(max - 1, 0);
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end)}…`;
}

// Telegram's text for `words` and an optional `link`, shaped as Discord's is
// (discordPayload): the words get the cap less the link and its newline, so
// the link stays whole however long the words run (#441) — the words used to
// be cut to a fixed 3,500 units with the link appended after, and a link
// near the 2,048-unit bound a relayed one may reach carried the message past
// the cap. Only a link too long to leave any room is cut with the words.
function telegramText(words: string, link: string): string {
  const room = TELEGRAM_MAX_TEXT - (link ? link.length + 1 : 0);
  return link && room > 0
    ? [clipUnits(words, room), link].filter(Boolean).join("\n")
    : clipUnits([words, link].filter(Boolean).join("\n"), TELEGRAM_MAX_TEXT);
}

const withLink = (s: string, url?: string) => (url ? `${s}\n${url}` : s);

// The channels a PlainMessage goes to.
type ServiceChannel = Pick<AlertChannel, "url" | "token" | "chatId" | "userKey"> & {
  type: "telegram" | "gotify" | "pushover";
};

// Shape a message into the request one of the native services expects (#291).
// Pure, so each service's payload is unit-tested.
export function buildServiceRequest(ch: ServiceChannel, m: PlainMessage): AlertRequest {
  switch (ch.type) {
    case "telegram":
      // Plain text: no parse_mode, so names with * or _ need no escaping.
      return jsonReq(`https://api.telegram.org/bot${ch.token.trim()}/sendMessage`, {
        chat_id: ch.chatId.trim(),
        text: telegramText(m.text, m.url ?? ""),
        disable_web_page_preview: true,
      });
    case "gotify":
      return {
        url: `${ch.url.trim().replace(/\/+$/, "")}/message`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Gotify-Key": ch.token.trim() },
          body: JSON.stringify({
            title: m.title,
            message: withLink(clipChars(m.body, MAX_TEXT), m.url),
            priority: m.level === "down" ? 8 : m.level === "warning" ? 6 : 5,
          }),
        },
      };
    case "pushover":
    default: {
      // Pushover's caps count characters: 250 for the title, 1,024 for the
      // message. Cut by characters too, so neither ends in half an emoji.
      const form = new URLSearchParams({
        token: ch.token.trim(),
        user: ch.userKey.trim(),
        title: clipChars(m.title, 250),
        message: clipChars(m.body, 1024),
        priority: m.level === "down" ? "1" : "0",
      });
      if (m.url && /^https?:\/\//i.test(m.url)) form.set("url", m.url.slice(0, 512));
      return {
        url: "https://api.pushover.net/1/messages.json",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        },
      };
    }
  }
}

// --- Reports (#534) ---

// How urgent a message is, for the services that take a priority: an
// alert's own event, and nothing more than usual for a relayed one.
type Urgency = PlainMessage["level"];

// A header's value as fetch will take it: ASCII as written, anything else
// in the RFC 2047 form ntfy reads (#561), so a title with an accent or an
// emoji arrives instead of being left out. A line break never gets in: it
// would end the header.
function headerText(s: string): string {
  const line = s.replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7E]*$/.test(line) ? line : `=?UTF-8?B?${Buffer.from(line, "utf8").toString("base64")}?=`;
}

// A URL as a header's value: http(s) only, non-ASCII percent-encoded.
function headerUrl(url: string | undefined): string | undefined {
  if (!isHttp(url)) return undefined;
  try {
    return new URL(url).href;
  } catch {
    return undefined;
  }
}

// ntfy takes a message of 4,096 bytes and turns a longer one into a file.
const NTFY_MAX_BYTES = 3800;
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

const NTFY_TAG: Record<Urgency, string | undefined> = {
  down: "red_circle",
  warning: "warning",
  up: "green_circle",
  info: undefined,
};

// The title a service with a title field shows: a relayed event's subject
// line, an alert's own title.
const reportTitle = (c: NotificationContent, ctx: NotificationContext) => buildSubject(c, ctx.options?.subjectPrefix);

// The image Pushover is handed with a message: CtrlCenter fetches it, as
// Pushover takes no URL.
export type PosterImage = { bytes: Uint8Array; type: string };

// The report as one of the direct services shows it natively (#534): a
// Discord embed, Slack blocks, Markdown for ntfy and Gotify, HTML for
// Telegram and Pushover, each with the poster the way the service takes
// one. Pure, so each payload is unit-tested.
export function buildReportRequest(
  ch: Pick<AlertChannel, "type" | "format" | "url" | "token" | "chatId" | "userKey">,
  c: NotificationContent,
  ctx: NotificationContext,
  urgency: Urgency = "info",
  image?: PosterImage
): AlertRequest {
  const sheet = sheetOf(c);
  const link = isHttp(sheet.link?.url) ? sheet.link.url : undefined;
  const poster = pushPoster(c, ctx);
  switch (ch.type) {
    case "telegram": {
      const api = `https://api.telegram.org/bot${ch.token.trim()}`;
      const chat_id = ch.chatId.trim();
      const { text, photo } = telegramReport(c, ctx);
      const message = jsonReq(`${api}/sendMessage`, {
        chat_id,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
      // Telegram fetches the photo itself, and answers 400 when it can't:
      // the report then goes as a message.
      return photo
        ? {
            ...jsonReq(`${api}/sendPhoto`, { chat_id, photo: photo.url, caption: photo.caption, parse_mode: "HTML" }),
            unattached: message,
          }
        : message;
    }
    case "gotify": {
      const click = headerUrl(link);
      return {
        url: `${ch.url.trim().replace(/\/+$/, "")}/message`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Gotify-Key": ch.token.trim() },
          body: JSON.stringify({
            title: reportTitle(c, ctx),
            message: buildNotificationMarkdown(c, ctx, { max: MAX_TEXT }),
            priority: urgency === "down" ? 8 : urgency === "warning" ? 6 : 5,
            extras: {
              "client::display": { contentType: "text/markdown" },
              ...(click || poster
                ? {
                    "client::notification": {
                      ...(click ? { click: { url: click } } : {}),
                      ...(poster ? { bigImageUrl: poster } : {}),
                    },
                  }
                : {}),
            },
          }),
        },
      };
    }
    case "pushover": {
      const fields: Record<string, string> = {
        token: ch.token.trim(),
        user: ch.userKey.trim(),
        title: clipChars(reportTitle(c, ctx), 250),
        message: pushoverReport(c, ctx),
        html: "1",
        priority: urgency === "down" ? "1" : "0",
      };
      if (link && link.length <= 512) {
        fields.url = link;
        fields.url_title = clipChars(sheet.link?.label ?? "Open", 100);
      }
      const url = "https://api.pushover.net/1/messages.json";
      const bare: AlertRequest = {
        url,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams(fields).toString(),
        },
      };
      if (!image) return bare;
      // With the poster the form is multipart; fetch writes its header.
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      form.set("attachment", new Blob([image.bytes as BlobPart], { type: image.type }), "poster");
      return { url, init: { method: "POST", body: form }, unattached: bare };
    }
    case "webhook":
    default:
      switch (ch.format) {
        case "discord":
          return jsonReq(ch.url.trim(), discordReport(c, ctx));
        case "slack":
          return jsonReq(ch.url.trim(), slackReport(c, ctx));
        case "ntfy":
        default: {
          const click = headerUrl(link);
          const attach = headerUrl(poster);
          const tag = NTFY_TAG[urgency];
          return {
            url: ch.url.trim(),
            init: {
              method: "POST",
              headers: {
                Title: headerText(reportTitle(c, ctx)),
                Markdown: "yes",
                Priority: urgency === "down" ? "high" : "default",
                ...(tag ? { Tags: tag } : {}),
                ...(click ? { Click: click } : {}),
                ...(attach ? { Attach: attach } : {}),
              },
              body: buildNotificationMarkdown(c, ctx, { max: NTFY_MAX_BYTES, size: bytes }),
            },
          };
        }
      }
  }
}

// The Apprise API's /notify request (#532): it fans out to whatever services
// its URL (a stateless /notify or a saved /notify/<key>) points at, turning
// the Markdown into each one's own formatting, and fetches the poster to
// forward when there is one. Should the server refuse that, the same
// message goes again without it.
export function buildAppriseRequest(url: string, m: AppriseMessage): AlertRequest {
  const { attach, ...message } = m;
  const bare = jsonReq(url.trim(), { ...message, format: "markdown" });
  return attach ? { ...jsonReq(url.trim(), { ...message, format: "markdown", attach }), unattached: bare } : bare;
}

// One thing to deliver: an alert about its subject, or a relayed
// notification.
type Outgoing =
  | { kind: "alert"; event: AlertEvent; subject: AlertSubject; at: number; site?: AlertSite }
  | { kind: "notification"; content: NotificationContent; ctx: NotificationContext };

// Either as the report the renderers read, with how urgent it is.
function reportOf(out: Outgoing): { content: NotificationContent; ctx: NotificationContext; urgency: Urgency } {
  if (out.kind === "notification") return { content: out.content, ctx: out.ctx, urgency: "info" };
  const { type } = out.event;
  return {
    content: alertNotification(out.event, out.subject),
    ctx: alertContext(out.at, out.site),
    urgency: type === "down" || type === "warning" ? type : "up",
  };
}

// The HTTP request for one channel and one message (every type but email,
// which deliver() sends over SMTP). `image` is the poster deliver() fetched
// for a Pushover channel.
function requestFor(ch: AlertChannel, out: Outgoing, image?: PosterImage): AlertRequest {
  if (ch.type === "email") throw new Error("an email channel sends over SMTP");
  if (sendsReports(ch)) {
    const { content, ctx, urgency } = reportOf(out);
    return ch.type === "apprise"
      ? buildAppriseRequest(ch.url, appriseNotification(content, ctx, { tmdbLink: ch.tmdbLink }))
      : buildReportRequest(ch, content, ctx, urgency, image);
  }
  switch (ch.type) {
    case "webhook": {
      const url = ch.url.trim();
      return out.kind === "alert"
        ? buildAlertRequest(ch.format, url, out.event, out.subject, out.at)
        : buildNotificationRequest(ch.format, url, out.content);
    }
    case "telegram":
    case "gotify":
    case "pushover":
      return buildServiceRequest(
        { ...ch, type: ch.type },
        out.kind === "alert" ? plainAlert(out.event, out.subject) : plainNotification(out.content)
      );
    case "apprise":
      throw new Error("an Apprise channel always sends the report");
  }
}

// One channel's delivery outcome, reported so a test can show it. `detail` is a
// short human string: for an HTTP channel, the status ("HTTP 204" / "HTTP 404")
// or the network errorReason on a throw; for email, "sent" or the errorReason.
export type ChannelResult = { ok: boolean; detail: string };

// Fire one request, time-boxed, and report the outcome instead of throwing so
// both the poller (which logs) and the test path (which shows the result) share
// the exact same request logic. Through serviceFetch, so a redirect is
// followed only on the same host (#402): fetch's own following keeps a custom
// header across hosts, and Gotify's app token rides in X-Gotify-Key, so a
// Gotify URL that answered 307/308 to another host handed the token to it. A
// refused redirect is the channel's result, as a failed status would be.
async function fire(req: AlertRequest): Promise<ChannelResult & { status?: number }> {
  try {
    const res = await serviceFetch(req.url, req.init, ALERT_TIMEOUT_MS);
    return { ok: res.ok, detail: `HTTP ${res.status}`, status: res.status };
  } catch (e) {
    return { ok: false, detail: e instanceof ServiceError ? e.message : errorReason(e) };
  }
}

// The answers that mean the attachment itself was refused, before anything
// went out (#532): the Apprise API says 400 when it can't fetch one, or has
// attachments turned off, and a proxy in front of it 413 to a body it finds
// too large; Telegram says 400 to a photo it can't fetch, and Pushover a 4xx
// of the two to an image it won't take (#534). A 424 means some service
// already took the message, so it is never sent twice.
const REFUSED_ATTACHMENT = new Set([400, 413]);

// Channels already told, once a process, that their server refuses the
// poster, so a server set never to take one doesn't log every event.
const refusedOnce = new Set<string>();

// Send a request, and its unattached twin should the attachment be refused.
async function runRequest(req: AlertRequest, channel = ""): Promise<ChannelResult> {
  const first = await fire(req);
  if (first.ok || !req.unattached || first.status === undefined || !REFUSED_ATTACHMENT.has(first.status)) {
    return { ok: first.ok, detail: first.detail };
  }
  const second = await fire(req.unattached);
  if (!second.ok) return { ok: false, detail: second.detail };
  if (channel && !refusedOnce.has(channel)) {
    refusedOnce.add(channel);
    log.warn("alert channel refused the poster; sent without it", { channel, reason: first.detail });
  }
  return { ok: true, detail: `${second.detail}, without the poster: ${first.detail} with it` };
}

// Build a time-boxed SMTP transport. nodemailer is imported lazily so it never
// lands in a client/edge bundle and only loads inside the Node poller /
// webhook route.
async function makeTransport(cfg: SmtpConfig) {
  const { default: nodemailer } = await import("nodemailer");
  const pass = resolveSecret("CTRLCENTER_SMTP_PASS", cfg.pass);
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass } : undefined,
    connectionTimeout: ALERT_TIMEOUT_MS,
    greetingTimeout: ALERT_TIMEOUT_MS,
    socketTimeout: ALERT_TIMEOUT_MS,
  });
}

async function runEmail(cfg: SmtpConfig, out: Outgoing): Promise<ChannelResult> {
  try {
    const transport = await makeTransport(cfg);
    const { subject, text, html } =
      out.kind === "alert"
        ? buildEmailMessage(out.event, out.subject, out.at, cfg.subject, out.site)
        : buildNotificationEmail(out.content, out.ctx);
    await transport.sendMail({ from: cfg.from, to: cfg.to, subject, text, html });
    return { ok: true, detail: "sent" };
  } catch (e) {
    return { ok: false, detail: errorReason(e) };
  }
}

// Where a poster CtrlCenter fetches itself may come from: the hosts the
// parsers already hold every poster to (POSTER_HOSTS, lib/webhooks.ts,
// #623), checked again here before any fetch.
const POSTER_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

// The poster's bytes, for the one service that takes no URL (Pushover).
// Undefined for anything but a small image from a host above: the message
// then goes without it. Never throws.
export async function fetchPoster(url: string | undefined): Promise<PosterImage | undefined> {
  try {
    if (!url) return undefined;
    const at = new URL(url);
    if (at.protocol !== "https:" || !POSTER_HOSTS.has(at.hostname)) return undefined;
    const res = await serviceFetch(at.href, {}, ALERT_TIMEOUT_MS);
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !POSTER_TYPES.has(type)) {
      void res.body?.cancel().catch(() => {});
      return undefined;
    }
    const body = await readCappedBytes(res, PUSHOVER_ATTACHMENT_MAX);
    return body && body.length > 0 ? { bytes: body, type } : undefined;
  } catch {
    return undefined;
  }
}

// Deliver to one channel. Never throws.
async function deliver(ch: AlertChannel, out: Outgoing, label = ""): Promise<ChannelResult> {
  if (ch.type === "email") return runEmail(ch.smtp, out);
  let image: PosterImage | undefined;
  if (ch.type === "pushover" && sendsReports(ch)) {
    const { content, ctx } = reportOf(out);
    image = await fetchPoster(pushPoster(content, ctx));
  }
  return runRequest(requestFor(ch, out, image), label);
}

// Deliver best-effort: a failed or slow channel must never disturb the poller
// or the webhook response, so failures are swallowed, but logged so an
// undelivered alert can be traced. Only the host is logged: Telegram's URL
// carries the bot token.
async function deliverLogged(ch: AlertChannel, label: string, out: Outgoing): Promise<void> {
  const result = await deliver(ch, out, label);
  if (result.ok) return;
  log.warn("alert channel failed", {
    channel: label,
    host: ch.type === "email" ? ch.smtp.host : hostOf(requestFor(ch, out).url),
    reason: result.detail,
  });
}

// The summary a quiet channel is owed goes out through the relay, which
// reads the config afresh (lib/webhook-relay.ts). Loaded when it is needed:
// the relay imports this module.
const sendHeld = async (c: NotificationContent, channel: string) => (await import("./webhook-relay")).relayHeld(c, channel);

// Deliver to a channel, unless its quiet hours hold this kind of event
// right now (#541, lib/quiet-hours.ts): the event then waits in the burst
// merger's store (lib/webhook-digest.ts) and goes out with whatever else
// the channel held, as one summary when the window ends — or, on a channel
// set to drop them, goes nowhere. An event the store has no room to hold is
// sent after all. A test or a sample never comes this way: it is sent
// whatever the hour.
async function deliverOrHold(ch: AlertChannel, label: string, out: Outgoing, kind: QuietKind, timeZone: string): Promise<void> {
  const due = quietUntil(ch, kind, Date.now(), timeZone);
  if (due === null) return deliverLogged(ch, label, out);
  if (ch.quiet.drop) {
    log.info("quiet hours: event dropped", { channel: label, kind });
    return;
  }
  if (!holdUntil(reportOf(out).content, { channel: ch.id, due, send: sendHeld })) return deliverLogged(ch, label, out);
  log.info("quiet hours: event held", { channel: label, kind, until: new Date(due).toISOString() });
}

// Relay one free-form notification (#204) out to every active channel that
// takes inbound webhook events. A no-op when there's none; the caller checks
// anyChannelReady first to answer clearly. `ctx` dates the email and names the
// site in its footer; the webhook route passes the site's own settings.
export async function sendNotification(
  config: AlertConfig,
  c: NotificationContent,
  ctx: NotificationContext = { at: Date.now(), timeZone: "UTC", siteTitle: "CtrlCenter" },
  // Which active channels take it: inbound webhook events by default; the
  // security notifications (#368) pick by the channel's own switch.
  takes: (ch: AlertChannel) => boolean = (ch) => ch.onWebhooks,
  // What kind it is to a channel's quiet hours (#541).
  kind: QuietKind = "webhooks"
): Promise<void> {
  const channels = activeChannels(config).filter(takes);
  const name = channelNamer(config.channels);
  await Promise.all(
    channels.map((ch) => deliverOrHold(ch, name(ch), { kind: "notification", content: c, ctx }, kind, ctx.timeZone))
  );
}

// Send one channel what it held through its quiet hours (#541), now they are
// over: to that channel alone, whatever the hour, and nowhere when it has
// been removed or switched off meanwhile.
export async function sendToChannel(config: AlertConfig, channelId: string, c: NotificationContent, ctx: NotificationContext): Promise<void> {
  const ch = activeChannels(config).find((x) => x.id === channelId);
  if (!ch) {
    log.info("quiet hours: summary dropped, its channel is gone or off", { channel: channelId });
    return;
  }
  await deliverLogged(ch, channelNamer(config.channels)(ch), { kind: "notification", content: c, ctx });
}

// Whether any channel would receive a relayed notification: the webhook route
// uses this to say clearly when there's nowhere to send.
export function anyChannelReady(config: AlertConfig): boolean {
  return activeChannels(config).some((ch) => ch.onWebhooks);
}

// The apps' down/up state is held on globalThis so the poller and any other
// module graph share one instance (same reason as the status history store).
// Their warnings are kept in lib/alert-state.ts, which outlasts a restart.
const g = globalThis as unknown as {
  __ctrlcenterAlertState?: Map<string, AppAlertState>;
};

// A warning entry as alert-state.json holds it.
function isWarnState(v: unknown): v is WarnState {
  const w = v as WarnState | null;
  return (
    !!w &&
    typeof w === "object" &&
    typeof w.lastSent === "number" &&
    Number.isFinite(w.lastSent) &&
    (w.failed === undefined || typeof w.failed === "boolean")
  );
}

// The state to resume from after a restart, from each app's run of failed
// checks before it (#391). A run shorter than `confirmations` is still
// counting, so the next failure can confirm it; only a run long enough to
// have alerted counts as down, so a restart doesn't re-alert it.
export function seedState(
  priorStreaks: Map<string, number>,
  confirmations: number
): Map<string, AppAlertState> {
  const need = Math.max(1, Math.floor(confirmations));
  const m = new Map<string, AppAlertState>();
  for (const [id, downStreak] of priorStreaks) {
    m.set(id, { confirmed: downStreak >= need ? "down" : "up", downStreak });
  }
  return m;
}

export type TestResult = ChannelResult & { id: string; label: string };

// Send a synthetic "down" alert through the real delivery path so the admin
// can check a channel without waiting for a real outage. With `channelId`,
// that one channel is tested even while switched off (it's being set up);
// without, every active one. Ignores `config.enabled`: the master switch gates
// the poller, not the admin's test. Channels missing a required field are
// skipped; the form says what's missing. Never throws.
export async function sendTestAlert(
  config: AlertConfig,
  channelId?: string,
  site?: AlertSite
): Promise<{ results: TestResult[] }> {
  const channels =
    channelId === undefined
      ? activeChannels(config)
      : config.channels.filter((ch) => ch.id === channelId && channelReady(ch));
  // A distinctly-named app so the notification reads "🔴 CtrlCenter test alert
  // is down": unmistakably a test, yet the real down-path formatting (ntfy
  // priority/tags, the email subject template, etc.).
  const out: Outgoing = {
    kind: "alert",
    event: { id: "test", type: "down" },
    subject: { kind: "app", id: "test", name: "CtrlCenter test alert", url: "" },
    at: Date.now(),
    site,
  };
  const name = channelNamer(config.channels);
  const results = await Promise.all(
    channels.map(async (ch) => ({ id: ch.id, label: name(ch), ...(await deliver(ch, out)) }))
  );
  return { results };
}

// Send a sample inbound-webhook event (#347, lib/notification-samples.ts)
// through the real delivery path, so the admin can see the report options
// land in a mailbox or a chat without waiting for Sonarr. Same channel choice as sendTestAlert, narrowed to the channels
// that take inbound webhooks when none is named; the saved report options
// apply, as a real event's would, the season sample is merged or single by
// the saved burst window, and each service's saved Application URL is its
// sample's link (#436). Goes straight to the channels — never held in the
// burst store — and ignores `alerts.enabled` like the test. Never throws.
export async function sendSampleNotification(
  settings: Pick<Settings, "alerts" | "webhooks" | "title" | "timezone">,
  sample: SampleId,
  channelId?: string
): Promise<{ results: TestResult[] }> {
  const { alerts, webhooks } = settings;
  const channels =
    channelId === undefined
      ? activeChannels(alerts).filter((ch) => ch.onWebhooks)
      : alerts.channels.filter((ch) => ch.id === channelId && channelReady(ch));
  const out: Outgoing = {
    kind: "notification",
    content: sampleNotification(sample, {
      digest: webhooks.digestSeconds > 0,
      scope: webhooks.digestScope,
      urls: { sonarr: webhooks.sonarr.url, radarr: webhooks.radarr.url, seerr: webhooks.seerr.url },
    }),
    ctx: {
      at: Date.now(),
      timeZone: settings.timezone,
      siteTitle: settings.title,
      options: reportOptions(webhooks),
    },
  };
  const name = channelNamer(alerts.channels);
  const results = await Promise.all(
    channels.map(async (ch) => ({ id: ch.id, label: name(ch), ...(await deliver(ch, out)) }))
  );
  return { results };
}

// One event about its subject, as a source hands it to dispatchAlerts.
export type SubjectAlert = { event: AlertEvent; subject: AlertSubject };

// Send each event to every active channel whose event switches and filter
// take its subject (#559): the one way out for every source of alerts, so
// each is delivered, filtered and logged alike. A no-op while alerts are off.
export async function dispatchAlerts(
  config: AlertConfig,
  alerts: SubjectAlert[],
  at = Date.now(),
  // The site's title and zone, for the report's footer.
  site?: AlertSite
): Promise<void> {
  if (!config.enabled || alerts.length === 0) return;
  const channels = activeChannels(config);
  const name = channelNamer(config.channels);
  await Promise.all(
    alerts.flatMap(({ event, subject }) => {
      const targets = channels.filter((ch) => wantsAlert(ch, event.type, subject));
      log.info("alert firing", {
        [subject.kind]: subject.name,
        event: event.type,
        channels: targets.map(name).join(", ") || "none",
      });
      const out: Outgoing = { kind: "alert", event, subject, at, site };
      return targets.map((ch) => deliverOrHold(ch, name(ch), out, quietKindOf(event.type), site?.timeZone ?? "UTC"));
    })
  );
}

// Called by the poller each tick. `priorStreaks` is each app's run of failed
// checks from BEFORE this tick (from history), used once to seed the in-memory
// state so a restart neither re-alerts an app that was already down nor loses
// a down still being confirmed (#391). No-op when
// alerts are off or no channel is active. Each transition (and warning) goes
// to every channel whose event and app filters take it.
export async function processAlerts(
  results: { id: string; up: boolean; warning?: string }[],
  apps: { id: string; name: string; url: string }[],
  config: AlertConfig,
  priorStreaks: Map<string, number>,
  site?: AlertSite,
  // How long each app that just came back had been down, in seconds (#566):
  // from the status history, which keeps an outage's start across a restart.
  downtimes?: Map<string, number>
): Promise<void> {
  if (!config.enabled) return;
  if (activeChannels(config).length === 0) return;
  g.__ctrlcenterAlertState ??= seedState(priorStreaks, config.confirmations);
  // Recoveries are always computed; each channel decides whether it wants them.
  const { next, events } = evaluateTransitions(g.__ctrlcenterAlertState, results, {
    confirmations: config.confirmations,
    notifyOnRecovery: true,
  });
  g.__ctrlcenterAlertState = next;
  for (const event of events) {
    const downtime = event.type === "up" ? downtimes?.get(event.id) : undefined;
    if (downtime !== undefined) event.downtime = downtime;
  }
  // Warnings keep their own state (#310), saved beside the config (#559) so a
  // restart neither announces an app still warning once more nor restarts
  // its daily reminder. An app no longer monitored takes its warning along.
  const at = Date.now();
  await loadAlertState();
  const warned = evaluateWarnings(readBook("warnings", isWarnState), results, at);
  const monitored = new Set(apps.map((a) => a.id));
  for (const id of warned.next.keys()) if (!monitored.has(id)) warned.next.delete(id);
  writeBook("warnings", warned.next);
  events.push(...warned.events);
  const byId = new Map(apps.map((a) => [a.id, a]));
  await dispatchAlerts(
    config,
    events.flatMap<SubjectAlert>((event) => {
      const app = byId.get(event.id);
      return app ? [{ event, subject: { kind: "app", id: app.id, name: app.name, url: app.url } }] : [];
    }),
    at,
    site
  );
}
