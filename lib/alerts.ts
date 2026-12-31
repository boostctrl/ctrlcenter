import type { AlertChannel, AlertConfig, AlertType, Integration, Settings, SmtpConfig } from "./schema";
import {
  activeChannels,
  channelNamer,
  channelReady,
  sendsReports,
  wantsAlert,
  whyNotAlert,
  type AlertSubject,
  type AlertSubjectKind,
} from "./alert-channels";
import { loadAlertState, readBook, writeBook } from "./alert-state";
import { GAVE_UP, HELD, TOO_MANY, deliveryRecordsWritten, recordDelivery } from "./delivery-log";
import { KEPT_FOR_MS, RECENT_PER_CHANNEL, type DeliveryOutcome } from "./delivery-log-shape";
import { failing, workingFor } from "./failure-log";
import { log, hostOf, errorReason } from "./log";
import { failureReason, PORT_REFUSED, reasonInSentence } from "./check-failure";
import { expandEnvRefs, resolveSecret } from "./secrets";
import { readCappedBytes } from "./fetch-body";
import { REDIRECTED_AWAY, ServiceError, serviceFetch } from "./services/http";
import { siteLink } from "./urls";
import type { OpenableApp } from "./integration-open";
import { formatInZone, normalizeIntlSpaces, timeOpts, type TimeFormat } from "./datetime";
import {
  POSTER_HOSTS,
  mergeLate,
  namesEach,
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
import { sampleNotification, sampleUrls, type SampleId } from "./notification-samples";
import { quietKindOf, quietUntil } from "./quiet-hours";
import { holdUntil, likeTogether } from "./webhook-digest";
import type { QuietKind } from "./schema";
import { sendsAlike } from "./reauth-targets";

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
// the email subject with its title. `missed` is set on a recovery that
// stands in for a down alert a channel never got (#565): the outage's span
// in the site's zone ("from 10:02 AM to 10:07 AM"), so the one note reads
// "Plex was down from 10:02 AM to 10:07 AM".
export type AlertEvent = {
  id: string;
  type: AlertEventType;
  detail?: string;
  // Why an app's check got no answer (#666), on its down alert: a reason
  // from the fixed list in check-failure.ts. Its own field, not `detail`, so
  // the alert keeps its "is down" title and subject.
  reason?: string;
  downtime?: number;
  missed?: string;
  facts?: ReportFact[];
  headline?: string;
  // The ids of the things one message about several is about.
  covers?: string[];
  // What it is to a channel's quiet hours, where its type doesn't say: a
  // warning that the power's gone is an outage to them, and so is its clearing
  // (#1419). Which channels it goes to is still its type's to say.
  quiet?: QuietKind;
  // What its report calls it in place of "Warning": "On battery power".
  as?: string;
  // Its words open with a thing's own name, which stays as it's written.
  named?: boolean;
  // A channel's Send test (#291): a down alert, so it arrives as an outage
  // would, in words that say it's a test (#875: "🔴 CtrlCenter test alert
  // is down" under "Service down" read as a real one).
  test?: boolean;
};

// Per-app state carried between ticks. `confirmed` is the last state we've
// committed to (and alerted on); `downStreak` counts consecutive failed polls so
// a single blip doesn't trip the `confirmations` threshold.
// `told`: the channels that already have a note of its recovery, made while no
// channel was on (processAlerts). `resumed`: down since before a restart, and
// not checked yet since.
export type AppAlertState = { confirmed: "up" | "down" | null; downStreak: number; told?: string[]; resumed?: boolean };

// Pure transition step: given the prior per-app state and this tick's up/down
// results, return the next state and the alerts to fire. An app is declared
// "down" only after `confirmations` consecutive failures; recovery fires when a
// confirmed-down app reads up again (when notifyOnRecovery). Initial state
// (`confirmed: null`) never fires a recovery — only a real down→up does.
export function evaluateTransitions(
  prev: Map<string, AppAlertState>,
  results: { id: string; up: boolean; reason?: string }[],
  opts: { confirmations: number; notifyOnRecovery: boolean }
): { next: Map<string, AppAlertState>; events: AlertEvent[] } {
  const confirmations = Math.max(1, Math.floor(opts.confirmations));
  const next = new Map(prev);
  const events: AlertEvent[] = [];
  for (const r of results) {
    const cur = next.get(r.id) ?? { confirmed: null, downStreak: 0 };
    // Down again after a recovery some were told of: an outage of its own.
    const anew = cur.told !== undefined && !r.up;
    let confirmed = anew ? "up" : cur.confirmed;
    let downStreak = anew ? 0 : cur.downStreak;
    if (r.up) {
      downStreak = 0;
      if (confirmed === "down" && opts.notifyOnRecovery) {
        events.push({ id: r.id, type: "up" });
      }
      confirmed = "up";
    } else {
      downStreak += 1;
      if (confirmed !== "down" && downStreak >= confirmations) {
        events.push({ id: r.id, type: "down", ...(r.reason ? { reason: r.reason } : {}) });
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
export type AlertApp = { name: string; url: string; kind?: AlertSubjectKind; here?: boolean };
// `unattached` is the same message without its attachment, sent when the
// server refuses the attachment itself (an Apprise poster, #532).
// `fanOut`: a server that passes it on to services of its own (Apprise), so
// one that timed out may still have sent it on, and it isn't sent twice
// (#655).
export type AlertRequest = { url: string; init: RequestInit; unattached?: AlertRequest; fanOut?: boolean };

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
  if (event.test) return { title: `${app.name}: nothing is down`, emoji: "🔔", status: event.type, label: "Test" };
  switch (event.type) {
    case "down":
      return {
        title: detailed || (event.reason ? `${app.name} is down: ${reasonInSentence(event.reason)}` : `${app.name} is down`),
        emoji: "🔴",
        status: "down",
        // Something other than an app isn't a service that went down: a
        // widget past its critical threshold, say (#539).
        label: app.kind && app.kind !== "app" ? "Critical" : "Service down",
      };
    case "warning":
      return {
        title: detailed || `${app.name}: warning`,
        emoji: urgencyOf(event) === "down" ? "🔴" : "🟠",
        status: "warning",
        label: event.as ?? "Warning",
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
          (event.missed
            ? `${app.name} was down ${event.missed}`
            : event.downtime !== undefined
              ? `${app.name} recovered after about ${downtimeWords(event.downtime)}`
              : `${app.name} recovered`),
        emoji: "🟢",
        status: "up",
        label: "Recovered",
      };
  }
}

// What an alert's report says of the site that sent it: the title in its
// footer, the zone its time is told in, and its address, if it was given.
export type AlertSite = { title: string; timeZone: string; timeFormat: TimeFormat; url?: string };

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// An alert as the report every channel renders (#534), laid out as a
// relayed event's is: the subject and how it stands in the band, what
// happened as the headline, the facts its source knows, and a link to the
// app, or to where CtrlCenter shows what the alert is about.
export function alertSheet(event: AlertEvent, app: AlertApp): ReportSheet {
  const { title, label } = describeAlert(event, app);
  const url = app.url.trim();
  const headline = event.headline ?? event.detail ?? title;
  const urgency = urgencyOf(event);
  return {
    app: app.name,
    event: label,
    level: urgency === "down" ? "error" : urgency === "warning" ? "warning" : "success",
    headline: event.named ? headline : sentence(headline),
    summary: title,
    facts: event.facts ?? [],
    link: url
      ? { label: app.here || (app.kind && app.kind !== "app") ? "Open in CtrlCenter" : `Open ${app.name}`, url }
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
  timeFormat: site?.timeFormat ?? "12h",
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
            Priority: urgencyOf(event) === "down" ? "high" : "default",
            Tags: NTFY_TAG[urgencyOf(event)]!,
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
// that fits inside the cap. `onCut` hears that it was.
function clipChars(s: string, max: number, onCut?: () => void): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  onCut?.();
  return `${chars.slice(0, Math.max(max - 1, 0)).join("")}…`;
}

// Discord's payload for `words` and an optional `link`, shared by the uptime
// alerts and the relayed notifications (#433). No mention in the text may
// page anyone (#401): without allowed_mentions an "@everyone" in a relayed
// comment, or in a service's name, rang the admin's whole channel. Past the
// cap the words are cut and the link kept whole, as Telegram's are (#425);
// only a link too long to leave any room is cut with them.
function discordPayload(words: string, link: string, onCut?: () => void) {
  const room = DISCORD_MAX_CONTENT - (link ? Array.from(link).length + 1 : 0);
  const content =
    link && room > 0
      ? [clipChars(words, room, onCut), link].filter(Boolean).join("\n")
      : clipChars([words, link].filter(Boolean).join("\n"), DISCORD_MAX_CONTENT, onCut);
  return { content, allowed_mentions: { parse: [] } };
}

// Shape a notification into a request for the chosen channel — the counterpart
// to buildAlertRequest for events that aren't uptime transitions. Reuses each
// channel's body/header conventions so inbound events read like every other
// alert. Pure (no IO), so it's unit-tested directly. `onCut` hears that the
// channel's cap left some of it out (#1364).
export function buildNotificationRequest(
  type: AlertType,
  webhookUrl: string,
  c: NotificationContent,
  urgency: Urgency = "info",
  onCut?: () => void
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
        discordPayload(escapeMarkdown([c.title, c.body?.trim()].filter(Boolean).join("\n")), c.url?.trim() ?? "", onCut)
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
      // Not cut, but past this it arrives as a file.
      if (bytes(detail) > NTFY_MAX_BYTES) onCut?.();
      return {
        url: webhookUrl,
        init: {
          method: "POST",
          headers: {
            Title: headerText(c.title),
            ...(urgency === "down" ? { Priority: "high" } : {}),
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
  // carries one (a widget's, #539), and a test (#875); a custom template
  // still wins.
  const subject =
    event.type === "warning" || event.type === "cleared" || event.detail || event.test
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
  return { title, body, text: body, url: app.url.trim() || undefined, level: urgencyOf(event) };
}

export function plainNotification(c: NotificationContent, level: Urgency = "info"): PlainMessage {
  const detail = c.body?.trim() ?? "";
  return {
    title: c.title,
    body: detail || c.title,
    text: [c.title, detail].filter(Boolean).join("\n"),
    url: c.url?.trim() || undefined,
    level,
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
function clipUnits(s: string, max: number, onCut?: () => void): string {
  if (s.length <= max) return s;
  onCut?.();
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
function telegramText(words: string, link: string, onCut?: () => void): string {
  const room = TELEGRAM_MAX_TEXT - (link ? link.length + 1 : 0);
  return link && room > 0
    ? [clipUnits(words, room, onCut), link].filter(Boolean).join("\n")
    : clipUnits([words, link].filter(Boolean).join("\n"), TELEGRAM_MAX_TEXT, onCut);
}

const withLink = (s: string, url?: string) => (url ? `${s}\n${url}` : s);

// The channels a PlainMessage goes to.
type ServiceChannel = Pick<AlertChannel, "url" | "token" | "chatId" | "userKey"> & {
  type: "telegram" | "gotify" | "pushover";
};

// Shape a message into the request one of the native services expects (#291).
// Pure, so each service's payload is unit-tested. `onCut` as above.
export function buildServiceRequest(ch: ServiceChannel, m: PlainMessage, onCut?: () => void): AlertRequest {
  switch (ch.type) {
    case "telegram":
      // Plain text: no parse_mode, so names with * or _ need no escaping.
      return jsonReq(`https://api.telegram.org/bot${ch.token.trim()}/sendMessage`, {
        chat_id: ch.chatId.trim(),
        text: telegramText(m.text, m.url ?? "", onCut),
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
            message: withLink(clipChars(m.body, MAX_TEXT, onCut), m.url),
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
        message: clipChars(m.body, 1024, onCut),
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
// A warning that's an outage to quiet hours (a power cut, #1419) is as urgent
// as one: let through at night, it came without a sound.
const urgencyOf = ({ type, quiet }: AlertEvent): Urgency =>
  type === "down" || (type === "warning" && quiet === "outages") ? "down" : type === "warning" ? "warning" : "up";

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
  const bare: AlertRequest = { ...jsonReq(url.trim(), { ...message, format: "markdown" }), fanOut: true };
  return attach ? { ...jsonReq(url.trim(), { ...message, format: "markdown", attach }), unattached: bare, fanOut: true } : bare;
}

// One thing to deliver: an alert about its subject, or a relayed
// notification, which is as urgent as any news unless it says (`together`).
type Outgoing =
  | { kind: "alert"; event: AlertEvent; subject: AlertSubject; at: number; site?: AlertSite }
  | { kind: "notification"; content: NotificationContent; ctx: NotificationContext; urgency?: Urgency };

type AlertOutgoing = Extract<Outgoing, { kind: "alert" }>;

// Either as the report the renderers read, with how urgent it is.
function reportOf(out: Outgoing): { content: NotificationContent; ctx: NotificationContext; urgency: Urgency } {
  if (out.kind === "notification") return { content: out.content, ctx: out.ctx, urgency: out.urgency ?? "info" };
  return {
    content: alertNotification(out.event, out.subject),
    ctx: alertContext(out.at, out.site),
    urgency: urgencyOf(out.event),
  };
}

// The HTTP request for one channel and one message (every type but email,
// which deliver() sends over SMTP). `image` is the poster deliver() fetched
// for a Pushover channel; `onCut` hears that the channel's cap left some of
// a notification out.
function requestFor(ch: AlertChannel, out: Outgoing, image?: PosterImage, onCut?: () => void): AlertRequest {
  if (ch.type === "email") throw new Error("an email channel sends over SMTP");
  if (sendsReports(ch)) {
    const { content, urgency, ...of } = reportOf(out);
    const ctx = onCut ? { ...of.ctx, onCut } : of.ctx;
    return ch.type === "apprise"
      ? buildAppriseRequest(ch.url, appriseNotification(content, ctx, { tmdbLink: ch.tmdbLink }))
      : buildReportRequest(ch, content, ctx, urgency, image);
  }
  switch (ch.type) {
    case "webhook": {
      const url = ch.url.trim();
      return out.kind === "alert"
        ? buildAlertRequest(ch.format, url, out.event, out.subject, out.at)
        : buildNotificationRequest(ch.format, url, out.content, out.urgency, onCut);
    }
    case "telegram":
    case "gotify":
    case "pushover":
      return buildServiceRequest(
        { ...ch, type: ch.type },
        out.kind === "alert" ? plainAlert(out.event, out.subject) : plainNotification(out.content, out.urgency),
        onCut
      );
    case "apprise":
      throw new Error("an Apprise channel always sends the report");
  }
}

// One channel's delivery outcome, reported so a test can show it. `detail` is a
// short human string: for an HTTP channel, the status ("HTTP 204" / "HTTP 404")
// or the network errorReason on a throw; for email, "sent" or the errorReason.
export type ChannelResult = { ok: boolean; detail: string };

// A delivery's outcome, and whether trying again later could change it
// (#565). A network error, a timeout, a 5xx or a 429 may pass: the WAN
// coming back, a server restarting. A wrong address (404), a refused key
// (401, 403), a refused redirect or an address that isn't one won't. An
// Apprise 424 means some of its services already took the message, so it
// is never sent twice (runRequest below).
// `refused`: it got nowhere, and won't by being sent again, so it's kept
// until the channel works (#875). Not set where part of it may have gone out.
type Delivery = ChannelResult & { retry: boolean; refused?: boolean };
const retryableStatus = (s: number): boolean => s === 408 || s === 425 || s === 429 || (s >= 500 && s !== 501);
const PERMANENT_ERRORS = new Set([REDIRECTED_AWAY, "Too many redirects", "Set a valid http(s) URL"]);

// Why nothing reached a channel, and where it was going (#666): "Name not
// found (ntfy.lan)". The reason leads, as it follows a time or "Failed"
// everywhere it's shown, where "ntfy.lan: name not found" made a chain of
// colons (#1144). A channel's own URL is the reader's to change, so a port
// fetch refuses says what to do (#974): the whole URL again, as a saved one
// isn't shown. An app's check gets the plain reason: a camera on 554 cannot
// move, and its Help points at a TCP check.
const unreached = (reason: string, host: string): string =>
  `${reason} (${host})${reason === PORT_REFUSED ? ". Enter its URL again, with another port." : ""}`;

// Fire one request, time-boxed, and report the outcome instead of throwing so
// both the poller (which logs) and the test path (which shows the result) share
// the exact same request logic. Through serviceFetch, so a redirect is
// followed only on the same host (#402): fetch's own following keeps a custom
// header across hosts, and Gotify's app token rides in X-Gotify-Key, so a
// Gotify URL that answered 307/308 to another host handed the token to it. A
// refused redirect is the channel's result, as a failed status would be.
async function fire(req: AlertRequest): Promise<Delivery & { status?: number }> {
  try {
    const res = await serviceFetch(req.url, req.init, ALERT_TIMEOUT_MS);
    const retry = !res.ok && retryableStatus(res.status);
    return { ok: res.ok, detail: `HTTP ${res.status}`, status: res.status, retry, refused: !res.ok && !retry && !(req.fanOut && res.status === 424) };
  } catch (e) {
    const service = e instanceof ServiceError;
    // A server that passes it on may have done so before it stopped
    // answering: sending it again would send it twice (#655).
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    const reason = failureReason(e);
    // fetch refuses a port browsers block (9, 25, 6000) before it connects:
    // no try will ever pass, so it fails at once rather than queueing (#754).
    const refused = (service && PERMANENT_ERRORS.has(e.message)) || reason === PORT_REFUSED;
    return {
      ok: false,
      detail: service ? e.message : timedOut ? "Timed out" : reason ? unreached(reason, hostOf(req.url)) : errorReason(e),
      retry: !refused && !(timedOut && req.fanOut),
      refused,
    };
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
async function runRequest(req: AlertRequest, channel = ""): Promise<Delivery> {
  const first = await fire(req);
  if (first.ok || !req.unattached || first.status === undefined || !REFUSED_ATTACHMENT.has(first.status)) {
    return { ok: first.ok, detail: first.detail, retry: first.retry, refused: first.refused };
  }
  const second = await fire(req.unattached);
  if (!second.ok) return { ok: false, detail: second.detail, retry: second.retry, refused: second.refused };
  if (channel && !refusedOnce.has(channel)) {
    refusedOnce.add(channel);
    log.warn("alert channel refused the poster; sent without it", { channel, reason: first.detail });
  }
  return { ok: true, detail: `${second.detail}, without the poster: ${first.detail} with it`, retry: false };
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

async function runEmail(cfg: SmtpConfig, out: Outgoing): Promise<Delivery> {
  try {
    const transport = await makeTransport(cfg);
    const { subject, text, html } =
      out.kind === "alert"
        ? buildEmailMessage(out.event, out.subject, out.at, cfg.subject, out.site)
        : buildNotificationEmail(out.content, out.ctx);
    await transport.sendMail({ from: cfg.from, to: cfg.to, subject, text, html });
    return { ok: true, detail: "sent", retry: false };
  } catch (e) {
    const reason = mailReason(e);
    const retry = smtpRetryable(e);
    return { ok: false, detail: reason ? unreached(reason, `${cfg.host}:${cfg.port}`) : errorReason(e), retry, refused: !retry };
  }
}

// Why the mail server wasn't reached, in the same words as any channel's
// (#1144): it read "getaddrinfo ENOTFOUND smtp.example.com". nodemailer puts
// a code of its own over the system's, which it keeps beside it, and has one
// for each of its waits. What the server answered, a refused login say, is
// told as it said it.
function mailReason(e: unknown): string | null {
  const err = e as { originalCode?: unknown; timeoutType?: unknown } | null;
  if (err?.timeoutType && err.timeoutType !== "CONNECT_TIMEOUT") return "Timed out waiting for an answer";
  return failureReason(err?.originalCode ? { code: err.originalCode } : e);
}

// An SMTP server's 4xx is a "try later" and its 5xx a refusal; a refused
// login or address won't pass by itself. Anything else, a connection that
// failed or timed out, may (#565).
function smtpRetryable(e: unknown): boolean {
  const err = e as { responseCode?: unknown; code?: unknown } | null;
  if (typeof err?.responseCode === "number") return err.responseCode < 500;
  return err?.code !== "EAUTH" && err?.code !== "EENVELOPE";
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
async function deliver(ch: AlertChannel, out: Outgoing, label = ""): Promise<Delivery> {
  if (ch.type === "email") return runEmail(ch.smtp, out);
  let image: PosterImage | undefined;
  if (ch.type === "pushover" && sendsReports(ch)) {
    const { content, ctx } = reportOf(out);
    image = await fetchPoster(pushPoster(content, ctx));
  }
  return runRequest(requestFor(ch, out, image), label);
}

// Deliveries a channel couldn't take, kept to try again (#565). They are kept
// in alert-state.json, so a restart doesn't lose them, in the order they were
// meant to go out: a channel's alerts keep their order, so a down is never
// overtaken by its recovery. Each change reads the book, changes it and
// writes it back in one step, never across an await, so a retry in flight
// and a new failure can't undo each other.
type Pending = {
  channel: string;
  label: string;
  out: Outgoing;
  // What kind it is to the channel's quiet hours (#541), so a retry keeps
  // them (#655); absent on what an older version kept.
  quiet?: QuietKind;
  // When it was first meant to go out, and last tried (0: not yet).
  firstAt: number;
  lastTry: number;
  tries: number;
  reason: string;
  // Its channel couldn't take it, refused outright or for an hour (#875):
  // it's out of the queue, so nothing waits behind it, and it's tried once
  // each time it's `due`: when something else got through ("works"), such as
  // a test, or when its app came back ("news"). A test marks what's queued
  // too, in case its hour ends before the next round.
  kept?: boolean;
  due?: "works" | "news";
  // How many of those tries failed just after something else got through.
  strikes?: number;
  // It was in a message about several that may or may not have got there
  // (#1364), which is sent once more.
  unsure?: boolean;
  // How long CtrlCenter has been off since, for one that's only tried for its
  // hour (countStops).
  off?: number;
};
// Tried again for up to an hour, at the status-check interval; half a tick
// of slack, as the poller allows its own rounds (#401).
export const RETRY_FOR_MS = 60 * 60_000;
const RETRY_SLACK_MS = 30_000;
const triedFor = (p: Pending, now: number): number => now - p.firstAt - (p.off ?? 0);
// Bounded, so a long outage and a busy relay can't grow it without end.
export const MAX_PENDING = 200;
let pendingSeq = 0;

function isPending(v: unknown): v is Pending {
  const p = v as Pending | null;
  return (
    !!p &&
    typeof p === "object" &&
    typeof p.channel === "string" &&
    typeof p.label === "string" &&
    typeof p.firstAt === "number" &&
    typeof p.lastTry === "number" &&
    typeof p.tries === "number" &&
    typeof p.reason === "string" &&
    !!p.out &&
    typeof p.out === "object" &&
    (p.out.kind === "alert" || p.out.kind === "notification")
  );
}

const quietKind = (p: Pending): QuietKind => p.quiet ?? (p.out.kind === "alert" ? quietKindOf(p.out.event) : "webhooks");

const pendingBook = () => readBook("deliveries", isPending);
// A channel's waiting deliveries, oldest first (the book keeps insertion
// order: its keys are never integer-like).
const queueOf = (channel: string): [string, Pending][] => [...pendingBook()].filter(([, p]) => p.channel === channel && !p.kept);
const keptOf = (channel: string): [string, Pending][] => [...pendingBook()].filter(([, p]) => p.channel === channel && p.kept);

// What a delivery is about, as the channel's log names it (#567).
const titleOf = (out: Outgoing): string => reportOf(out).content.title;

// Keep a delivery to try again; returns its key, which ties it to its line
// in the channel's log.
function enqueue(
  ch: AlertChannel,
  label: string,
  out: Outgoing,
  now: number,
  reason: string,
  tried: boolean,
  quiet?: QuietKind,
  kept = false
): string {
  const book = pendingBook();
  const ref = `${now}-${++pendingSeq}`;
  book.set(ref, {
    channel: ch.id,
    label,
    out,
    firstAt: now,
    lastTry: tried ? now : 0,
    tries: tried ? 1 : 0,
    reason,
    ...(quiet ? { quiet } : {}),
    ...(kept ? { kept } : {}),
  });
  trimKept(book, ch.id);
  // Too many: the kept go first, whose lines already say they failed.
  for (const [key, p] of book) {
    if (book.size <= MAX_PENDING) break;
    if (p.kept) book.delete(key);
  }
  for (const [key, p] of book) {
    if (book.size <= MAX_PENDING) break;
    book.delete(key);
    log.warn("alert dropped: too many waiting to be tried again", { channel: p.label });
    void recordDelivery(p.channel, { at: now, what: titleOf(p.out), outcome: "dropped", detail: TOO_MANY, ref: key });
  }
  writeBook("deliveries", book);
  return ref;
}

// What a channel is kept, no more than its log lists, so a busy relay's
// aren't all sent at once: the oldest go.
function trimKept(book: Map<string, Pending>, channel: string): void {
  const kept = [...book].filter(([, p]) => p.channel === channel && p.kept);
  for (const [key] of kept.slice(0, Math.max(0, kept.length - RECENT_PER_CHANNEL))) book.delete(key);
}

// A member's email is theirs to put right, and nobody tests it: nothing is
// kept for it.
const keeps = (channel: string): boolean => !channel.startsWith(MEMBER_CHANNEL_PREFIX);

// One the channel won't take while it takes others isn't the channel's fault:
// it goes after failing this many times.
const KEPT_TRIES = 3;

// A channel that can't be reached is said once in the server's log, not for
// each alert that waits (#1497): when it starts, once an hour with how many
// are waiting, when nothing's tried any more, and when it's over. Its own log
// in Admin says what became of each. A mail server that can't be reached is
// one trouble, and not one for each member's email it sends.
const saysOf = (what: string) => ({ failed: `${what} failed`, still: `${what} still failing`, over: `${what} works again` });
const whose = (channel: string) => `channel ${channel}`;

function channelFailed(ch: AlertChannel, label: string, out: Outgoing, { retry, detail }: Pick<Delivery, "retry" | "detail">, now: number, last = false): void {
  const by = whose(ch.id);
  // Only the host: Telegram's URL carries the bot token.
  const host = ch.type === "email" ? ch.smtp.host : hostOf(requestFor(ch, out).url);
  failing({
    ...(retry && ch.type === "email"
      ? { key: `mail ${host}:${ch.smtp.port}`, says: saysOf("mail server"), where: { host } }
      : { key: `alert ${by}`, says: saysOf("alert channel"), where: { channel: label, host } }),
    reason: detail,
    now,
    settledMs: 0,
    first: retry && !last ? { then: "will try again for up to an hour" } : {},
    still: (all) => ({ waiting: [...pendingBook().values()].filter((p) => all.has(whose(p.channel))).length }),
    last,
    by,
  });
}

// Something got through, so what's kept for the channel is tried again
// (#875), from the next round: it waited for a test, and was left behind
// when the channel came right by itself.
function letGo(channel: string): void {
  const book = pendingBook();
  const kept = keptOf(channel);
  if (kept.length === 0) return;
  for (const [key, p] of kept) book.set(key, { ...p, due: "works" });
  writeBook("deliveries", book);
}

// What the channels still owe, for the tests.
export async function pendingDeliveries(): Promise<{ channel: string; title: string; tries: number; kept?: true }[]> {
  await loadAlertState();
  return [...pendingBook().values()].map((p) => ({ channel: p.channel, title: reportOf(p.out).content.title, tries: p.tries, ...(p.kept ? { kept: true as const } : {}) }));
}

// Deliver best-effort: a failed or slow channel must never disturb the poller
// or the webhook response, so failures are swallowed, but logged so an
// undelivered alert can be traced. A failure that may pass is kept and tried
// again (retryDeliveries); while a channel has any waiting, what comes next
// for it waits behind them.
//
// One channel's deliveries go one at a time (#655): a second that started
// while a first was still being sent would see no queue, and overtake it
// should the first then be kept to try again.
const sending = new Map<string, Promise<unknown>>();
function deliverLogged(ch: AlertChannel, label: string, out: Outgoing, quiet?: QuietKind): Promise<DeliveryOutcome> {
  const before = sending.get(ch.id) ?? Promise.resolve();
  const turn = before.then(() => deliverInTurn(ch, label, out, quiet));
  const held = turn.catch(() => undefined);
  sending.set(ch.id, held);
  void held.then(() => {
    if (sending.get(ch.id) === held) sending.delete(ch.id);
  });
  return turn;
}

// What became of it, as the channel's log has it: the webhook route tells a
// sender by this whether anything took its event (#928).
async function deliverInTurn(ch: AlertChannel, label: string, out: Outgoing, quiet?: QuietKind): Promise<DeliveryOutcome> {
  await loadAlertState();
  const what = titleOf(out);
  if (queueOf(ch.id).length > 0) {
    const ref = enqueue(ch, label, out, Date.now(), "waiting behind earlier ones", false, quiet);
    log.debug("alert waiting behind ones its channel hasn't taken yet", { channel: label });
    await recordDelivery(ch.id, { at: Date.now(), what, outcome: "waiting", detail: "behind earlier ones the channel hasn't taken yet", ref });
    return "waiting";
  }
  const result = await deliver(ch, out, label);
  const at = Date.now();
  if (result.ok) {
    workingFor(whose(ch.id), at);
    letGo(ch.id);
    await recordDelivery(ch.id, { at, what, outcome: "sent", detail: result.detail });
    return "sent";
  }
  // Refused, it's kept until something gets through (#875).
  const ref = result.retry || (result.refused && keeps(ch.id)) ? enqueue(ch, label, out, at, result.detail, true, quiet, !result.retry) : undefined;
  channelFailed(ch, label, out, result, at);
  const outcome = result.retry ? "retrying" : "failed";
  await recordDelivery(ch.id, { at, what, outcome, detail: result.retry ? `${result.detail}; trying again for up to an hour` : result.detail, ...(ref ? { ref } : {}) });
  return outcome;
}

// The span of an outage in the site's zone, for the note that stands in for
// a down alert a channel never got (#565): "from 10:02 AM to 10:07 AM", with
// the dates when it spans midnight.
export function outageSpan(from: number, to: number, timeZone: string, format: TimeFormat = "12h"): string {
  const time = timeOpts(format);
  const day = { month: "short", day: "numeric" } as const;
  const a = new Date(from);
  const b = new Date(to);
  const sameDay = formatInZone(a, timeZone, day) === formatInZone(b, timeZone, day);
  const at = (d: Date) => normalizeIntlSpaces(formatInZone(d, timeZone, sameDay ? time : { ...day, ...time }));
  return `from ${at(a)} to ${at(b)}`;
}

// When an app is back before a channel got its down alert (#565), that
// alert becomes one note in its place in the queue, "Plex was down from
// 10:02 AM to 10:07 AM": the channel hears of the outage once, and isn't
// told late of a down that's already over. Every channel waiting on one gets
// the note, whether or not it takes recoveries. Returns those channels.
// `downtime`, in seconds, is how long the history says it was down: longer
// than since the alert, which waits for its confirmations. `stands`: what the
// recovery says of a widget, whose number may still be past its warning.
function mergeRecovery(
  subject: Pick<AlertSubject, "kind" | "id">,
  at: number,
  timeZone: string,
  format: TimeFormat = "12h",
  downtime = 0,
  stands = ""
): Set<string> {
  const book = pendingBook();
  const merged = new Set<string>();
  for (const [key, p] of book) {
    const o = p.out;
    if (o.kind !== "alert" || o.event.type !== "down" || o.subject.kind !== subject.kind || o.subject.id !== subject.id) continue;
    const missed = outageSpan(Math.min(o.at, at - downtime * 1000), at, timeZone, format) + (stands && `: ${stands}`);
    const out: Outgoing = { ...o, event: { id: o.event.id, type: "up", missed }, at };
    merged.add(p.channel);
    // One that's kept is tried now (#875): the recovery goes in it, so it's
    // how a channel put right since would hear. Its line still says what the
    // channel answered, as that's what there is to fix.
    if (p.kept) {
      book.set(key, { ...p, out, due: p.due ?? "news" });
      void recordDelivery(p.channel, { at, what: titleOf(out), outcome: "failed", detail: p.reason, ref: key }, { inPlace: true });
      continue;
    }
    book.set(key, { ...p, out });
    void recordDelivery(p.channel, {
      at,
      what: titleOf(out),
      outcome: "waiting",
      detail: `one note in place of its down alert, which hadn't gone out (${p.reason})`,
      ref: key,
    });
  }
  if (merged.size > 0) writeBook("deliveries", book);
  return merged;
}

// An app known to be down since before a restart isn't said to be again
// (#1366), so a channel that never got its down alert has only that one to
// hear by. One whose hour ran out, as it does while CtrlCenter is off, is tried
// for another, and a kept one is back in the queue. Not one the channel failed
// while it took others: that would hold them up.
function renewDown(ids: ReadonlySet<string>, now: number): void {
  const book = pendingBook();
  for (const [key, p] of book) {
    const o = p.out;
    if (o.kind !== "alert" || o.event.type !== "down" || o.subject.kind !== "app" || !ids.has(o.subject.id)) continue;
    if (p.strikes || now - p.firstAt <= RETRY_FOR_MS) continue;
    book.set(key, { ...p, kept: undefined, due: undefined, firstAt: now, lastTry: 0 });
  }
  writeBook("deliveries", book);
}

// What's kept for a channel that can't take it (#875) may wait a day, and
// goes by how things stand when it goes: what a source knows is over isn't
// sent, such as a warning that has cleared or one about an app no longer
// monitored.
export function forgetKept(over: (o: AlertOutgoing) => boolean): void {
  const book = pendingBook();
  const before = book.size;
  for (const [key, p] of book) if (p.kept && p.out.kind === "alert" && over(p.out)) book.delete(key);
  if (book.size < before) writeBook("deliveries", book);
}

// Apps no longer checked, or all of them with status checks off.
export async function forgetUnchecked(checked: ReadonlySet<string>): Promise<void> {
  await loadAlertState();
  forgetKept((o) => o.subject.kind === "app" && !checked.has(o.subject.id));
}

// The newest word on something replaces what's kept on it, or a recovery
// would go out after the next outage began. An app's outages and its warnings
// are two things, and so are an integration's warnings; a widget's are one
// number. A note of an outage that's over stays true. `channel`: only what's
// kept for that one.
function replaceKept(event: AlertEvent, subject: AlertSubject, channel?: string): void {
  const outage = (t: AlertEventType) => t === "down" || t === "up";
  const about = new Set(event.covers ?? [event.id]);
  const book = pendingBook();
  let changed = false;
  for (const [key, p] of book) {
    if (!p.kept || p.out.kind !== "alert" || (channel !== undefined && p.channel !== channel)) continue;
    const { event: e, subject: s } = p.out;
    if (e.missed || s.kind !== subject.kind || s.id !== subject.id) continue;
    if (s.kind !== "widget" && outage(e.type) !== outage(event.type)) continue;
    const covers = e.covers ?? [e.id];
    const left = covers.filter((id) => !about.has(id));
    if (left.length === covers.length) continue;
    changed = true;
    // One message about several goes once none of it holds, or, when it's
    // good news, once some of it doesn't.
    if (left.length === 0 || e.type === "cleared") book.delete(key);
    else book.set(key, { ...p, out: { ...p.out, event: { ...e, covers: left } } });
  }
  if (changed) writeBook("deliveries", book);
}

// A member's email is tried for an hour and then gone, and a stop longer than
// that took it, untried (#1373). So the first round after a start leaves the
// stop out of that hour: what's past the time its last try, or its first, was
// due again. Not for one that's a day old, which is late for an email. Once a
// start, before the round queues anything of its own: by one of those, it had
// been off no time at all.
let countedStops = false;
export async function countStops(intervalMinutes: number, now = Date.now()): Promise<void> {
  if (countedStops) return;
  await loadAlertState();
  countedStops = true;
  const intervalMs = Math.max(1, intervalMinutes) * 60_000;
  const book = pendingBook();
  const last = new Map<string, number>();
  for (const p of book.values()) if (!p.kept && !keeps(p.channel)) last.set(p.channel, Math.max(last.get(p.channel) ?? 0, p.lastTry, p.firstAt));
  let changed = false;
  for (const [key, p] of book) {
    const off = now - (last.get(p.channel) ?? now) - intervalMs;
    if (p.kept || off <= 0 || now - p.firstAt > KEPT_FOR_MS) continue;
    book.set(key, { ...p, off: (p.off ?? 0) + off });
    changed = true;
  }
  if (changed) writeBook("deliveries", book);
}

// What a channel missed, as one message (#1364) rather than up to twenty in
// a minute: the summary quiet hours make of what they hold, each row with
// when it happened, and as urgent as the most urgent in it. `whole`: the
// channel's message says every one of them, going by the message itself.
const URGENCIES: readonly Urgency[] = ["up", "info", "warning", "down"];
function together(ch: AlertChannel, outs: Outgoing[], now: number): { out: Outgoing; whole: boolean } {
  const parts = outs.map(reportOf);
  const { timeZone, timeFormat, siteTitle } = parts[parts.length - 1].ctx;
  const time = timeOpts(timeFormat);
  const day = { month: "short", day: "numeric" } as const;
  const words = (at: number, opts: Intl.DateTimeFormatOptions) => normalizeIntlSpaces(formatInZone(new Date(at), timeZone, opts));
  const when = new Map(
    parts.flatMap(({ content, ctx }, i) => {
      const out = outs[i];
      // A note in a down's place says from when to when.
      if (out.kind === "alert" && out.event.missed) return [];
      return [[content, words(ctx.at, words(ctx.at, day) === words(now, day) ? time : { ...day, ...time })] as const];
    })
  );
  const groups = likeTogether(parts.map((p) => p.content));
  const content = mergeLate(groups, (first) => when.get(first));
  // Like events alone make a report of their own, which takes its options.
  const options = content.report && parts.find((p) => p.content.report)?.ctx.options;
  const out: Outgoing = {
    kind: "notification",
    content,
    ctx: { at: now, timeZone, timeFormat, siteTitle, ...(options ? { options } : {}) },
    urgency: URGENCIES[Math.max(...parts.map((p) => URGENCIES.indexOf(p.urgency)))],
  };
  let whole = namesEach(groups);
  // An email has no cap.
  if (whole && ch.type !== "email") requestFor(ch, out, undefined, () => void (whole = false));
  return { out, whole };
}

// Not to a webhook that takes JSON: what reads it is somebody's program,
// which acts on each alert by its own fields.
const takesSummaries = (ch: AlertChannel): boolean => ch.type !== "webhook" || ch.format !== "generic";

// Try again what the channels couldn't take (#565), from the poller's
// one-minute tick: each channel's oldest first, once the status-check
// interval has passed since its last try, for up to an hour from when it was
// first meant to go out. A channel's queue waits behind its oldest, so they
// keep their order, and goes with it as one message (#1364), or as few as
// have room for each of them. A channel removed or switched off meanwhile
// takes its queue with it. Never throws.
let retrying = false;
export async function retryDeliveries(
  config: AlertConfig,
  intervalMinutes: number,
  now = Date.now(),
  timeZone = "UTC",
  // Channels that aren't in the list: members' email (#635).
  extra: readonly AlertChannel[] = []
): Promise<void> {
  if (retrying) return;
  retrying = true;
  try {
    await loadAlertState();
    const intervalMs = Math.max(1, intervalMinutes) * 60_000;
    await countStops(intervalMinutes, now);
    const live = new Map([...activeChannels(config), ...extra].map((ch) => [ch.id, ch]));
    const failed = (p: Pending, result: Pick<Delivery, "retry" | "detail">, last = false) => {
      const ch = live.get(p.channel);
      if (ch) channelFailed(ch, p.label, p.out, result, now, last);
    };
    const drop = (key: string) => {
      const book = pendingBook();
      book.delete(key);
      writeBook("deliveries", book);
    };
    type Line = { until?: number; inPlace?: boolean };
    const note = (key: string, p: Pending, outcome: DeliveryOutcome, detail: string, { until, inPlace }: Line = {}) =>
      recordDelivery(p.channel, { at: now, what: titleOf(p.out), outcome, detail, ref: key, ...(until === undefined ? {} : { until }) }, { inPlace });
    // What the channel no longer wants isn't sent late (#655): alerts
    // switched off, an event or a subject it was narrowed away from.
    const unwanted = (ch: AlertChannel, p: Pending): string | null => {
      if (p.out.kind === "alert") {
        if (!config.enabled) return "alerts were switched off";
        // A note in a down's place is the down the channel wanted.
        return whyNotAlert(ch, p.out.event.missed ? "down" : p.out.event.type, p.out.subject);
      }
      if (p.quiet === "security") return ch.onSecurity ? null : "doesn't send security notices";
      return ch.onWebhooks || p.quiet === undefined ? null : "doesn't relay webhook events";
    };
    const dropUnwanted = async (key: string, p: Pending, why: string) => {
      drop(key);
      log.info("alert dropped: its channel no longer takes it", { channel: p.label, why });
      await note(key, p, "dropped", why);
    };
    // When the channel's quiet hours let it go: null when they don't hold it.
    const quietFor = (ch: AlertChannel, p: Pending): number | null =>
      quietUntil(ch, quietKind(p), now, zoneOf(ch, timeZone));
    // Held for their summary, as a new one would be; false with no room.
    const hold = async (ch: AlertChannel, key: string, p: Pending, due: number): Promise<boolean> => {
      if (!holdUntil(reportOf(p.out).content, { channel: ch.id, due, send: sendHeld })) return false;
      drop(key);
      await note(key, p, "held", HELD, { until: due });
      return true;
    };
    // What isn't sent now, and is out of the queue's way: what the channel no
    // longer takes, and what its quiet hours hold or, set to send nothing,
    // drop. What's kept waits for those to be over.
    const setAside = async (ch: AlertChannel, key: string, p: Pending): Promise<boolean> => {
      const why = unwanted(ch, p);
      if (why) {
        await dropUnwanted(key, p, why);
        return true;
      }
      const due = quietFor(ch, p);
      if (due === null) return false;
      if (!ch.quiet.drop) return hold(ch, key, p, due);
      if (!p.kept) {
        drop(key);
        await note(key, p, "skipped", "quiet hours, set to send nothing");
      }
      return true;
    };
    const delivered = async (key: string, p: Pending, detail: string, tries: number, others: number) => {
      const mins = Math.round((now - p.firstAt) / 60_000);
      const late = mins < 120 ? `${mins} min` : `${Math.round(mins / 60)} hr`;
      log.debug("alert delivered on a later try", { channel: p.label, tries, late });
      const beside = others > 0 ? `, with ${others} other${others === 1 ? "" : "s"}` : "";
      await note(key, p, "sent", `${detail}${tries > 1 ? ` on try ${tries}` : ""}${mins > 0 ? `, ${late} late` : ""}${beside}`);
    };
    // No more tries of its own: kept until something gets through (#875), or
    // gone.
    const stop = async (key: string, p: Pending, gaveUp: boolean, reason: string, tries: number, keep: boolean) => {
      const book = pendingBook();
      // One a test has just made due still is, if it wasn't tried since.
      if (keep) book.set(key, { ...p, due: tries > p.tries ? undefined : p.due, tries, reason, kept: true });
      else book.delete(key);
      trimKept(book, p.channel);
      writeBook("deliveries", book);
      // What waited behind it is newer, and may replace it.
      for (const [, q] of queueOf(p.channel)) if (q.out.kind === "alert") replaceKept(q.out.event, q.out.subject, p.channel);
      log.debug(gaveUp ? "alert given up on after an hour its channel couldn't take it" : "alert refused by its channel", {
        channel: p.label,
        reason,
        tries,
      });
      failed(p, { retry: gaveUp, detail: reason }, gaveUp && queueOf(p.channel).length === 0);
      await note(key, p, gaveUp && !keep ? "dropped" : "failed", gaveUp ? `${GAVE_UP}${reason}` : reason);
    };
    const outOfTime = (p: Pending) => triedFor(p, now) > RETRY_FOR_MS + RETRY_SLACK_MS;
    const notYet = (p: Pending) => p.lastTry > 0 && now - p.lastTry < intervalMs - RETRY_SLACK_MS;

    // What became of one in the queue that was just tried, alone or with
    // `others`; whether the next one's turn has come.
    const settleQueued = async (key: string, p: Pending, result: Delivery, others = 0): Promise<boolean> => {
      if (result.ok) workingFor(whose(p.channel), now);
      const book = pendingBook();
      const queued = book.get(key);
      if (!queued) return false;
      const tries = p.tries + 1;
      // Changed while this try was out: a test got through, to the address
      // the channel has now, or its app came back. It's due again as it is.
      if (JSON.stringify(queued) !== JSON.stringify(p) && !(result.ok && titleOf(queued.out) === titleOf(p.out))) {
        book.set(key, { ...queued, tries, lastTry: 0 });
        writeBook("deliveries", book);
        if (result.ok) return true;
        failed(p, result);
        await note(key, queued, "retrying", `${result.detail} on try ${tries}; trying again`);
        return false;
      }
      if (result.ok) {
        book.delete(key);
        writeBook("deliveries", book);
        letGo(p.channel);
        await delivered(key, p, result.detail, tries, others);
        return true;
      }
      if (!result.retry || triedFor(p, now + intervalMs) > RETRY_FOR_MS + RETRY_SLACK_MS) {
        await stop(key, p, result.retry, result.detail, tries, keeps(p.channel) && (result.retry || result.refused === true));
        return true;
      }
      book.set(key, { ...p, due: undefined, lastTry: now, tries, reason: result.detail });
      writeBook("deliveries", book);
      failed(p, result);
      await note(key, p, "retrying", `${result.detail} on try ${tries}; trying again`);
      return false;
    };

    // The same of one that's kept (#875). What fails waits for the next thing
    // to get through, so it holds up nothing and can't go round by itself;
    // and its line stays where it is, as that it still can't go is no news.
    const tryingKept = (batch: [string, Pending][]) => {
      const book = pendingBook();
      for (const [key, p] of batch) book.set(key, { ...p, due: undefined, tries: p.tries + 1 });
      writeBook("deliveries", book);
    };
    const settleKept = async (key: string, p: Pending, result: Delivery, others = 0) => {
      if (result.ok) workingFor(whose(p.channel), now);
      const tries = p.tries + 1;
      const book = pendingBook();
      // Its app may have come back meanwhile, or been taken off the list.
      const held = book.get(key);
      const same = held !== undefined && titleOf(held.out) === titleOf(p.out);
      if (result.ok) {
        if (same) book.delete(key);
        writeBook("deliveries", book);
        letGo(p.channel);
        if (same || !held) await delivered(key, p, result.detail, tries, others);
        return;
      }
      if (!held) return;
      const strikes = (p.strikes ?? 0) + (p.due === "works" ? 1 : 0);
      // A busy relay's 429, say: once more next round, as nothing else may
      // come along to let it go.
      const again = held.due ?? (result.retry && p.due === "works" ? "news" : undefined);
      const over = same && strikes >= KEPT_TRIES;
      // Nor is it kept where some may have it already (Apprise).
      if (over || !(result.retry || result.refused)) book.delete(key);
      else book.set(key, { ...held, due: again, strikes, reason: result.detail });
      writeBook("deliveries", book);
      if (over) log.warn("alert dropped: its channel takes others but not this one", { channel: p.label, reason: result.detail, tries });
      else failed(p, result);
      if (over) await note(key, held, "dropped", `${result.detail}, though others got through`, { inPlace: true });
      else await note(key, held, "failed", result.detail, { inPlace: true });
    };
    const keptDue = (p: Pending | undefined): p is Pending => !!p?.kept && !!p.due && (p.out.kind !== "alert" || config.enabled);

    const markUnsure = (key: string, p: Pending): Pending => {
      const book = pendingBook();
      const held = book.get(key);
      if (held) book.set(key, { ...held, unsure: true });
      writeBook("deliveries", book);
      return { ...p, unsure: true };
    };

    // As many, from the oldest, as one message to the channel says in full.
    const fitting = (ch: AlertChannel, waiting: [string, Pending][]): [string, Pending][] => {
      let n = 1;
      while (n < waiting.length && together(ch, waiting.slice(0, n + 1).map(([, p]) => p.out), now).whole) n++;
      return waiting.slice(0, n);
    };

    // Everything the channel can be sent now, as one message (#1364), or as
    // few as name them all: what's settled as sent was in one. When one is
    // refused, which may be over one thing in it, each in it goes alone. So
    // does one that has failed while others got through, before it's given up
    // on, after the rest. What the channel can't take ends the round. False
    // when there's one to send or none.
    //
    // An Apprise server that timed out, or answered that some service didn't
    // take it, may have passed it on. A single alert is then let be, so as
    // not to be told twice; but this may hold twenty that were never tried,
    // so it's sent once more: together, as one repeat costs less than one
    // each.
    const tryTogether = async (ch: AlertChannel): Promise<boolean> => {
      if (!takesSummaries(ch)) return false;
      const ready = new Set<string>();
      for (const [key] of queueOf(ch.id)) {
        const p = pendingBook().get(key);
        if (!p || p.kept || (await setAside(ch, key, p))) continue;
        if (outOfTime(p)) {
          await stop(key, p, true, p.reason, p.tries, keeps(ch.id));
          continue;
        }
        // The rest wait behind the oldest.
        if (ready.size === 0 && notYet(p)) break;
        ready.add(key);
      }
      const alone = new Set<string>();
      for (const [key] of keptOf(ch.id)) {
        const p = pendingBook().get(key);
        if (!keptDue(p) || (await setAside(ch, key, p))) continue;
        ready.add(key);
        if ((p.strikes ?? 0) >= KEPT_TRIES - 1) alone.add(key);
      }
      if (ready.size < 2) return false;
      const order = [...pendingBook()]
        .filter(([key]) => ready.has(key))
        .sort(([x, a], [y, b]) => Number(alone.has(x)) - Number(alone.has(y)) || a.firstAt - b.firstAt)
        .map(([key]) => key);
      for (;;) {
        // As they stand by now: one may have changed, or gone, meanwhile.
        const waiting = order.flatMap((key): [string, Pending][] => {
          const p = ready.has(key) ? pendingBook().get(key) : undefined;
          return p ? [[key, p]] : [];
        });
        if (waiting.length === 0) return true;
        const batch = alone.has(waiting[0][0]) ? waiting.slice(0, 1) : fitting(ch, waiting.filter(([key]) => !alone.has(key)));
        const { label, out } = batch[0][1];
        const kept = batch.filter(([, p]) => p.kept);
        tryingKept(kept);
        const result = await deliver(ch, batch.length > 1 ? together(ch, batch.map(([, p]) => p.out), now).out : out, label);
        if (result.refused && batch.length > 1) {
          const book = pendingBook();
          for (const [key, p] of kept) {
            const held = book.get(key);
            if (held) book.set(key, { ...held, due: held.due ?? p.due, tries: p.tries });
          }
          writeBook("deliveries", book);
          log.warn("alert summary refused by its channel; trying each alone", { channel: label, reason: result.detail });
          for (const [key] of batch) alone.add(key);
          continue;
        }
        let more = result.ok || result.refused === true;
        const unsure = !more && !result.retry && batch.length > 1;
        for (const [key, was] of batch) {
          ready.delete(key);
          const again = unsure && !was.unsure;
          const p = again ? markUnsure(key, was) : was;
          const outcome = again ? { ...result, retry: true } : result;
          if (p.kept) await settleKept(key, p, outcome, batch.length - 1);
          else if (!(await settleQueued(key, p, outcome, batch.length - 1))) more = false;
        }
        if (!more) return true;
      }
    };

    // What's kept for a channel, one try each when it's due, oldest first.
    const tryKept = async (ch: AlertChannel) => {
      for (const [key] of keptOf(ch.id)) {
        const p = pendingBook().get(key);
        if (!keptDue(p) || (await setAside(ch, key, p))) continue;
        tryingKept([[key, p]]);
        const result = await deliver(ch, p.out, p.label);
        await settleKept(key, p, result);
        // It may be the channel again: the rest wait for the next round.
        if (result.retry) break;
      }
    };

    // What's kept goes after a day, or with its channel.
    const book = pendingBook();
    for (const [key, p] of book) {
      if (p.kept && (now - p.firstAt > KEPT_FOR_MS || !config.channels.some((c) => c.id === p.channel))) book.delete(key);
    }
    writeBook("deliveries", book);
    for (const id of new Set([...book.values()].map((p) => p.channel))) {
      const ch = live.get(id);
      if (ch && (await tryTogether(ch))) continue;
      if (ch) await tryKept(ch);
      for (;;) {
        const [head] = queueOf(id);
        if (!head) break;
        const [key, p] = head;
        if (!ch) {
          drop(key);
          log.info("alert dropped: its channel is gone or switched off", { channel: p.label });
          // Its line no longer says it's being tried again (#655).
          await note(key, p, "dropped", "its channel was switched off");
          continue;
        }
        if (await setAside(ch, key, p)) continue;
        if (outOfTime(p)) {
          await stop(key, p, true, p.reason, p.tries, keeps(id));
          continue;
        }
        if (notYet(p)) break;
        if (!(await settleQueued(key, p, await deliver(ch, p.out, p.label)))) break;
      }
    }
  } catch (e) {
    log.warn("alert retry failed", { reason: errorReason(e) });
  } finally {
    await deliveryRecordsWritten();
    retrying = false;
  }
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
async function deliverOrHold(ch: AlertChannel, label: string, out: Outgoing, kind: QuietKind, siteZone: string): Promise<DeliveryOutcome> {
  const timeZone = zoneOf(ch, siteZone);
  const due = quietUntil(ch, kind, Date.now(), timeZone);
  if (due === null) return deliverLogged(ch, label, out, kind);
  if (ch.quiet.drop) {
    log.info("quiet hours: event dropped", { channel: label, kind });
    // A skip the channel was set to make, not a delivery that went wrong
    // (#655): its row doesn't warn of it every night.
    await recordDelivery(ch.id, { at: Date.now(), what: titleOf(out), outcome: "skipped", detail: "quiet hours, set to send nothing" });
    return "skipped";
  }
  if (!holdUntil(reportOf(out).content, { channel: ch.id, due, send: sendHeld })) return deliverLogged(ch, label, out, kind);
  log.info("quiet hours: event held", { channel: label, kind, until: new Date(due).toISOString() });
  await recordDelivery(ch.id, { at: Date.now(), what: titleOf(out), outcome: "held", detail: HELD, until: due });
  return "held";
}

// A member's own email (#635), as a channel no list shows: the email
// channel the admin picked, its server and From, to the address they
// confirmed, holding everything through their own quiet hours, by their own
// time zone. Its deliveries wait and are tried again as a channel's do.
export const MEMBER_CHANNEL_PREFIX = "member:";
export type MemberChannel = AlertChannel & { timeZone?: string; timeFormat?: TimeFormat };
const zoneOf = (ch: AlertChannel, siteZone: string): string => (ch as MemberChannel).timeZone || siteZone;

export function memberChannel(
  mailer: AlertChannel,
  account: string,
  address: string,
  quiet: { enabled: boolean; start: string; end: string },
  timeZone?: string,
  timeFormat?: TimeFormat
): MemberChannel {
  return {
    ...mailer,
    id: `${MEMBER_CHANNEL_PREFIX}${account}`,
    name: `${account}'s email`,
    enabled: true,
    onWebhooks: true,
    onSecurity: false,
    apps: [],
    smtp: { ...mailer.smtp, to: address },
    quiet: { enabled: quiet.enabled, start: quiet.start, end: quiet.end, hold: ["outages", "warnings", "webhooks", "security"], drop: false },
    ...(timeZone ? { timeZone } : {}),
    ...(timeFormat ? { timeFormat } : {}),
  };
}

// One of a member's notifications, by their email: now, or held for their
// quiet hours, and tried again if their server can't take it.
export async function emailMember(ch: MemberChannel, c: NotificationContent, ctx: NotificationContext): Promise<void> {
  await deliverOrHold(ch, ch.name, { kind: "notification", content: c, ctx }, "webhooks", ctx.timeZone);
}

// Once, now, whatever the hour, and never again: the code that confirms a
// member's address. What became of it, to tell them.
export async function emailOnce(ch: AlertChannel, c: NotificationContent, ctx: NotificationContext): Promise<ChannelResult> {
  const { ok, detail } = await deliver(ch, { kind: "notification", content: c, ctx });
  return { ok, detail };
}

// Once, now, whatever the hour, and never again, to each active channel of
// `config` that takes it: a notice for the channels as they were before a
// save changed them. Held for their quiet hours or tried again later, it
// would go through each as it is by then, to wherever the save sent it.
export async function sendNotificationNow(
  config: AlertConfig,
  c: NotificationContent,
  ctx: NotificationContext,
  takes: (ch: AlertChannel) => boolean,
  // The channels as they are now. One still going to the same place has the
  // notice in its log, where a failure is looked for; one moved since hasn't,
  // as it would read as how the new address does.
  now: readonly AlertChannel[]
): Promise<ChannelResult[]> {
  return Promise.all(
    activeChannels(config)
      .filter(takes)
      .map(async (ch) => {
        const out: Outgoing = { kind: "notification", content: c, ctx };
        const { ok, detail } = await deliver(ch, out);
        if (now.some((n) => sendsAlike(n, ch))) await recordDelivery(ch.id, { at: Date.now(), what: titleOf(out), outcome: ok ? "sent" : "failed", detail });
        return { ok, detail };
      })
  );
}

// Relay one free-form notification (#204) out to every active channel that
// takes inbound webhook events. A no-op when there's none; the caller checks
// anyChannelReady first to answer clearly. `ctx` dates the email and names the
// site in its footer; the webhook route passes the site's own settings.
// Resolves to what became of it on each channel that took it, in order.
export async function sendNotification(
  config: AlertConfig,
  c: NotificationContent,
  ctx: NotificationContext = { at: Date.now(), timeZone: "UTC", timeFormat: "12h", siteTitle: "CtrlCenter" },
  // Which active channels take it: inbound webhook events by default; the
  // security notifications (#368) pick by the channel's own switch.
  takes: (ch: AlertChannel) => boolean = (ch) => ch.onWebhooks,
  // What kind it is to a channel's quiet hours (#541).
  kind: QuietKind = "webhooks"
): Promise<DeliveryOutcome[]> {
  const channels = activeChannels(config).filter(takes);
  const name = channelNamer(config.channels);
  return Promise.all(
    channels.map((ch) => {
      const out: Outgoing = { kind: "notification", content: c, ctx };
      // A service's own Test is sent whatever the hour, as one from here is
      // (#1398): someone just pressed it.
      return c.report?.event === "Test" ? deliverLogged(ch, name(ch), out, kind) : deliverOrHold(ch, name(ch), out, kind, ctx.timeZone);
    })
  );
}

// Send one channel what it held through its quiet hours (#541), now they are
// over: to that channel alone, whatever the hour, and nowhere when it has
// been removed or switched off meanwhile.
export async function sendToChannel(
  config: AlertConfig,
  channelId: string,
  c: NotificationContent,
  ctx: NotificationContext,
  // A member's email (#635), which isn't in the list.
  extra: readonly AlertChannel[] = []
): Promise<void> {
  const ch = [...activeChannels(config), ...extra].find((x) => x.id === channelId);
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
    m.set(id, downStreak >= need ? { confirmed: "down", downStreak, resumed: true } : { confirmed: "up", downStreak });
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
  // A down alert through the real down path (ntfy priority/tags, the email
  // subject template, etc.), from a distinctly-named app, in words that say
  // it's a test: "🔔 CtrlCenter test alert: nothing is down" (#875).
  const out: Outgoing = {
    kind: "alert",
    event: { id: "test", type: "down", test: true },
    subject: { kind: "app", id: "test", name: "CtrlCenter test alert", url: "" },
    at: Date.now(),
    site,
  };
  const name = channelNamer(config.channels);
  const results = await Promise.all(channels.map(async (ch) => tried(config, ch, name(ch), "Test alert", await deliver(ch, out), site?.timeZone)));
  return { results };
}

// A test's or a sample's outcome, as the form shows it: never kept to try
// again, so whether it could be is no business of the form's. It goes in
// the channel's log too (#753), so one that gets through after a fix says
// the channel works again, there and on the Overview.
//
// A test that gets through also sends what was waiting for the channel on
// the next round, rather than at its next try, and says so (#843): after an
// address is fixed, the alerts held for it go to the new one, and those the
// old one couldn't take (#875).
async function tried(
  config: AlertConfig,
  ch: AlertChannel,
  label: string,
  what: string,
  { ok, detail }: Delivery,
  timeZone = "UTC"
): Promise<TestResult> {
  await recordDelivery(ch.id, { at: Date.now(), what, outcome: ok ? "sent" : "failed", detail });
  if (ok) workingFor(whose(ch.id), Date.now());
  const { due, quiet, later } = ok ? await tryWaitingNow(config, ch, timeZone) : { due: 0, quiet: 0, later: 0 };
  const go = (n: number) => `${them(n)} ${n === 1 ? "goes" : "go"} out once`;
  const them = (n: number) => (n === 1 ? "the alert waiting for it" : `the ${n} alerts waiting for it`);
  return {
    id: ch.id,
    label,
    ok,
    // Tried, not promised: the channel may no longer take one.
    detail: [
      detail,
      due > 0 && `${them(due)} ${due === 1 ? "is" : "are"} tried again within a minute`,
      quiet > 0 && `${go(quiet)} its quiet hours end`,
      later > 0 && `${go(later)} ${ch.enabled ? "alerts are" : "it's"} switched on`,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

// Make a channel's waiting deliveries due at the next round; how many are,
// how many of them its quiet hours hold first (#1364), and how many of those
// kept for it (#875) go once it, or alerts, are on.
async function tryWaitingNow(config: AlertConfig, ch: AlertChannel, timeZone: string): Promise<{ due: number; quiet: number; later: number }> {
  await loadAlertState();
  const book = pendingBook();
  const now = Date.now();
  let due = 0;
  let quiet = 0;
  let later = 0;
  for (const [key, p] of book) {
    if (p.channel !== ch.id) continue;
    book.set(key, { ...p, due: "works", ...(p.kept ? {} : { lastTry: 0 }) });
    if (ch.enabled && (config.enabled || p.out.kind !== "alert")) {
      if (quietUntil(ch, quietKind(p), now, zoneOf(ch, timeZone)) === null) due++;
      // Quiet hours set to send nothing drop one that's still queued.
      else if (p.kept || !ch.quiet.drop) quiet++;
    } else if (p.kept) later++;
  }
  writeBook("deliveries", book);
  return { due, quiet, later };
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
  settings: Pick<Settings, "alerts" | "webhooks" | "title" | "timezone" | "timeFormat">,
  sample: SampleId,
  channelId?: string,
  integrations: readonly Integration[] = [],
  apps: readonly OpenableApp[] = []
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
      // An address from the environment as a real event's link has it.
      urls: sampleUrls(webhooks, integrations, apps, expandEnvRefs),
    }),
    ctx: {
      at: Date.now(),
      timeZone: settings.timezone,
      timeFormat: settings.timeFormat,
      siteTitle: settings.title,
      options: reportOptions(webhooks),
    },
  };
  const name = channelNamer(alerts.channels);
  const results = await Promise.all(channels.map(async (ch) => tried(alerts, ch, name(ch), `Sample: ${titleOf(out)}`, await deliver(ch, out), settings.timezone)));
  return { results };
}

// One event about its subject, as a source hands it to dispatchAlerts.
// `told`: channels that had a note of this recovery already.
export type SubjectAlert = { event: AlertEvent; subject: AlertSubject; told?: readonly string[] };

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
  await loadAlertState();
  const channels = activeChannels(config);
  const name = channelNamer(config.channels);
  await Promise.all(
    alerts.flatMap(({ event, subject, told }) => {
      // An app back before a channel got its down alert: that channel gets
      // one note in the down alert's place instead (#565).
      // A widget's or an integration's recovery too, not only an app's (#655).
      const merged = event.type === "up" ? mergeRecovery(subject, at, site?.timeZone ?? "UTC", site?.timeFormat ?? "12h", event.downtime, event.detail) : new Set<string>();
      for (const id of told ?? []) merged.add(id);
      replaceKept(event, subject);
      const targets = channels.filter((ch) => wantsAlert(ch, event.type, subject) && !merged.has(ch.id));
      // Each channel that didn't take it says why, in its log (#567).
      const what = alertNotification(event, subject).title;
      for (const ch of config.channels) {
        if (merged.has(ch.id) || targets.includes(ch)) continue;
        const why = !ch.enabled ? "switched off" : !channelReady(ch) ? "not set up yet" : whyNotAlert(ch, event.type, subject);
        if (why) void recordDelivery(ch.id, { at, what, outcome: "skipped", detail: why });
      }
      log.info("alert firing", {
        [subject.kind]: subject.name,
        event: event.type,
        channels: targets.map(name).join(", ") || "none",
        ...(merged.size > 0 ? { "in place of a down not yet delivered": merged.size } : {}),
      });
      const out: Outgoing = { kind: "alert", event, subject, at, site };
      return targets.map((ch) => deliverOrHold(ch, name(ch), out, quietKindOf(event), site?.timeZone ?? "UTC"));
    })
  );
  // The lines written without waiting (lib/delivery-log.ts), done too.
  await deliveryRecordsWritten();
}

// Called by the poller each tick. `priorStreaks` is each app's run of failed
// checks from BEFORE this tick (from history), used once to seed the in-memory
// state so a restart neither re-alerts an app that was already down nor loses
// a down still being confirmed (#391). Each transition (and warning) goes
// to every channel whose event and app filters take it, while alerts are on
// and a channel is active. Returns the apps' downs and recoveries, for the
// members who follow them (#635): worked out while members' notifications
// are on too, whatever the channels.
export async function processAlerts(
  results: { id: string; up: boolean; reason?: string; warning?: string }[],
  apps: { id: string; name: string; url: string }[],
  config: AlertConfig,
  priorStreaks: Map<string, number>,
  site?: AlertSite,
  // How long each app that just came back had been down, in seconds (#566):
  // from the status history, which keeps an outage's start across a restart.
  downtimes?: Map<string, number>
): Promise<AlertEvent[]> {
  const channels = config.enabled && activeChannels(config).length > 0;
  const at = Date.now();
  const monitored = new Set(apps.map((a) => a.id));
  await loadAlertState();
  // What's kept for a channel (#875) says how its app stands now. A warning
  // may go without a word (evaluateWarnings), and a recovery with no channel
  // on to hear it, or after a restart that forgot the outage.
  const fine = new Set(results.filter((r) => r.up && !r.warning).map((r) => r.id));
  forgetKept((o) => o.subject.kind === "app" && o.event.type === "warning" && fine.has(o.subject.id));
  const noteRecovery = (id: string) => mergeRecovery({ kind: "app", id }, at, site?.timeZone ?? "UTC", site?.timeFormat ?? "12h", downtimes?.get(id));
  if (!channels) {
    for (const r of results) {
      const told = r.up ? noteRecovery(r.id) : new Set<string>();
      // Still down as far as the channels were told, so once one is on the
      // recovery is told too: to the others, not to these.
      const state = g.__ctrlcenterAlertState?.get(r.id);
      if (told.size > 0 && state?.confirmed === "down") g.__ctrlcenterAlertState!.set(r.id, { ...state, told: [...told] });
    }
    await deliveryRecordsWritten();
  }
  if (!channels && !config.members.enabled) return [];
  g.__ctrlcenterAlertState ??= seedState(priorStreaks, config.confirmations);
  const before = g.__ctrlcenterAlertState;
  const resumed = new Set(results.filter((r) => before.get(r.id)?.resumed).map((r) => r.id));
  if (channels && resumed.size > 0) renewDown(resumed, at);
  // Recoveries are always computed; each channel decides whether it wants them.
  const { next, events } = evaluateTransitions(before, results, {
    confirmations: config.confirmations,
    notifyOnRecovery: true,
  });
  g.__ctrlcenterAlertState = next;
  for (const event of events) {
    const downtime = event.type === "up" ? downtimes?.get(event.id) : undefined;
    if (downtime !== undefined) event.downtime = downtime;
  }
  const transitions = [...events];
  if (!channels) return transitions;
  const back = new Set(events.filter((e) => e.type === "up").map((e) => e.id));
  for (const r of results) if (r.up && !back.has(r.id)) noteRecovery(r.id);
  // Warnings keep their own state (#310), saved beside the config (#559) so a
  // restart neither announces an app still warning once more nor restarts
  // its daily reminder. An app no longer monitored takes its warning along.
  const warned = evaluateWarnings(readBook("warnings", isWarnState), results, at);
  for (const id of warned.next.keys()) if (!monitored.has(id)) warned.next.delete(id);
  writeBook("warnings", warned.next);
  events.push(...warned.events);
  const byId = new Map(apps.map((a) => [a.id, a]));
  await dispatchAlerts(
    config,
    events.flatMap<SubjectAlert>((event) => {
      const app = byId.get(event.id);
      if (!app) return [];
      // A push check with no page of its own (#775) opens its history here.
      const own = app.url !== "";
      const url = own ? app.url : siteLink(site?.url ?? "", `/status/${encodeURIComponent(app.id)}`);
      const told = event.type === "up" ? before.get(app.id)?.told : undefined;
      return [{ event, subject: { kind: "app", id: app.id, name: app.name, url, ...(own ? {} : { here: true }) }, ...(told ? { told } : {}) }];
    }),
    at,
    site
  );
  return transitions;
}
