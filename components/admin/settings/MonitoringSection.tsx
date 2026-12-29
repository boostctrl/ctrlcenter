"use client";

import { STATUS_RANGES } from "@/lib/status";
import { channelNamer } from "@/lib/alert-channels";
import { alertDelay, delayWords } from "@/lib/alert-delay";
import { Card, ControlRow, NumberRow, SelectField } from "../ui";
import { ChipGroup } from "@/components/ChipGroup";
import { INTERVAL_PRESETS } from "./constants";
import type { SettingsDraft } from "./useSettingsDraft";

// The switch-and-defaults cards of two pages (#584): Checks and Alerts.
// `only` says which this one is. What each page lists under its card (every
// app's check, the alert channels) is the page's own (#589).
export default function MonitoringSection({ d, only }: { d: SettingsDraft; only: "checks" | "alerts" }) {
  const { settings, setSettings, alerts, updateAlerts } = d;
  return (
    <>
      {only === "checks" && (
      <Card
        title="Status checks"
        intro="Show whether each app is up, on the boards and the Status page, and record its uptime. The server checks each app at its address, or at its Address to check, so leave this off if it can't reach them. A push check needs none: its job calls the server."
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
              hint="How often the server checks each app. The boards, the Status page and its 90-day history all show these checks. How they show it is Site look's to say, under App status."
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
        intro="Notify you when an app goes down or recovers, an API widget crosses its thresholds, or an integration reports a problem, through the channels below. An app's alerts need the status checks on."
        toggle={{
          checked: alerts.enabled,
          onChange: (enabled) => updateAlerts({ enabled }),
        }}
      >
        {alerts.enabled && (
          <>
            <NumberRow
              label="Confirmations before down"
              hint={[
                "How many whole checks in a row must fail first, or readings past an API widget's threshold or with an integration's problem.",
                settings.statusChecks &&
                  `As set, an app checked every ${settings.statusInterval === 1 ? "minute" : `${settings.statusInterval} minutes`} can be down for ${delayWords(
                    alertDelay({}, { interval: settings.statusInterval, confirmations: alerts.confirmations })
                  )} before an alert goes out.`,
                "An app's own Interval changes that, and its Retries are extra tries within each check.",
              ]
                .filter(Boolean)
                .join(" ")}
              min={1}
              max={10}
              value={alerts.confirmations}
              onChange={(confirmations) => updateAlerts({ confirmations })}
            />

          </>
        )}
      </Card>
      )}

      {/* Each person's own bell (#635): apart from the alerts above, so
          members can be told without the admin's channels. */}
      {only === "alerts" && (
        <Card
          title="Members' notifications"
          intro="Let everyone who signs in follow the apps they can see, and get a bell that tells them when one goes down or comes back, and of maintenance and announcements. Each chooses on their account page. Off, nobody sees any of it. Needs the status checks, not a channel."
          toggle={{
            checked: alerts.members.enabled,
            onChange: (enabled) => updateAlerts({ members: { ...alerts.members, enabled } }),
            label: "Members' notifications",
          }}
        >
          {alerts.members.enabled && <MemberEmail d={d} />}
        </Card>
      )}

    </>
  );
}

// Whether members may have their notifications by email too, and through
// which email channel: its server and From, with each person's own address
// in place of its To. They confirm the address with a code first, and it
// stays off until they turn it on. The channel's own switch is about your
// alerts, so it can be off.
function MemberEmail({ d }: { d: SettingsDraft }) {
  const { alerts, updateAlerts } = d;
  const name = channelNamer(alerts.channels);
  const emails = alerts.channels.filter((c) => c.type === "email");
  const picked = emails.find((c) => c.id === alerts.members.emailChannel);
  const ready = picked && picked.smtp.host.trim() && picked.smtp.from.trim();
  // A channel since removed still reads as picked, so the choice can be seen
  // and changed.
  const gone = alerts.members.emailChannel && !picked;
  return (
    <SelectField
      label="Their email goes through"
      value={alerts.members.emailChannel}
      onChange={(e) => updateAlerts({ members: { ...alerts.members, emailChannel: e.target.value } })}
      hint={
        !alerts.members.emailChannel
          ? emails.length
            ? "No email: their bell alone."
            : "No email: their bell alone. Add an email channel below to offer it."
          : gone
            ? "That channel is gone, so nobody is emailed. Pick another."
            : ready
              ? "Each person confirms their address with a code, then turns it on. Their quiet hours are their own."
              : "That channel needs its server and From before anyone can be emailed."
      }
    >
      <option value="">No email</option>
      {emails.map((c) => (
        <option key={c.id} value={c.id}>
          {name(c)}
        </option>
      ))}
      {gone && <option value={alerts.members.emailChannel}>A removed channel</option>}
    </SelectField>
  );
}
