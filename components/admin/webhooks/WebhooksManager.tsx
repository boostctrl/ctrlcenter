"use client";

import Link from "next/link";
import { WEBHOOK_SERVICES, webhookServiceOf, type Integration, type IntegrationWebhook, type Settings, type WebhookService } from "@/lib/schema";
import { integrationLabels } from "@/lib/services/ids";
import { activeChannels } from "@/lib/alert-channels";
import { withHttpScheme } from "@/lib/urls";
import { openAddress, type OpenableApp } from "@/lib/integration-open";
import { ChipGroup } from "@/components/ChipGroup";
import { Card, Hint, Switch, TextField, ToggleRow, fieldLabelClasses } from "../ui";
import { WEBHOOK_LABELS, WebhookUrlRow } from "../settings/WebhookUrlRow";
import WebhookPreview from "../settings/WebhookPreview";
import ButtonsCard from "./ButtonsCard";
import { DIGEST_PRESETS, DIGEST_SCOPE_OPTIONS, digestPresetLabel } from "../settings/constants";
import type { SettingsDraft } from "../settings/useSettingsDraft";
import { useAdmin } from "../AdminContext";

// Inbound webhooks (#589): the switch and how bursts are grouped; then a row
// per service with its address and its token; then what the report carries,
// with its preview. It was one card a screen and a half long. All of it is
// the settings' and saves with them.
export default function WebhooksManager({ d }: { d: SettingsDraft }) {
  const { settings, alerts, status, webhooks, integrations, updateWebhooks, updateWebhookService, updateIntegration, genWebhookToken, confirm } = d;
  const { items } = useAdmin();
  // A Send sample waits out a pending autosave so it never tests old values.
  const saving = status === "saving";
  const rows = webhookRows(webhooks, integrations, items.apps, { updateWebhookService, updateIntegration });
  const on = rows.filter((r) => r.enabled).length;
  // The types with no row yet: nothing connected, nothing from before.
  const missing = WEBHOOK_SERVICES.filter((svc) => !rows.some((r) => r.service === svc)).map((svc) => WEBHOOK_LABELS[svc]);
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
          <Card
            title="Services"
            intro="Each Sonarr, Radarr and Seerr you've connected has its own address: paste it into that app's webhook connection."
            meta={rows.length ? `${on} of ${rows.length} on` : undefined}
          >
            {rows.length > 0 && missing.length > 0 && (
              <p className="text-xs text-ink-50">
                {missing.join(" and ")} {missing.length === 1 ? "isn't" : "aren't"} connected: connect{" "}
                {missing.length === 1 ? "it" : "them"} on{" "}
                <Link href="/admin/integrations" className="underline underline-offset-2">
                  Integrations
                </Link>{" "}
                for {missing.length === 1 ? "an address" : "addresses"} here.
              </p>
            )}
            {rows.length === 0 && (
              <p className="text-sm text-ink-60">
                Connect Sonarr, Radarr or Seerr on{" "}
                <Link href="/admin/integrations" className="underline underline-offset-2">
                  Integrations
                </Link>{" "}
                and each gets its own address here.
              </p>
            )}
            {rows.map((row) => (
              <div key={row.key} data-service={row.service} data-integration={row.id} className="flex flex-col gap-3 border-fg/10 [&:not(:first-child)]:border-t [&:not(:first-child)]:pt-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{row.label}</span>
                    <span className="block text-xs text-ink-50">
                      {row.id
                        ? row.enabled
                          ? "Listening at the address below"
                          : "Off: its address answers nothing"
                        : row.note}
                    </span>
                  </span>
                  <label className="flex shrink-0 cursor-pointer items-center">
                    <Switch
                      checked={row.enabled}
                      onChange={async (enabled) => {
                        if (!enabled && row.removable) {
                          // Its token goes with it: off for good, not one
                          // switch away from answering again.
                          const ok = await confirm({
                            title: `Remove the earlier ${WEBHOOK_LABELS[row.service]} address?`,
                            message: `Anything still posting to it is refused from now on. Each ${WEBHOOK_LABELS[row.service]} keeps its own.`,
                            confirmLabel: "Remove",
                            danger: true,
                          });
                          if (ok) row.set({ enabled: false, token: "" });
                          return;
                        }
                        row.set(enabled && !row.token ? { enabled, token: genWebhookToken() } : { enabled });
                      }}
                      label={row.label}
                    />
                  </label>
                </div>
                {row.enabled && (
                  <>
                    <WebhookUrlRow
                      service={row.service}
                      integration={row.id}
                      label={row.label}
                      token={row.token}
                      onRegenerate={async () => {
                        // One misclick would otherwise break the service's
                        // connection until the new URL is pasted (#399).
                        const ok = await confirm({
                          title: `Regenerate the ${row.label} webhook token?`,
                          message: `The URL already pasted into ${row.label} stops working until you paste the new one.`,
                          confirmLabel: "Regenerate",
                          danger: true,
                        });
                        if (ok) row.set({ token: genWebhookToken() });
                      }}
                    />
                    {/* The app's own address (#352): where the email's
                        "Open in …" button and the push channels' link
                        lead when an event names none. Seerr's never do;
                        Sonarr's and Radarr's carry their own Application
                        URL once it is set there, and that wins. Blank, an
                        integration's own address (#801). A bare host gets
                        http:// on blur (#277). */}
                    <TextField
                      label="Application URL"
                      inputMode="url"
                      autoCapitalize="off"
                      autoComplete="off"
                      spellCheck={false}
                      // Not the address it falls back to, which, pale in
                      // the field, read as its value (#928): the hint says it.
                      placeholder="https://"
                      hint={
                        (row.service === "seerr"
                          ? `Where a report's “Open in ${row.label}” link leads. Seerr sends no address with its events.`
                          : `Where a report's “Open in ${row.label}” link leads when an event carries no address. ${WEBHOOK_LABELS[row.service]} sends its own once Settings → General → Application URL is set there.`) +
                        (row.fallbackUrl ? ` Left blank, it leads where the integration opens, ${row.fallbackUrl}.` : "")
                      }
                      value={row.url}
                      onChange={(e) => row.set({ url: e.target.value })}
                      onBlur={(e) => row.set({ url: withHttpScheme(e.target.value) })}
                    />
                  </>
                )}
              </div>
            ))}
          </Card>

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
            <WebhookPreview webhooks={webhooks} integrations={integrations} apps={items.apps} alerts={alerts} siteTitle={settings.title} timeZone={settings.timezone} timeFormat={settings.timeFormat} saving={saving || status === "error"} />
          </Card>
        </>
      )}
      {/* Outbound (#546), whatever the inbound switch says. */}
      <ButtonsCard d={d} />
    </>
  );
}

// One row per address (#801): each Sonarr, Radarr and Seerr integration's
// own webhook, in the Integrations page's order, and after them a type's
// webhook from before they had their own, while it's set up and has no
// integration to move to (lib/config-migrate-webhooks.ts).
type WebhookRow = {
  key: string;
  service: WebhookService;
  id?: string;
  label: string;
  enabled: boolean;
  token: string;
  url: string;
  // Where the link leads with the field blank: the integration's address.
  fallbackUrl: string;
  // What a type's webhook from before says of itself, and whether turning
  // it off removes it (once its type has an integration to post to).
  note?: string;
  removable?: boolean;
  set: (patch: Partial<IntegrationWebhook>) => void;
};

const BLANK_WEBHOOK: IntegrationWebhook = { enabled: false, token: "", url: "" };

function webhookRows(
  webhooks: Settings["webhooks"],
  integrations: Integration[],
  apps: readonly OpenableApp[],
  edit: Pick<SettingsDraft, "updateWebhookService" | "updateIntegration">
): WebhookRow[] {
  const labels = integrationLabels(integrations);
  const firsts = new Set(WEBHOOK_SERVICES.flatMap((service) => integrations.find((i) => i.type === service)?.id ?? []));
  // A type's webhook from before, which the server moves to the first
  // integration of its type when it has none of its own: shown as that
  // integration's, as the server holds it, so the page never mints a new
  // token over the one already pasted. Its placeholder token saves as the
  // stored one.
  const takesOver = (i: Integration, service: WebhookService) => firsts.has(i.id) && !i.webhook && webhooks[service].token !== "";
  const moved = new Set<WebhookService>();
  const own: WebhookRow[] = integrations.flatMap((i) => {
    const service = webhookServiceOf(i);
    if (!service) return [];
    const legacy = takesOver(i, service);
    if (legacy) moved.add(service);
    const w = i.webhook ?? (legacy ? { ...webhooks[service] } : BLANK_WEBHOOK);
    return [
      {
        key: `i:${i.id}`,
        service,
        id: i.id,
        label: labels[i.id],
        enabled: w.enabled,
        token: w.token,
        url: w.url,
        fallbackUrl: openAddress(i, integrations, apps) ?? "",
        set: (patch) => edit.updateIntegration(i.id, { webhook: { ...w, ...patch } }),
      },
    ];
  });
  // One that stays a type's own: no integration of its type yet, or the
  // first already has a webhook of its own.
  const legacy: WebhookRow[] = WEBHOOK_SERVICES.filter((service) => webhooks[service].token !== "" && !moved.has(service)).map((service) => {
    const beside = integrations.some((i) => i.type === service);
    return {
      key: `s:${service}`,
      service,
      // Beside an integration of its type, told apart from it.
      label: beside ? `${WEBHOOK_LABELS[service]}, earlier address` : WEBHOOK_LABELS[service],
      enabled: webhooks[service].enabled,
      token: webhooks[service].token,
      url: webhooks[service].url,
      fallbackUrl: "",
      note: beside
        ? `The address from before each ${WEBHOOK_LABELS[service]} had its own. Once ${WEBHOOK_LABELS[service]} posts to its new one, turn this off to remove it.`
        : `The address from before each ${WEBHOOK_LABELS[service]} had its own. It moves to the first ${WEBHOOK_LABELS[service]} you connect, and keeps working.`,
      removable: beside,
      set: (patch) => edit.updateWebhookService(service, patch),
    };
  });
  // Grouped by type, Sonarrs together, each type in the Integrations
  // page's order.
  const order = (r: WebhookRow) => WEBHOOK_SERVICES.indexOf(r.service);
  return [...own, ...legacy].sort((a, b) => order(a) - order(b));
}
