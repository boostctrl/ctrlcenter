"use client";

import type { AlertChannel, AlertType, QuietKind } from "@/lib/schema";
import { ALERT_TYPES, CHANNEL_TYPES } from "@/lib/schema";
import { CHANNEL_LABELS, channelKind, missingFields, subjectFilterKey } from "@/lib/alert-channels";
import { quietEnd } from "@/lib/quiet-hours";
import { formatInZone, timeOpts } from "@/lib/datetime";
import { useViewerZone } from "@/components/PrefsProvider";
import { useNow } from "@/components/useNow";
import { ChipGroup, ChipToggles } from "@/components/ChipGroup";
import { ControlRow, NumberField, SelectField, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import AlertTest from "../AlertTest";

export type ChannelEvent = "onDown" | "onRecovery" | "onWarning" | "onWebhooks" | "onSecurity";
export const EVENTS: { value: ChannelEvent; label: string }[] = [
  { value: "onDown", label: "Down" },
  { value: "onRecovery", label: "Recovered" },
  { value: "onWarning", label: "Warnings" },
  { value: "onWebhooks", label: "Inbound webhooks" },
  // Sign-ins from a new address, lockouts, the second factor or password
  // changing, a passkey added, an export with secrets, a backup imported
  // or an earlier version put back, actions turned on (#368).
  { value: "onSecurity", label: "Security" },
];

// What the filter row is called, by what it can list.
function filterWords(widgets: boolean, integrations: boolean): { label: string; hint: string } {
  if (widgets && integrations) {
    return {
      label: "Apps, widgets & integrations",
      hint: "Which apps' outages, widgets' thresholds and integrations' health reach this channel.",
    };
  }
  if (widgets) return { label: "Apps & widgets", hint: "Which apps' outages and widgets' thresholds reach this channel." };
  if (integrations) {
    return { label: "Apps & integrations", hint: "Which apps' outages and integrations' health reach this channel." };
  }
  return { label: "Apps", hint: "Which apps' outages reach this channel." };
}

// A channel's editor, in two panes (#291, #589): where it goes, and what it
// hears about. The Alerts page hosts them as the sections of the channel's
// in-place editor. Their controls are named for the channel, so two of them
// never sound alike to a screen reader (#350) — a namesake by its position in
// the list (#434).

type PaneProps = {
  channel: AlertChannel;
  // What the channel is called, told from its namesakes (#434, #442): the
  // second unnamed webhook is "Webhook 2".
  name: string;
  onChange: (patch: Partial<AlertChannel>) => void;
};

// Where it goes: the service, its own name, the fields that service needs,
// and a test through the stored channel.
export function ChannelDestination({
  channel: ch,
  name,
  onChange,
  saving,
  stored = true,
  formatLabel,
  urlPlaceholder,
  onTested,
}: PaneProps & {
  // The Send test goes through the stored channel, so it waits out a save.
  saving: boolean;
  // False for a channel that isn't added yet: there is nothing to test.
  stored?: boolean;
  formatLabel: Record<AlertType, string>;
  urlPlaceholder: Record<AlertType, string>;
  // After a Send test, for the page to read the channel's deliveries again.
  onTested?: () => void;
}) {
  const missing = missingFields(ch);
  const smtp = (patch: Partial<AlertChannel["smtp"]>) => onChange({ smtp: { ...ch.smtp, ...patch } });
  return (
    <>
      <ToggleRow
        label="Send to this channel"
        hint="Off keeps its settings and sends nothing."
        checked={ch.enabled}
        onChange={(enabled) => onChange({ enabled })}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Service" value={ch.type} onChange={(e) => onChange({ type: e.target.value as AlertChannel["type"] })}>
          {CHANNEL_TYPES.map((t) => (
            <option key={t} value={t}>
              {CHANNEL_LABELS[t]}
            </option>
          ))}
        </SelectField>
        <TextField label="Name" placeholder={channelKind(ch)} value={ch.name} onChange={(e) => onChange({ name: e.target.value })} />
      </div>

      <ChannelFields ch={ch} onChange={onChange} smtp={smtp} formatLabel={formatLabel} urlPlaceholder={urlPlaceholder} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {stored && <AlertTest channel={ch.id} about={JSON.stringify([ch.type, ch.format, ch.url, ch.token, ch.chatId, ch.userKey, ch.smtp])} ready={missing.length === 0} saving={saving} ariaLabel={`Send test from ${name}`} onSent={onTested} />}
        {missing.length > 0 && <p className="text-xs text-status-warning">Add {andList(missing)} to start sending.</p>}
      </div>
    </>
  );
}

// What it hears about: which events, and about which apps, widgets and
// integrations.
export function ChannelEvents({
  channel: ch,
  name,
  onChange,
  apps,
  widgets = [],
  integrations = [],
}: PaneProps & {
  // The monitored apps, the API widgets that send alerts (#539) and the
  // integrations that do (#540), for the filter.
  apps: { id: string; name: string }[];
  widgets?: { id: string; name: string }[];
  integrations?: { id: string; name: string }[];
}) {
  // An app filter naming apps that no longer exist (deleted since) still
  // counts as "only some", so the chips show and the stale ids can be cleared.
  const someApps = ch.apps.length > 0;
  // A widget or an integration is named in the filter by its kind and id
  // (subjectFilterKey).
  const subjects = [
    ...apps.map((a) => ({ value: a.id, label: a.name })),
    ...widgets.map((w) => ({ value: subjectFilterKey({ kind: "widget", id: w.id }), label: w.name })),
    ...integrations.map((i) => ({ value: subjectFilterKey({ kind: "integration", id: i.id }), label: i.name })),
  ];
  const filter = filterWords(widgets.length > 0, integrations.length > 0);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className={fieldLabelClasses}>Send on</span>
        <ChipToggles
          label={`${name}: events`}
          options={EVENTS}
          selected={EVENTS.filter((e) => ch[e.value]).map((e) => e.value)}
          onChange={(on) => onChange(Object.fromEntries(EVENTS.map((e) => [e.value, on.includes(e.value)])))}
        />
        <span className="text-xs text-ink-40">
          Security tells of a sign-in from a new address, repeated wrong passwords, a change to how somebody signs in, an account added or removed, an
          export with secrets, a backup imported or an earlier version put back, and actions turned on.
        </span>
      </div>

      <ControlRow label={filter.label} hint={filter.hint}>
        <ChipGroup
          label={`${name}: apps`}
          shrink
          options={[
            { value: "all", label: "All" },
            { value: "some", label: "Only some" },
          ]}
          value={someApps ? "some" : "all"}
          onChange={(v) =>
            // "Only some" starts with the first one picked, so the choice sticks.
            onChange({ apps: v === "all" ? [] : subjects.slice(0, 1).map((o) => o.value) })
          }
        />
      </ControlRow>
      {someApps && <ChipToggles label={`${name}: alert for`} options={subjects} selected={ch.apps} onChange={(ids) => onChange({ apps: ids })} />}
    </>
  );
}

// How each webhook format shows a report, for its switch's hint.
const REPORT_HINT: Record<Exclude<AlertType, "generic">, string> = {
  discord: "An event arrives as an embed: the headline, the facts, the poster and a link.",
  slack: "An event arrives as blocks: the headline, the facts, the poster and a link.",
  ntfy: "An event arrives as Markdown with its poster attached. The Android and web apps show it formatted; the iOS app shows Markdown as typed.",
};

// What a window can hold (#541): an outage with its recovery and a warning
// with its clearing, each a pair held or let by together.
const QUIET_OPTIONS: { value: QuietKind; label: string }[] = [
  { value: "outages", label: "Down & recovered" },
  { value: "warnings", label: "Warnings" },
  { value: "webhooks", label: "Inbound webhooks" },
  { value: "security", label: "Security" },
];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// When it stays quiet (#541): a daily window by the site's clock, which
// events wait through it, and what becomes of them when it ends.
export function ChannelQuiet({
  channel: ch,
  name,
  onChange,
  timeZone,
  now: fixedNow,
}: PaneProps & {
  // The site's zone, which the window is told in, and — for a test — the
  // time to say whether it is quiet right now; else the clock, read each
  // minute.
  timeZone: string;
  now?: number;
}) {
  const ticking = useNow(60_000);
  const now = fixedNow ?? ticking;
  const q = ch.quiet;
  const set = (patch: Partial<AlertChannel["quiet"]>) => onChange({ quiet: { ...q, ...patch } });
  // A time field half typed, or cleared, reads as nothing: the saved time
  // stays until there is a whole one.
  const time = (key: "start" | "end") => (e: { target: { value: string } }) => {
    if (CLOCK.test(e.target.value)) set({ [key]: e.target.value });
  };
  const { timeFormat } = useViewerZone();
  const until = quietEnd(q, now, timeZone);
  return (
    <>
      <ToggleRow
        label="Quiet hours"
        hint={`Hold some events back during a daily window, by the site's clock (${timeZone}).`}
        checked={q.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {q.enabled && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="From" type="time" value={q.start} onChange={time("start")} />
            <TextField
              label="Until"
              type="time"
              value={q.end}
              onChange={time("end")}
              hint={q.end < q.start ? "The next morning." : q.end === q.start ? "The same time is no window." : undefined}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={fieldLabelClasses}>Hold back</span>
            <ChipToggles label={`${name}: held during quiet hours`} options={QUIET_OPTIONS} selected={q.hold} onChange={(hold) => set({ hold })} />
            <p className="text-xs text-ink-45">
              {QUIET_OPTIONS.every((o) => q.hold.includes(o.value)) ? "" : "Everything else is sent as it happens. "}An outage is held with its recovery, and a warning with its clearing, so neither arrives
              without the other. A power cut that PeaNUT reports counts as an outage here. A test or a sample is always sent.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={fieldLabelClasses}>When quiet hours end</span>
            <ChipGroup
              label={`${name}: when quiet hours end`}
              fit
              options={[
                { value: "summary", label: "Send a summary" },
                { value: "drop", label: "Send nothing" },
              ]}
              value={q.drop ? "drop" : "summary"}
              onChange={(v) => set({ drop: v === "drop" })}
            />
            <p className="text-xs text-ink-45">
              {q.drop ? "What was held is dropped." : "One notification lists what was held. It survives a restart."}
            </p>
          </div>
          {until !== null && q.hold.length > 0 && (
            <p role="status" className="text-xs text-ink-70">
              Quiet now, until {formatInZone(new Date(until), timeZone, timeOpts(timeFormat))}.
            </p>
          )}
        </>
      )}
    </>
  );
}

// "a, b and c".
export function andList(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function ChannelFields({
  ch,
  onChange,
  smtp,
  formatLabel,
  urlPlaceholder,
}: {
  ch: AlertChannel;
  onChange: (patch: Partial<AlertChannel>) => void;
  smtp: (patch: Partial<AlertChannel["smtp"]>) => void;
  formatLabel: Record<AlertType, string>;
  urlPlaceholder: Record<AlertType, string>;
}) {
  const url = (label: string, placeholder: string, hint?: string) => (
    <TextField
      data-field="address"
      label={label}
      placeholder={placeholder}
      value={ch.url}
      onChange={(e) => onChange({ url: e.target.value })}
      hint={hint}
    />
  );
  const secret = (key: "token" | "userKey" | "chatId", label: string, hint?: string) => (
    <TextField
      data-field="secret"
      label={label}
      type="password"
      autoComplete="new-password"
      value={ch[key]}
      onChange={(e) => onChange({ [key]: e.target.value })}
      hint={hint}
    />
  );

  // The report in place of one line (#534), on by default. Each service
  // shows it its own way, so each says how; off is the line it always sent.
  const report = (how: string) => (
    <ToggleRow label="Full report" hint={`${how} Off sends one line.`} checked={ch.rich} onChange={(rich) => onChange({ rich })} />
  );

  switch (ch.type) {
    case "webhook":
      return (
        <>
          <SelectField
            label="Format"
            value={ch.format}
            onChange={(e) => onChange({ format: e.target.value as AlertType })}
          >
            {ALERT_TYPES.map((t) => (
              <option key={t} value={t}>
                {formatLabel[t]}
              </option>
            ))}
          </SelectField>
          {url("Webhook URL", urlPlaceholder[ch.format])}
          {/* A generic webhook's payload is read by a handler of the
              admin's own, so it stays as it is. */}
          {ch.format !== "generic" && report(REPORT_HINT[ch.format])}
        </>
      );
    case "telegram":
      return (
        <>
          {secret("token", "Bot token", "From @BotFather when you create the bot.")}
          <TextField
            data-field="chat"
            label="Chat ID"
            placeholder="123456789"
            value={ch.chatId}
            onChange={(e) => onChange({ chatId: e.target.value })}
            hint="Message the bot first. A group or channel ID starts with -."
          />
          {report("An event arrives formatted, its poster as a photo.")}
        </>
      );
    case "gotify":
      return (
        <>
          {url("Server URL", "https://gotify.example.com")}
          {secret("token", "App token", "Create an application in Gotify for CtrlCenter.")}
          {report("An event arrives as Markdown, its poster in the Android notification.")}
        </>
      );
    case "pushover":
      return (
        <>
          {secret("token", "API token", "Register CtrlCenter as an application in Pushover.")}
          {secret("userKey", "User key", "Your user key, or a delivery group's key.")}
          {report("An event arrives formatted, with its poster, which CtrlCenter fetches from TMDB or TheTVDB to send along.")}
        </>
      );
    case "apprise":
      return (
        <>
          {url(
            "Apprise API URL",
            "http://apprise:8000/notify/ctrlcenter",
            "The notify endpoint of an Apprise API server, which forwards to the services set up there."
          )}
          {/* The poster by way of a link preview (#536). */}
          <ToggleRow
            label="TMDB link for a poster preview"
            hint="Ends relayed events with the title's TMDB page. Nextcloud Talk takes no image, but its preview of this link shows the poster. Discord and Slack preview it too."
            checked={ch.tmdbLink}
            onChange={(tmdbLink) => onChange({ tmdbLink })}
          />
        </>
      );
    case "email":
      return (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <TextField
                data-field="address"
                label="SMTP host"
                placeholder="mail.smtp2go.com"
                value={ch.smtp.host}
                onChange={(e) => smtp({ host: e.target.value })}
              />
            </div>
            <NumberField
              label="Port"
              min={1}
              max={65535}
              value={ch.smtp.port}
              onChange={(port) => smtp({ port })}
            />
          </div>
          <ToggleRow
            label="Implicit TLS (port 465)"
            hint="Leave off for 587/STARTTLS."
            checked={ch.smtp.secure}
            onChange={(secure) => smtp({ secure })}
          />
          <TextField
            data-field="username"
            label="Username"
            autoComplete="off"
            value={ch.smtp.user}
            onChange={(e) => smtp({ user: e.target.value })}
          />
          <TextField
            data-field="secret"
            label="Password"
            type="password"
            autoComplete="new-password"
            value={ch.smtp.pass}
            onChange={(e) => smtp({ pass: e.target.value })}
            hint="Stored in config.yaml. Set the CTRLCENTER_SMTP_PASS env var to keep it out of the file instead."
          />
          <TextField
            label="From address"
            placeholder="ctrlcenter@yourdomain.com"
            value={ch.smtp.from}
            onChange={(e) => smtp({ from: e.target.value })}
          />
          <TextField
            data-field="to"
            label="To address"
            placeholder="you@example.com"
            value={ch.smtp.to}
            onChange={(e) => smtp({ to: e.target.value })}
          />
          <TextField
            label="Subject"
            placeholder="{service} is {status}"
            value={ch.smtp.subject}
            onChange={(e) => smtp({ subject: e.target.value })}
            hint={
              <>
                For uptime alerts. Variables: <code>{"{service}"}</code> and{" "}
                <code>{"{status}"}</code> (down/up). Blank uses the default. Relayed
                webhook events are titled <code>[App] Event: Title</code>.
              </>
            }
          />
        </>
      );
  }
}
