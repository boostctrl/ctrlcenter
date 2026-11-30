import { alertChannelSchema, type AlertChannel } from "@/lib/schema";
import { CHANNEL_LABELS, missingFields } from "@/lib/alert-channels";
import { quietWindowLabel } from "@/lib/quiet-hours";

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
