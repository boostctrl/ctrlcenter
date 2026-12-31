"use client";

import { useState } from "react";
import type { TruenasApp, TruenasDetail as TruenasDetailData, TruenasDisk, TruenasPool, TruenasPoolDetail } from "@/lib/services/truenas";
import { formatBytes, uptimeLabel } from "@/lib/format";
import { useNow } from "@/components/useNow";
import {
  Donut,
  Dot,
  EmptyRow,
  Glyph,
  GlyphBubble,
  LINE_FIT,
  List,
  NAME_FIT,
  Notices,
  Pill,
  Row,
  Section,
  Stat,
  StatGrid,
  UsageBar,
  ago,
  useMounted,
  type ChartColor,
  type Tone,
} from "../kit";
import { MovingCharts } from "../kit/timeline";
import { diskHeat } from "../unraid-words";
import { diskChart, gaveNone, unnamedDisks } from "./disk-chart";

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const pct = (r: number) => `${Math.round(r * 100)}%`;

// TrueNAS's page (#515), on the page kit (#508): its alerts, each pool's
// health and how full it is, and the apps on its Docker engine (SCALE
// 24.10+) with the containers each runs. Read-only by design: TrueNAS write
// actions are out of scope.

// How full a pool is, as a tone: past 90% it's urgent, past 80% (where
// TrueNAS itself starts warning) it needs a look.
const fullness = (ratio: number): Tone | undefined => (ratio >= 0.9 ? "down" : ratio >= 0.8 ? "warn" : undefined);

const APP_STATE: Record<string, { tone: Tone; label: string }> = {
  RUNNING: { tone: "up", label: "Running" },
  STOPPED: { tone: "muted", label: "Stopped" },
  DEPLOYING: { tone: "info", label: "Deploying" },
  CRASHED: { tone: "down", label: "Crashed" },
};
const appState = (a: TruenasApp) =>
  APP_STATE[a.state] ?? { tone: "muted" as Tone, label: a.state.charAt(0) + a.state.slice(1).toLowerCase() };

function containerTone(state: string): Tone {
  if (state === "running") return "up";
  if (state === "exited" || state === "dead" || state === "stopped") return "down";
  return "warn";
}

// "Scrubbed 3d ago · no errors": a pool's last scrub or resilver.
function scanLine(scan: TruenasPoolDetail["scan"] | undefined, now: number | null): string {
  if (!scan) return "";
  const verb = scan.kind === "resilver" ? "Resilvered" : "Scrubbed";
  if (scan.state === "scanning") return scan.kind === "resilver" ? "Resilvering now" : "Scrubbing now";
  const when = scan.at !== null && now !== null ? ` ${ago(scan.at, now)}` : "";
  const errors = scan.errors > 0 ? `${scan.errors} error${scan.errors === 1 ? "" : "s"}` : "no errors";
  return `${verb}${when} · ${errors}`;
}

const heat = (d: TruenasDisk) => diskHeat({ temperature: d.temperature, ssd: d.kind === "SSD" });

function PoolRow({ pool, scan, now }: { pool: TruenasPool; scan?: TruenasPoolDetail["scan"]; now: number | null }) {
  const used = pool.usedRatio;
  const scanned = scanLine(scan, now);
  return (
    <Row
      leading={<GlyphBubble name="disk" tone={pool.healthy ? "muted" : "down"} />}
      primary={pool.name}
      title={pool.name}
      secondary={
        used !== null
          ? [`${Math.round(used * 100)}% used`, pool.free !== null ? `${formatBytes(pool.free)} free` : "", scanned].filter(Boolean).join(" · ")
          : scanned || "Size not reported"
      }
      trailing={<Pill tone={pool.healthy ? "up" : "down"}>{pool.status.charAt(0) + pool.status.slice(1).toLowerCase()}</Pill>}
      below={used !== null ? <UsageBar ratio={used} tone={fullness(used)} /> : undefined}
    />
  );
}

function AppRow({ app }: { app: TruenasApp }) {
  const [open, setOpen] = useState(false);
  const state = appState(app);
  const count = app.containers ?? app.containerList.length;
  const head = (
    <>
      <GlyphBubble name="box" tone={state.tone === "up" ? "muted" : state.tone} />
      <div className="min-w-0 flex-1">
        <p className={`text-sm text-ink-85 ${NAME_FIT}`} title={app.name}>
          {app.name}
        </p>
        <p className={`text-xs text-ink-50 ${LINE_FIT}`}>
          {count} container{count === 1 ? "" : "s"}
          {app.containerList.length > 0 && ` · ${app.containerList.map((c) => c.name).join(", ")}`}
        </p>
      </div>
      <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
        {app.upgradeAvailable && <Pill tone="info">Update</Pill>}
        <Pill tone={state.tone}>{state.label}</Pill>
      </span>
    </>
  );
  if (app.containerList.length === 0) {
    return <li className="flex items-center gap-3 px-5 py-3">{head}</li>;
  }
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-fg/[0.03]"
      >
        {head}
        <span className={`shrink-0 text-ink-45 transition-transform ${open ? "rotate-90" : ""}`}>
          <Glyph name="chevron" />
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-fg/[0.07] border-t border-fg/[0.07] bg-fg/[0.02]">
          {app.containerList.map((c, i) => (
            <li key={`${c.name}-${i}`} className="flex items-center gap-3 py-2.5 pr-5 pl-[4.25rem]">
              <Dot tone={containerTone(c.state)} />
              {/* The image under the name for a finger, each in full (#1476). */}
              <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:not-pointer-coarse:flex-row sm:not-pointer-coarse:items-center">
                <span className={`min-w-0 flex-1 text-sm text-ink-80 ${NAME_FIT}`}>{c.name}</span>
                {c.image && <span className={`min-w-0 font-mono text-xs text-ink-50 ${LINE_FIT}`}>{c.image}</span>}
              </span>
              {/* In words too: the dot's color alone doesn't say it (#518). */}
              <span className="shrink-0 text-xs text-ink-50">{c.state}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// The disks come hottest first.
const hottestOf = (data: TruenasDetailData | null) => data?.disks.find((d) => d.temperature !== null);
const fullestOf = (data: TruenasDetailData) => data.pools.reduce<TruenasPool | null>((top, p) => (p.usedRatio !== null && (top === null || p.usedRatio > (top.usedRatio ?? 0)) ? p : top), null);
const runningOf = (data: TruenasDetailData) => data.apps.filter((a) => a.running).length;

// Null for one that hasn't answered since its address was changed: what was
// recorded of it is still here (#1530).
export function TruenasCharts({ data }: { data: TruenasDetailData | null }) {
  const sys = data?.system;
  return (
    <MovingCharts
      kept={data === null}
      none={(history) => (gaveNone(history, ["load", "services", "cache"], [sys?.load?.[0], sys?.inUse?.services, hottestOf(data)?.temperature]) ? "TrueNAS gave no load, memory or disk temperatures" : null)}
      charts={(history) => [
        {
          title: "Load average",
          metrics: [{ key: "load", label: "Load average", color: 1, now: sys?.load?.[0] }],
          format: (v) => v.toFixed(2),
          note: sys?.cores ? `A load of ${sys.cores} keeps ${sys.cores === 1 ? "its one core" : `all ${sys.cores} cores`} busy.` : undefined,
        },
        {
          // As TrueNAS's own dashboard splits it: the cache gives way.
          title: "Memory in use",
          metrics: [
            { key: "services", label: "Services", color: 1, now: sys?.inUse?.services },
            { key: "cache", label: "ZFS cache", color: 2, now: sys?.inUse?.cache },
          ],
          format: pct,
        },
        ...(data
          ? diskChart(
              [...data.disks]
                .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
                // Its pool, or its model where it's in none: "sdg" alone said
                // little of which it is (#1530).
                .map((d) => ({ metric: d.metric, label: d.pool || d.model ? `${d.name} (${d.pool || d.model})` : d.name, temperature: d.temperature, ssd: d.kind === "SSD" })),
              history
            )
          : unnamedDisks("TrueNAS", history)),
        {
          title: "Fullest pool",
          metrics: [{ key: "used", label: "Fullest pool", color: 1, now: data ? (fullestOf(data)?.usedRatio ?? undefined) : undefined }],
          format: pct,
        },
        {
          title: "Apps running",
          metrics: [{ key: "apps", label: "Apps running", color: 3, now: !data || data.unread?.includes("apps") ? undefined : runningOf(data) }],
          format: count,
        },
      ]}
    />
  );
}

export default function TruenasDetail({ data }: { data: TruenasDetailData }) {
  const mounted = useMounted();
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  const sys = data.system;
  const load = sys?.load && sys.cores ? sys.load[0] / sys.cores : null;
  const hottest = hottestOf(data);
  // Capacity: what each pool uses, then what's free across them all.
  const capacity = data.poolDetail.filter((p) => p.size !== null && p.used !== null);
  const totalSize = capacity.reduce((sum, p) => sum + (p.size ?? 0), 0);
  const totalUsed = capacity.reduce((sum, p) => sum + (p.used ?? 0), 0);
  const scanOf = (name: string) => data.poolDetail.find((p) => p.name === name)?.scan;
  const unhealthy = data.pools.filter((p) => !p.healthy).length;
  const free = data.pools.reduce((sum, p) => sum + (p.free ?? 0), 0);
  const fullest = fullestOf(data);
  const running = runningOf(data);
  const crashed = data.apps.filter((a) => a.state === "CRASHED").length;
  const updates = data.apps.filter((a) => a.upgradeAvailable).length;
  const critical = data.alerts.filter((a) => a.level === "critical").length;
  // A list that didn't come back is empty here: not none (#1138).
  const unread = (part: "apps" | "alerts") => data.unread?.includes(part) === true;
  const alerts = [...data.alerts].sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
  // Problem apps first, then by name.
  const apps = [...data.apps].sort(
    (a, b) => Number(a.running) - Number(b.running) || a.name.localeCompare(b.name)
  );

  return (
    <div className="flex flex-col gap-6">
      <StatGrid six>
        <Stat
          label="Pools"
          value={data.pools.length}
          tone={unhealthy ? "down" : undefined}
          hint={unhealthy ? `${unhealthy} not healthy` : "All healthy"}
        />
        <Stat
          label="Free space"
          value={formatBytes(free)}
          hint={fullest?.usedRatio != null ? `Fullest: ${fullest.name}, ${Math.round(fullest.usedRatio * 100)}% used` : undefined}
          visual={fullest?.usedRatio != null ? <UsageBar ratio={fullest.usedRatio} tone={fullness(fullest.usedRatio)} /> : undefined}
        />
        <Stat
          label="Apps running"
          value={unread("apps") ? "—" : running}
          unit={unread("apps") ? undefined : `of ${data.apps.length}`}
          tone={crashed ? "down" : undefined}
          hint={unread("apps") ? "Couldn't be read" : [crashed ? `${crashed} crashed` : null, updates ? `${updates} with updates` : null].filter(Boolean).join(" · ") || "All up to date"}
        />
        <Stat
          label="Alerts"
          value={unread("alerts") ? "—" : data.alerts.length}
          tone={critical ? "down" : data.alerts.length || unread("alerts") ? "warn" : undefined}
          hint={unread("alerts") ? "Couldn't be read" : data.alerts.length ? (critical ? `${critical} critical` : "Warnings only") : "None active"}
        />
        <Stat
          label="Uptime"
          value={sys?.uptimeSeconds ? uptimeLabel(sys.uptimeSeconds) : "—"}
          hint={sys?.version ? sys.version.replace(/^TrueNAS-/, "") : undefined}
        />
        <Stat
          label="Load"
          value={sys?.load ? sys.load[0].toFixed(2) : "—"}
          tone={load !== null && load >= 1 ? "warn" : undefined}
          hint={
            sys?.cores
              ? `${sys.cores} cores${sys.memory ? ` · ${formatBytes(sys.memory)} memory` : ""}`
              : hottest
                ? `Hottest disk ${hottest.temperature}°C`
                : undefined
          }
          visual={load !== null ? <UsageBar ratio={load} tone={load >= 1 ? "warn" : undefined} /> : undefined}
        />
      </StatGrid>

      <TruenasCharts data={data} />

      {alerts.length > 0 && (
        <Section title="Alerts" count={alerts.length} flush>
          <Notices
            items={alerts.map((a) => ({
              tone: a.level === "critical" ? "down" : "warn",
              label: a.level === "critical" ? "Critical" : "Warning",
              message: a.message,
            }))}
          />
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Section
          title="Capacity"
          description={totalSize > 0 ? `${formatBytes(totalUsed)} used of ${formatBytes(totalSize)} across ${capacity.length} pool${capacity.length === 1 ? "" : "s"}.` : undefined}
        >
          {totalSize > 0 ? (
            <Donut
              label="Space by pool"
              center={`${Math.round((totalUsed / totalSize) * 100)}%`}
              caption="used"
              parts={[
                ...capacity.slice(0, 5).map((p, i) => ({
                  label: `${p.name} used`,
                  value: p.used ?? 0,
                  color: (i + 1) as ChartColor,
                  display: formatBytes(p.used ?? 0),
                })),
                { label: "Free", value: totalSize - totalUsed, color: "muted" as ChartColor, display: formatBytes(totalSize - totalUsed) },
              ]}
            />
          ) : (
            <p className="py-6 text-center text-sm text-ink-50">TrueNAS didn&apos;t report the pools&apos; sizes.</p>
          )}
        </Section>

        <Section title="Pools" count={data.pools.length} flush>
          {data.pools.length > 0 ? (
            <List>
              {data.pools.map((p, i) => (
                <PoolRow key={`${p.name}-${i}`} pool={p} scan={scanOf(p.name)} now={now} />
              ))}
            </List>
          ) : (
            <EmptyRow>No pools.</EmptyRow>
          )}
        </Section>
      </div>

      {/* Each as tall as it is: beside a long list of disks, the apps' card
          ended in a blank stretch (#1484). */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Section title="Disks" count={data.disks.length} description="Hottest first." flush>
          {data.disks.length > 0 ? (
            <List>
              {data.disks.map((d) => {
                const h = heat(d);
                return (
                  <Row
                    key={d.name}
                    leading={<GlyphBubble name="disk" tone={h.tone ?? "muted"} />}
                    primary={<span className="font-mono text-[13px]">{d.name}</span>}
                    title={d.model || d.name}
                    secondary={[d.model, d.size !== null ? formatBytes(d.size) : "", d.kind, d.pool ? `in ${d.pool}` : "Not in a pool"].filter(Boolean).join(" · ")}
                    trailing={d.temperature !== null ? <Pill tone={h.tone ?? "muted"}>{d.temperature}°C</Pill> : undefined}
                    below={d.temperature !== null ? <UsageBar ratio={h.ratio} tone={h.tone} className="h-1" /> : undefined}
                  />
                );
              })}
            </List>
          ) : (
            <EmptyRow>TrueNAS didn&apos;t report its disks.</EmptyRow>
          )}
        </Section>

        <Section title="Apps" count={unread("apps") ? undefined : data.apps.length} flush>
          {apps.length > 0 ? (
            <ul className="divide-y divide-fg/[0.07]">
              {apps.map((a, i) => (
                <AppRow key={`${a.name}-${i}`} app={a} />
              ))}
            </ul>
          ) : (
            <EmptyRow>{unread("apps") ? "TrueNAS didn't list its apps." : "No apps installed."}</EmptyRow>
          )}
        </Section>
      </div>
    </div>
  );
}
