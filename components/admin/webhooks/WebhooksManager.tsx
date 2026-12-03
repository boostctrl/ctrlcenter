"use client";

import Link from "next/link";
import { WEBHOOK_SERVICES } from "@/lib/schema";
import { activeChannels } from "@/lib/alert-channels";
import { withHttpScheme } from "@/lib/urls";
import { ChipGroup } from "@/components/ChipGroup";
import { Card, Hint, Switch, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import { WEBHOOK_LABELS, WebhookUrlRow } from "../settings/WebhookUrlRow";
import WebhookPreview from "../settings/WebhookPreview";
import ButtonsCard from "./ButtonsCard";
import { DIGEST_PRESETS, DIGEST_SCOPE_OPTIONS, digestPresetLabel } from "../settings/constants";
import type { SettingsDraft } from "../settings/useSettingsDraft";

// Inbound webhooks (#589): the switch and how bursts are grouped; then a row
// per service with its address and its token; then what the report carries,
// with its preview. It was one card a screen and a half long. All of it is
// the settings' and saves with them.
export default function WebhooksManager({ d }: { d: SettingsDraft }) {
  const { settings, alerts, status, webhooks, updateWebhooks, updateWebhookService, genWebhookToken, toggleWebhookService, confirm } = d;
  // A Send sample waits out a pending autosave so it never tests old values.
  const saving = status === "saving";
  const on = WEBHOOK_SERVICES.filter((svc) => webhooks[svc].enabled).length;
  return (
    <>
      <Card
        title="Inbound webhooks"
        intro="Let Sonarr, Radarr, and Seerr push events — a grab, an import, a request needing approval, a health issue — to CtrlCenter, relayed out through your alert channels."
        toggle={{
          checked: webhooks.enabled,
          onChange: (enabled) => updateWebhooks({ enabled }),
        }}
      >
        {webhooks.enabled && (
          <>
            {!activeChannels(alerts).some((ch) => ch.onWebhooks) && (
              <p className="text-xs text-status-warning">
                Events have nowhere to go yet: add an alert channel that hears inbound webhooks, on{" "}
                <Link href="/admin/alerts" className="underline underline-offset-2">
                  Alerts
                </Link>
                .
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
                Events that arrive within this long of each other go out as one notification. Off sends each as it arrives. Health issues, updates,
                failed downloads and a sender&apos;s Test are never held.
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
                <Hint>{DIGEST_SCOPE_OPTIONS.find((o) => o.id === webhooks.digestScope)?.hint}</Hint>
              </div>
            )}
          </>
        )}
      </Card>

      {webhooks.enabled && (
        <>
          <section aria-labelledby="webhook-services-title" className="glass-card flex flex-col p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-1">
              <h2 id="webhook-services-title" className="text-[15px] leading-snug font-semibold text-ink-90">
                Services
              </h2>
              <p className="text-xs text-ink-50">
                {on} of {WEBHOOK_SERVICES.length} on
              </p>
            </div>
            <p className="text-[13px] text-ink-45">Each service has its own address: paste it into that app&apos;s webhook connection.</p>
            {WEBHOOK_SERVICES.map((svc) => {
              const w = webhooks[svc];
              const label = WEBHOOK_LABELS[svc];
              return (
                <div key={svc} data-service={svc} className="mt-4 flex flex-col gap-3 border-t border-fg/10 pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-medium">{label}</span>
                      <span className="block text-xs text-ink-50">{w.enabled ? "Listening at the address below" : "Off: its address answers nothing"}</span>
                    </span>
                    <label className="flex shrink-0 cursor-pointer items-center">
                      <Switch checked={w.enabled} onChange={(enabled) => toggleWebhookService(svc, enabled)} label={label} />
                    </label>
                  </div>
                  {w.enabled && (
                    <>
                      <WebhookUrlRow
                        service={svc}
                        label={label}
                        token={w.token}
                        onRegenerate={async () => {
                          // One misclick would otherwise break the service's
                          // connection until the new URL is pasted (#399).
                          const ok = await confirm({
                            title: `Regenerate the ${label} webhook token?`,
                            message: `The URL already pasted into ${label} stops working until you paste the new one.`,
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
                            ? "Where a report's “Open in Seerr” link leads. Seerr sends no address with its events."
                            : `Where a report's “Open in ${label}” link leads when an event carries no address. ${label} sends its own once Settings → General → Application URL is set there.`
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
          </section>

          {/* What the report carries (#347), on every channel that shows
              one (#534): the email, the Markdown an Apprise, ntfy or Gotify
              channel gets (#532), a Discord embed, Slack blocks, and the
              HTML Telegram and Pushover take. A generic webhook, and a
              channel with its Full report switch off, sends the one-line
              summary whatever is set here. */}
          <Card
            title="Report"
            intro="What a channel shows for an event, each in its service's own formatting. A generic webhook sends the one-line summary, and so does a channel with Full report turned off."
          >
            <ToggleRow
              label="Poster"
              hint="The show or movie poster. A mail client fetches it from TheTVDB or TMDB when the email is opened; a chat or push service fetches it to show with the report."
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
              hint="Put in front of every webhook email subject and push title, e.g. a tag your mail rules file on. Counts toward the 78-character limit."
              maxLength={40}
              placeholder="[Home]"
              autoComplete="off"
              value={webhooks.subjectPrefix}
              onChange={(e) => updateWebhooks({ subjectPrefix: e.target.value })}
            />
            {/* The preview renders the draft; its Send sample reads the
                saved config, so it also waits out a failed save. */}
            <WebhookPreview webhooks={webhooks} alerts={alerts} siteTitle={settings.title} timeZone={settings.timezone} saving={saving || status === "error"} />
          </Card>
        </>
      )}
      {/* Outbound (#546), whatever the inbound switch says. */}
      <ButtonsCard d={d} />
    </>
  );
}
