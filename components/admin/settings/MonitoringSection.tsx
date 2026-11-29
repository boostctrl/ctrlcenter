"use client";

import { WEBHOOK_SERVICES } from "@/lib/schema";
import { activeChannels, alertingWidgets, channelNamer, widgetAlertName } from "@/lib/alert-channels";
import { STATUS_RANGES } from "@/lib/status";
import { withHttpScheme } from "@/lib/urls";
import { alertConditionsOn, integrationLabels } from "@/lib/services/ids";
import {
  AddButton,
  Card,
  ControlRow,
  Hint,
  NumberRow,
  TextField,
  ToggleRow,
  fieldLabelClasses,
} from "../ui";
import { ChipGroup } from "@/components/ChipGroup";
import { WEBHOOK_LABELS, WebhookUrlRow } from "./WebhookUrlRow";
import { AlertChannelEditor } from "./AlertChannelEditor";
import WebhookPreview from "./WebhookPreview";
import { DIGEST_PRESETS, DIGEST_SCOPE_OPTIONS, INTERVAL_PRESETS, digestPresetLabel } from "./constants";
import type { SettingsDraft } from "./useSettingsDraft";

// Each of its three cards is a page of its own now (#584): Checks, Alerts
// and Inbound webhooks. `only` says which this one is.
export default function MonitoringSection({
  d,
  apps,
  only,
}: {
  d: SettingsDraft;
  apps: { id: string; name: string }[];
  only: "checks" | "alerts" | "webhooks";
}) {
  const {
    settings,
    setSettings,
    alerts,
    updateAlerts,
    addChannel,
    updateChannel,
    removeChannel,
    status,
    webhooks,
    updateWebhooks,
    updateWebhookService,
    genWebhookToken,
    toggleWebhookService,
    confirm,
    alertTypeLabel,
    alertUrlPlaceholder,
    widgets,
    widgetLabels,
    integrations,
  } = d;
  // The API widgets (#539) and integrations (#540) that send alerts, for the
  // channels' filters.
  const alertWidgets = alertingWidgets(widgets).map((w) => ({ id: w.id, name: widgetAlertName(w, widgetLabels) }));
  const labels = integrationLabels(integrations);
  const alertIntegrations = integrations
    .filter((i) => alertConditionsOn(i).length > 0)
    .map((i) => ({ id: i.id, name: labels[i.id] }));
  // A Send test waits out a pending autosave so it never tests old values.
  const saving = status === "saving";
  return (
    <>
      {only === "checks" && (
      <Card
        title="Status checks"
        intro="Show an online/offline dot on each app and record its uptime. The server pings every app URL, so leave off if your apps aren't reachable from it."
        toggle={{
          checked: settings.statusChecks,
          onChange: (statusChecks) =>
            setSettings({ ...settings, statusChecks }),
        }}
      >
        {settings.statusChecks && (
          <>
            {/* A hand-edited config value (the schema allows 1–60) matches
                no preset; `offLabel` surfaces it as a read-only chip so the
                control never reads as "nothing selected". */}
            <ControlRow
              label="Uptime check interval"
              hint="How often the server checks each app. The dashboard's status dots, the status page and its 90-day history all show these checks."
            >
              <ChipGroup
                label="Uptime check interval"
                shrink
                options={INTERVAL_PRESETS.map((m) => ({
                  value: m,
                  label: `${m} min`,
                }))}
                value={settings.statusInterval}
                onChange={(m) => setSettings({ ...settings, statusInterval: m })}
                offLabel={(m) => `${m} min`}
              />
            </ControlRow>

            <ControlRow
              label="Default status range"
              hint="Which time range the status page opens on."
            >
              <ChipGroup
                label="Default status range"
                shrink
                options={STATUS_RANGES.map((r) => ({
                  value: r.key,
                  label: r.label,
                }))}
                value={settings.statusDefaultRange}
                onChange={(r) =>
                  setSettings({ ...settings, statusDefaultRange: r })
                }
              />
            </ControlRow>
          </>
        )}
      </Card>
      )}

      {only === "alerts" && (
      <Card
        title="Alerts"
        intro="Notify you when an app goes down or recovers, an API widget crosses its thresholds, or an integration reports a problem, through as many channels as you like. An app's alerts need the status checks on."
        toggle={{
          checked: alerts.enabled,
          onChange: (enabled) => updateAlerts({ enabled }),
        }}
      >
        {alerts.enabled && (
          <>
            <NumberRow
              label="Confirmations before down"
              hint="Consecutive failed checks required first, or readings past an API widget's threshold or with an integration's problem."
              min={1}
              max={10}
              value={alerts.confirmations}
              onChange={(confirmations) => updateAlerts({ confirmations })}
            />

            <div className="flex flex-col gap-2">
              <span className={fieldLabelClasses}>Channels</span>
              {alerts.channels.length === 0 && (
                <p className="text-xs text-ink-45">
                  Add a channel to start sending: a webhook (Discord, Slack,
                  ntfy or your own), email, Telegram, Gotify, Pushover, or an
                  Apprise server for anything else.
                </p>
              )}
              {alerts.channels.map((ch) => (
                <AlertChannelEditor
                  key={ch.id}
                  channel={ch}
                  channels={alerts.channels}
                  apps={apps}
                  widgets={alertWidgets}
                  integrations={alertIntegrations}
                  saving={saving}
                  formatLabel={alertTypeLabel}
                  urlPlaceholder={alertUrlPlaceholder}
                  onChange={(patch) => updateChannel(ch.id, patch)}
                  onRemove={() => removeChannel(ch.id, channelNamer(alerts.channels)(ch))}
                />
              ))}
              <AddButton onClick={addChannel}>+ Add channel</AddButton>
            </div>
          </>
        )}
      </Card>
      )}

      {only === "webhooks" && (
      <Card
        title="Inbound webhooks"
        intro="Let Sonarr, Radarr, and Seerr push events — a grab, an import, a request needing approval, a health issue — to CtrlCenter, relayed out through your alert channels. Each service has its own URL; paste it into that app's webhook connection."
        toggle={{
          checked: webhooks.enabled,
          onChange: (enabled) => updateWebhooks({ enabled }),
        }}
      >
        {webhooks.enabled && (
          <>
            {!activeChannels(alerts).some((ch) => ch.onWebhooks) && (
              <p className="text-xs text-status-warning">
                Add an alert channel that sends inbound webhooks, on the Alerts
                page. Events have nowhere to go until then.
              </p>
            )}
            {/* Stacked, not a ControlRow: five chips beside a label don't
                fit a phone-width card, and a ChipGroup never wraps. A
                hand-edited value outside the presets (the schema allows
                0–300) shows as a read-only chip, as the uptime interval
                does, so the control never reads as "nothing selected". */}
            <div className="flex flex-col gap-1.5">
              <span className={fieldLabelClasses}>Group bursts for</span>
              <ChipGroup
                label="Group bursts for"
                size="xs"
                fit
                options={DIGEST_PRESETS.map((s) => ({
                  value: s,
                  label: digestPresetLabel(s),
                }))}
                value={webhooks.digestSeconds}
                onChange={(digestSeconds) => updateWebhooks({ digestSeconds })}
                offLabel={(s) => `${s} s`}
              />
              <Hint>
                Events that arrive within this long of each other go out as
                one notification. Off sends each as it arrives. Health
                issues, updates, failed downloads and a sender&apos;s Test
                are never held.
              </Hint>
            </div>
            {/* What a burst holds together (#359): like events only, or
                events of different kinds from one app or from every
                service, as one notification listing each group. Moot while
                the window is off. */}
            {webhooks.digestSeconds > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className={fieldLabelClasses}>Group together</span>
                <ChipGroup
                  label="Group together"
                  size="xs"
                  fit
                  options={DIGEST_SCOPE_OPTIONS.map((o) => ({ value: o.id, label: o.name }))}
                  value={webhooks.digestScope}
                  onChange={(digestScope) => updateWebhooks({ digestScope })}
                />
                <Hint>
                  {DIGEST_SCOPE_OPTIONS.find((o) => o.id === webhooks.digestScope)?.hint}
                </Hint>
              </div>
            )}
            {WEBHOOK_SERVICES.map((svc) => {
              const w = webhooks[svc];
              return (
                <div
                  key={svc}
                  className="flex flex-col gap-3 border-t border-fg/10 pt-4"
                >
                  <ToggleRow
                    label={WEBHOOK_LABELS[svc]}
                    checked={w.enabled}
                    onChange={(enabled) => toggleWebhookService(svc, enabled)}
                  />
                  {w.enabled && (
                    <>
                      <WebhookUrlRow
                        service={svc}
                        label={WEBHOOK_LABELS[svc]}
                        token={w.token}
                        onRegenerate={async () => {
                          // One misclick would otherwise break the service's
                          // connection until the new URL is pasted (#399).
                          const ok = await confirm({
                            title: `Regenerate the ${WEBHOOK_LABELS[svc]} webhook token?`,
                            message: `The URL already pasted into ${WEBHOOK_LABELS[svc]} stops working until you paste the new one.`,
                            confirmLabel: "Regenerate",
                            danger: true,
                          });
                          if (ok) updateWebhookService(svc, { token: genWebhookToken() });
                        }}
                      />
                      {/* The app's own address (#352): where the email's
                          "Open in …" button and the push channels' link
                          lead when an event names none. Seerr's never do;
                          Sonarr's and Radarr's carry their own Application
                          URL once it is set there, and that wins. A bare
                          host gets http:// on blur (#277). */}
                      <TextField
                        label="Application URL"
                        inputMode="url"
                        autoCapitalize="off"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://"
                        hint={
                          svc === "seerr"
                            ? "Where the email's “Open in Seerr” button leads. Seerr sends no address with its events."
                            : `Where the email's “Open in ${WEBHOOK_LABELS[svc]}” button leads when an event carries no address. ${WEBHOOK_LABELS[svc]} sends its own once Settings → General → Application URL is set there.`
                        }
                        value={w.url}
                        onChange={(e) => updateWebhookService(svc, { url: e.target.value })}
                        onBlur={(e) => updateWebhookService(svc, { url: withHttpScheme(e.target.value) })}
                      />
                    </>
                  )}
                </div>
              );
            })}

            {/* What the report carries (#347): the email's, and the Markdown
                an Apprise channel gets (#532). The other push and chat
                channels get the one-line summary whatever is set here. */}
            <div className="flex flex-col gap-3 border-t border-fg/10 pt-4">
              <div className="flex flex-col gap-1">
                <span className={fieldLabelClasses}>Email and Apprise report</span>
                <Hint>
                  What an email channel shows for an event, and an Apprise
                  channel as far as the services behind it can. Every other
                  channel gets the one-line summary.
                </Hint>
              </div>
              <ToggleRow
                label="Poster"
                hint="The show or movie poster. Your mail client fetches it from TheTVDB or TMDB when the email is opened; an Apprise server fetches it to attach."
                checked={webhooks.poster}
                onChange={(poster) => updateWebhooks({ poster })}
              />
              <ToggleRow
                label="Facts table"
                hint="Quality, size, release group, indexer, client, requester: the fields that matter for each event."
                checked={webhooks.facts}
                onChange={(facts) => updateWebhooks({ facts })}
              />
              <ToggleRow
                label="Synopsis"
                hint="The overview Radarr and Seerr send with a movie or a request, which can spoil it. A failure reason, a health message or an issue comment always shows."
                checked={webhooks.synopsis}
                onChange={(synopsis) => updateWebhooks({ synopsis })}
              />
              <TextField
                label="Subject prefix"
                hint="Put in front of every webhook email subject and Apprise title, e.g. a tag your mail rules file on. Counts toward the 78-character limit."
                maxLength={40}
                placeholder="[Home]"
                autoComplete="off"
                value={webhooks.subjectPrefix}
                onChange={(e) => updateWebhooks({ subjectPrefix: e.target.value })}
              />
            </div>

            {/* The preview renders the draft; its Send sample reads the
                saved config, so it also waits out a failed save. */}
            <WebhookPreview
              webhooks={webhooks}
              alerts={alerts}
              siteTitle={settings.title}
              timeZone={settings.timezone}
              saving={saving || status === "error"}
            />
          </>
        )}
      </Card>
      )}
    </>
  );
}
