import { alertChannelSchema, type AlertChannel } from "@/lib/schema";
import { CHANNEL_LABELS, missingFields } from "@/lib/alert-channels";
import { quietWindowLabel } from "@/lib/quiet-hours";
import { formatInZone, normalizeIntlSpaces } from "@/lib/datetime";
import type { ChannelLog, DeliveryEntry, DeliveryOutcome } from "@/lib/delivery-log";

// An alert channel as the Alerts page lists it (#589). Plain functions over
// the stored channel, tested without a browser.

const EVENTS: { key: "onDown" | "onRecovery" | "onWarning" | "onWebhooks" | "onSecurity"; label: string }[] = [
  { key: "onDown", label: "down" },
  { key: "onRecovery", label: "recovered" },
  { key: "onWarning", label: "warnings" },
  { key: "onWebhooks", label: "inbound webhooks" },
  { key: "onSecurity", label: "security" },
];

// "a, b and c".
const andList = (items: string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// A new channel, as the form starts it: a webhook that hears everything.
export const blankChannel = (id: string): AlertChannel => alertChannelSchema.parse({ id, type: "webhook" });

// Which events it hears, in a few words.
export function eventsLine(ch: AlertChannel): string {
  const on = EVENTS.filter((e) => ch[e.key]).map((e) => e.label);
  if (on.length === EVENTS.length) return "Every kind of event";
  if (on.length === 0) return "No events: it sends nothing";
  return sentence(andList(on));
}

// About what: everything, or the few it was narrowed to.
export function subjectsLine(ch: AlertChannel): string {
  return ch.apps.length === 0 ? "about everything" : `about ${ch.apps.length} chosen`;
}

// What stops it sending, or null.
export function channelProblem(ch: AlertChannel): string | null {
  const missing = missingFields(ch);
  return missing.length > 0 ? `Needs ${andList(missing)}` : null;
}

// Its quiet hours (#541), in a few words: the window, and what becomes of
// what it holds. "Off" while there are none, or none that hold anything.
export function quietLine(ch: AlertChannel): string {
  const q = ch.quiet;
  if (!q.enabled || q.hold.length === 0 || q.start === q.end) return "Off";
  return `${quietWindowLabel(q)}, ${q.drop ? "then nothing" : "then a summary"}`;
}

// One line for a channel's row: what stops it, or what it is and hears, and
// its quiet hours when it has them. Its service is named only when its own
// name doesn't already say it.
export function channelLine(ch: AlertChannel, label: string): { text: string; warn: boolean } {
  const problem = channelProblem(ch);
  if (problem) return { text: problem, warn: true };
  const service = label.startsWith(CHANNEL_LABELS[ch.type]) ? null : CHANNEL_LABELS[ch.type];
  const hears = `${eventsLine(ch)}, ${subjectsLine(ch)}`;
  const quiet = quietLine(ch) === "Off" ? null : `quiet ${quietWindowLabel(ch.quiet)}`;
  return {
    text: [service, ch.enabled ? hears : `Off · ${hears.charAt(0).toLowerCase()}${hears.slice(1)}`, quiet].filter(Boolean).join(" · "),
    warn: false,
  };
}

// The line under each of the editor's sections.
export function channelSummaries(ch: AlertChannel) {
  return {
    destination: channelProblem(ch) ?? (ch.enabled ? CHANNEL_LABELS[ch.type] : `${CHANNEL_LABELS[ch.type]} · off`),
    events: `${eventsLine(ch)}, ${subjectsLine(ch)}`,
    quiet: quietLine(ch),
  };
}

// Why a new channel can't be added yet. A stored one saves whatever it
// holds: the page says what it still needs.
export function newChannelProblem(ch: AlertChannel): string | null {
  const missing = missingFields(ch);
  return missing.length > 0 ? `It needs ${andList(missing)}.` : null;
}

// A channel's recent deliveries (#567): each outcome's word, and how it reads
// at a glance (good, worth a look, or bad).
export const OUTCOMES: Record<DeliveryOutcome, { label: string; tone: "up" | "warning" | "down" | "plain" }> = {
  sent: { label: "Sent", tone: "up" },
  retrying: { label: "Trying again", tone: "warning" },
  waiting: { label: "Waiting", tone: "warning" },
  held: { label: "Held", tone: "plain" },
  failed: { label: "Failed", tone: "down" },
  dropped: { label: "Dropped", tone: "down" },
  skipped: { label: "Skipped", tone: "plain" },
};

// When a delivery was, in the site's zone: "Dec 2, 10:07 AM".
export const deliveryTime = (e: Pick<DeliveryEntry, "at">, timeZone: string): string =>
  normalizeIntlSpaces(formatInZone(new Date(e.at), timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));

// The latest delivery in a few words, for the channel's row and its editor:
// "Last sent Dec 2, 10:07 AM", or, when it went wrong, why. Null before the
// channel has been sent anything.
export function lastDelivery(log: ChannelLog | undefined, timeZone: string): { text: string; warn: boolean } | null {
  const last = log?.recent[0];
  if (!last) return null;
  const when = deliveryTime(last, timeZone);
  switch (last.outcome) {
    case "sent":
      return { text: `Last sent ${when}`, warn: false };
    case "held":
      return { text: `Last held for quiet hours ${when}`, warn: false };
    case "retrying":
      return { text: `Trying again since ${when}: ${last.detail.split(";")[0]}`, warn: true };
    case "waiting":
      return { text: `Waiting since ${when}`, warn: true };
    default:
      return { text: `Last ${OUTCOMES[last.outcome].label.toLowerCase()} ${when}: ${last.detail}`, warn: true };
  }
}
