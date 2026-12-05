// Outbound uptime alerts: a list of channels (#291).
import { z } from "zod";
import { SECRET_PLACEHOLDER, secretFields } from "./meta";
import { patchOf } from "./input";
import { lenientArray } from "./shared";

// Redacted from public reads (stripSecrets): credentials, and the addresses
// and endpoints that map where alerts go.
const secret = () => z.string().default("").register(secretFields, { redact: "blank" });
// A credential proper (#382): hidden from the admin's own forms as well.
const credential = () =>
  z.string().default("").register(secretFields, { redact: "blank", credential: true });

// The payload formats a webhook channel can send.
export const ALERT_TYPES = ["generic", "discord", "slack", "ntfy"] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

// An email channel's SMTP settings. Stored leniently; required fields are enforced where a
// channel is checked for readiness. The password can also come from the
// CTRLCENTER_SMTP_PASS env var to keep it out of the file.
const smtpShape = {
  host: secret(),
  port: z.number().int().min(1).max(65535).default(587),
  // Implicit TLS (port 465). Leave off for 587/STARTTLS, which nodemailer
  // upgrades automatically.
  secure: z.boolean().default(false),
  user: secret(),
  pass: credential(),
  from: secret(),
  to: secret(),
  // Subject template for uptime alerts; {service} and {status} are
  // substituted. Empty = the default "{service} is {status}". A relayed
  // webhook event has its own "[App] Event: Title" subject (#345).
  subject: z.string().default(""),
};
export const smtpSchema = z.object(smtpShape);
export type SmtpConfig = z.infer<typeof smtpSchema>;

// A channel's quiet hours (#541): a daily window, in the site's time zone,
// when the kinds of event it names wait. They go out as one summary when
// the window ends, or not at all with `drop`. An outage and its recovery
// are one kind, as are a warning and its clearing, so the second of a pair
// is never held without the first. Outages and security notices go through
// unless chosen.
export const QUIET_KINDS = ["outages", "warnings", "webhooks", "security"] as const;
export type QuietKind = (typeof QUIET_KINDS)[number];
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const QUIET_HOLDS: QuietKind[] = ["warnings", "webhooks"];
export const quietHoursSchema = z.object({
  enabled: z.boolean().catch(false).default(false),
  // "HH:MM" on the 24-hour clock; a window that ends before it starts runs
  // past midnight.
  start: clockTime.catch("23:00").default("23:00"),
  end: clockTime.catch("07:00").default("07:00"),
  hold: z.array(z.enum(QUIET_KINDS)).catch(QUIET_HOLDS).default(QUIET_HOLDS),
  drop: z.boolean().catch(false).default(false),
});
export type QuietHours = z.infer<typeof quietHoursSchema>;

// One entry in the channel list (#291). Flat: each type reads the fields it
// needs and ignores the rest, so switching a channel's type in the form keeps
// what was typed. Unknown types or broken entries are dropped on read
// (lenientArray), never failing the whole config.
export const CHANNEL_TYPES = ["webhook", "email", "telegram", "gotify", "pushover", "apprise"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const alertChannelSchema = z.object({
  id: z.string().min(1),
  type: z.enum(CHANNEL_TYPES),
  // A label for the admin's own reference; empty shows the type's name.
  name: z.string().catch("").default(""),
  enabled: z.boolean().catch(true).default(true),
  // Which events reach this channel: an app going down, coming back up,
  // starting to warn (a certificate near expiry, #310), and the inbound
  // webhook events relayed from Sonarr/Radarr/Seerr (#204).
  onDown: z.boolean().catch(true).default(true),
  onRecovery: z.boolean().catch(true).default(true),
  onWarning: z.boolean().catch(true).default(true),
  onWebhooks: z.boolean().catch(true).default(true),
  // Security notifications (#368): a sign-in from a new address, the login
  // throttle tripping, the second factor turned off, the password changed,
  // dashboard actions turned on.
  onSecurity: z.boolean().catch(true).default(true),
  // Only alert about these; empty means everything. An app is named by its
  // id, anything else by its kind and id, "widget:<id>" (#559,
  // subjectFilterKey in lib/alert-channels.ts). Still called `apps`, as
  // every saved config has it.
  apps: z.array(z.string()).catch([]).default([]),
  // Webhook: which service's payload to send.
  format: z.enum(ALERT_TYPES).catch("generic").default("generic"),
  // Webhook, Gotify server and Apprise API endpoint. A Discord or Slack
  // webhook URL is the credential itself, so the whole field is one.
  url: credential(),
  // Telegram bot token, Gotify app token, Pushover app token.
  token: credential(),
  // Telegram chat id.
  chatId: secret(),
  // Pushover user (or group) key.
  userKey: credential(),
  // Discord, Slack, ntfy, Telegram, Gotify and Pushover: send an event as
  // the report the service can show (#534) — an embed, blocks, Markdown or
  // HTML, with the poster. Off sends the one line they always got, for a
  // client that shows the formatting as typed (ntfy on iOS reads no
  // Markdown). A generic webhook's payload is its own either way.
  rich: z.boolean().catch(true).default(true),
  // Apprise: end a relayed event with the title's TMDB page as a plain link
  // (#536), whose link preview shows the poster where no image can go
  // (Nextcloud Talk). Off by default: the server's other destinations would
  // preview it too.
  tmdbLink: z.boolean().catch(false).default(false),
  smtp: smtpSchema.default(smtpSchema.parse({})),
  quiet: quietHoursSchema.default(quietHoursSchema.parse({})),
});
export type AlertChannel = z.infer<typeof alertChannelSchema>;

// Each person's own notifications (#635): a bell, and a feed of the apps
// they follow going down and coming back, and of maintenance and
// announcements. Off until an admin turns them on; until then nobody sees
// any of it. Apart from the alerts switch, so members can be told without
// the admin's channels.
export const memberNotificationsSchema = z.object({
  enabled: z.boolean().catch(false).default(false),
  // The email channel their email goes through (its server and From), by
  // id; blank for none, when nobody is offered email.
  emailChannel: z.string().max(200).catch("").default(""),
});
export type MemberNotificationsConfig = z.infer<typeof memberNotificationsSchema>;

// When status checks are on, the background poller sends to each channel as
// apps go down, recover or start warning.
export const alertsSchema = z.object({
  enabled: z.boolean().default(false),
  // Consecutive failed polls before an app is declared down (flap dampening).
  confirmations: z.number().int().min(1).max(10).default(2),
  // Any number of channels (#291). The single webhook and email keys 2.x kept
  // beside this list were folded into it by the 3.0 migration (#320).
  channels: lenientArray(alertChannelSchema).default([]),
  members: memberNotificationsSchema.catch(memberNotificationsSchema.parse({})).default(memberNotificationsSchema.parse({})),
});
export type AlertConfig = z.infer<typeof alertsSchema>;

// A stored address comes back as the placeholder the admin's forms were given
// in its place (#382). It stands for a value that passed this check when it
// was first saved, and the stored value is put back right after (#599):
// refusing it made every save of the alert settings fail once a channel with
// an address was stored.
const httpOrBlank = (url: string | undefined) =>
  url === undefined || url.trim() === "" || url === SECRET_PLACEHOLDER || /^https?:\/\//i.test(url.trim());

// Admin input, derived from the stored schema (lib/schema/input.ts). A
// channel's URL is optional (it stays inert until one is set), but when
// present it must be http(s). An enabled-but-incomplete channel just stays
// inert (activeChannels skips it), so partially-filled fields never block an
// autosave.
export const alertsUpdateSchema = patchOf(alertsSchema)
  .refine((a) => (a.channels ?? []).every((c) => httpOrBlank(c.url)), {
    message: "Channel URLs must start with http(s)",
    path: ["channels"],
  });
