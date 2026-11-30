"use client";

import { STATUS_RANGES } from "@/lib/status";
import { Card, ControlRow, NumberRow } from "../ui";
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
              hint="Consecutive failed checks required first, or readings past an API widget's threshold or with an integration's problem."
              min={1}
              max={10}
              value={alerts.confirmations}
              onChange={(confirmations) => updateAlerts({ confirmations })}
            />

          </>
        )}
      </Card>
      )}

    </>
  );
}
