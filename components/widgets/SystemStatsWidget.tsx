"use client";

import SectionTitle from "../SectionTitle";
import CardScroll from "./CardScroll";
import { useViewerUnits } from "../PrefsProvider";
import { temperatureIn } from "@/lib/weather";
import type { SystemStats } from "@/lib/system-stats";

// System Stats card: CPU load, memory pressure, and disk fill of whatever is
// running the app, and its load average, temperature, network and uptime where
// the card is set to have them (#1234), collected server-side per render (lib/system-stats.ts) and
// passed in as a static snapshot — no client polling. The footer names what
// the CPU/memory numbers describe ("this container" vs "the host machine"),
// the expectation-setting #153's design demands: a container without host
// mounts genuinely cannot see the host, and the card must not imply it does.

// Shared with the Monitor cards (lib/format.ts), so the figures match.
export { formatBytes } from "@/lib/format";
import { formatBytes, formatSpeed, sizesWhole, uptimeLabel } from "@/lib/format";

// Exported for the Monitor cards (components/monitor/*), which show the same
// thin accent bar — one definition so the figures and the bars match (#212).
export function Meter({ percent }: { percent: number }) {
  const pct = Math.min(100, Math.max(0, percent));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-fg/10">
      {/* Width is a runtime value, so it stays an inline style (the same
          pattern as the weather range bars); the gradient rides the theme's
          accent variables like CalendarMonth's accent fills. */}
      <div
        className="h-full rounded-full forced-color-adjust-none bg-gradient-to-r from-[var(--accent-from)] to-[var(--accent-to)]"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// `percent`: for a row that's a share of something, which has a bar.
type Row = { label: string; detail: string; note?: string; percent?: number };

function StatRow({
  label,
  detail,
  note,
  percent,
}: Row) {
  return (
    <li className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
      {/* Wrap, never truncate: on a narrow card the figure moves to its own
          line under the label instead of eating it ("Memory" must not become
          "Me…" — the #145 rule). */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="break-words text-sm text-ink-80">{label}</span>
        <span className="shrink-0 text-sm tabular-nums text-ink-60">{detail}</span>
      </div>
      {note && <span className="-mt-1 text-xs text-ink-45">{note}</span>}
      {percent !== undefined && <Meter percent={percent} />}
    </li>
  );
}

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const said = (names: string[]) => {
  const words = listed(names);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${names.length > 1 ? "are" : "is"}`;
};

// Whose figures they are. In a container some are its own and the rest the
// machine's (lib/system-stats.ts), and it says which are which.
function scopeWords({ source, cpu, memory, load, temperature, network, uptime }: SystemStats): string {
  const rows: [name: string, host: boolean][] = [
    ...(cpu ? [["CPU", source === "host"] as [string, boolean]] : []),
    ...(load ? [["load", load.host] as [string, boolean]] : []),
    ...(temperature ? [["temperature", true] as [string, boolean]] : []),
    ...(memory ? [["memory", source === "host"] as [string, boolean]] : []),
    ...(network ? [["network", network.host] as [string, boolean]] : []),
    ...(uptime ? [["uptime", uptime.host] as [string, boolean]] : []),
  ];
  const own = rows.filter(([, host]) => !host).map(([name]) => name);
  const machine = rows.filter(([, host]) => host).map(([name]) => name);
  if (own.length > 0 && machine.length > 0) return `${said(own)} this container's; ${listed(machine)} ${machine.length > 1 ? "are" : "is"} the host machine's`;
  // Disks alone are neither's to say: it goes by how the card reads.
  return own.length > 0 || (machine.length === 0 && source === "container") ? "Measuring this container's resources" : "Measuring the host machine";
}

// Whether there's a row to show: with everything switched off, or a server
// without a sensor for the one that's on, there's no card.
export const hasStats = ({ cpu, memory, disks, load, temperature, network, uptime }: SystemStats): boolean =>
  Boolean(cpu || (memory && memory.totalBytes > 0) || disks.some((d) => d.totalBytes > 0) || load || temperature || network || uptime);

export default function SystemStatsWidget({
  title,
  stats,
  showTitle = true,
}: {
  title: string;
  stats: SystemStats;
  // Show the section heading; the layout editor's label toggle turns it off.
  showTitle?: boolean;
}) {
  // The CPU's temperature, as the weather and the sensors say theirs.
  const units = useViewerUnits() ?? "metric";
  const rows: Row[] = [];
  if (stats.cpu) {
    rows.push({
      label: "CPU",
      detail: `${stats.cpu.percent.toFixed(0)}%`,
      percent: stats.cpu.percent,
    });
  }
  if (stats.load) {
    const { one, five, fifteen } = stats.load;
    rows.push({ label: "Load", detail: [one, five, fifteen].map((n) => n.toFixed(2)).join(" · "), note: "Averaged over 1, 5 and 15 minutes" });
  }
  if (stats.temperature) rows.push({ label: "CPU temperature", detail: `${Math.round(temperatureIn(stats.temperature.celsius, "metric", units))}\u00a0${units === "metric" ? "°C" : "°F"}` });
  if (stats.memory && stats.memory.totalBytes > 0) {
    const pct = (stats.memory.usedBytes / stats.memory.totalBytes) * 100;
    rows.push({
      label: "Memory",
      detail: `${formatBytes(stats.memory.usedBytes)} of ${formatBytes(stats.memory.totalBytes)}`,
      percent: pct,
    });
  }
  for (const disk of stats.disks) {
    if (disk.totalBytes <= 0) continue;
    rows.push({
      label: disk.label,
      detail: `${formatBytes(disk.usedBytes)} of ${formatBytes(disk.totalBytes)}`,
      percent: (disk.usedBytes / disk.totalBytes) * 100,
    });
  }
  if (stats.network) {
    const pace = stats.network;
    rows.push({ label: "Network", detail: "measuring" in pace ? "Being measured" : sizesWhole(`${formatSpeed(pace.inPerSecond)} in, ${formatSpeed(pace.outPerSecond)} out`) });
  }
  if (stats.uptime) rows.push({ label: "Uptime", detail: uptimeLabel(stats.uptime.seconds) });
  return (
    <section>
      {showTitle && title.trim() !== "" && <SectionTitle>{title}</SectionTitle>}
      <div className="glass-card p-6">
        <CardScroll>
          <ul className="divide-y divide-fg/10" data-rows>
            {rows.map((row, i) => (
              <StatRow key={`${row.label}-${i}`} {...row} />
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-ink-45">{scopeWords(stats)}</p>
        </CardScroll>
      </div>
    </section>
  );
}
