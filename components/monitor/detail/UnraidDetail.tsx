"use client";

import type { UnraidContainer, UnraidDetail as UnraidDetailData, UnraidDisk, UnraidDiskKind, UnraidParity, UnraidVm } from "@/lib/services/unraid";
import {
  OPERATION_NAMES,
  arraySetUp,
  arrayStateWords,
  crashedVms,
  diskIssue,
  diskState,
  grouped,
  parityIssue,
  parityTimeLeft,
  unraidProblemList,
} from "@/lib/services/unraid-health";
import { formatBytes, formatUnraidSize, formatUnraidUse, uptimeLabel } from "@/lib/format";
import { useNow } from "@/components/useNow";
import { useConfirm } from "@/components/admin/Confirm";
import { diskHeat, durationLabel, fullness, parityPill, stoppedAt } from "../unraid-words";
import { useMonitorAction } from "../actions";
import {
  Donut,
  Dot,
  EmptyRow,
  GlyphBubble,
  List,
  Notices,
  Pill,
  Row,
  Section,
  Stat,
  StatGrid,
  TurnOnActions,
  UsageBar,
  ago,
  useMounted,
  type ChartColor,
  type Tone,
} from "../kit";
import { diskMetric } from "@/lib/disk-metric";
import { MovingCharts } from "../kit/timeline";
import Containers, { type ContainerAction } from "./Containers";
import { diskChart, gaveNone, unnamedDisks } from "./disk-chart";

// Unraid's page (#1133), on the page kit: the array and its space, the
// parity check, each disk with its status, temperature and errors, the
// Docker containers, the VMs, and the notifications Unraid raised that are
// still unread. With actions on, each container can be started, stopped or
// restarted (stop and restart confirmed), as a Docker host's can (#650).
// Nothing is done to the VMs or the array from here.

const count = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const pct = (r: number) => `${Math.round(r * 100)}%`;
const plural = (n: number, w: string) => `${grouped(n)} ${w}${n === 1 ? "" : "s"}`;
// Kept on one line: "26h 0m" wrapped between its parts on a phone, and
// "4.4 TB" between its figure and its unit.
const NBSP = "\u00a0";
const size = (n: number) => formatUnraidSize(n).replace(" ", NBSP);
const bytes = (n: number) => formatUnraidUse(n).replace(" ", NBSP);
// "9h ago", kept together the same way.
const since = (at: number, now: number) => ago(at, now).replace(" ", NBSP);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Unraid's percentages, as the shares they're recorded as.
const ofHundred = (v: number | null | undefined) => (v == null ? undefined : v / 100);

const VM_STATES: Record<string, { tone: Tone; label: string }> = {
  RUNNING: { tone: "up", label: "Running" },
  IDLE: { tone: "up", label: "Idle" },
  PAUSED: { tone: "warn", label: "Paused" },
  PMSUSPENDED: { tone: "warn", label: "Suspended" },
  SHUTDOWN: { tone: "muted", label: "Shutting down" },
  SHUTOFF: { tone: "muted", label: "Shut off" },
  CRASHED: { tone: "down", label: "Crashed" },
  NOSTATE: { tone: "muted", label: "No state" },
};
const vmState = (v: UnraidVm) => VM_STATES[v.state] ?? { tone: "muted" as Tone, label: capital(v.state.toLowerCase()) };

const KIND_HEADINGS: Record<UnraidDiskKind, string> = { parity: "Parity", data: "Data", cache: "Pools" };

// The notifications listed: the rest are counted, and read in Unraid.
const NOTICES_SHOWN = 10;

function DiskRow({ disk: d, parity }: { disk: UnraidDisk; parity: UnraidParity }) {
  const h = diskHeat(d);
  const issue = diskIssue(d, parity);
  const state = diskState(d, parity);
  const usedRatio = d.fsSize && d.fsUsed !== null ? d.fsUsed / d.fsSize : null;
  // The drive's size, then its file system's use: "1 TB SSD", "btrfs:
  // 58% used, 420 GB free".
  const space =
    usedRatio !== null && d.fsSize
      ? `${d.fsType ? `${d.fsType}: ` : ""}${Math.round(usedRatio * 100)}% used${d.fsFree !== null ? `, ${bytes(d.fsFree)} free` : ""}`
      : "";
  return (
    <Row
      leading={<GlyphBubble name="disk" tone={issue ? "down" : (h.tone ?? "muted")} />}
      primary={
        <>
          {d.label}
          {/* A space, not only a margin: a screen reader ran "Disk 1sdc" together. */}
          {d.device && (
            <>
              {" "}
              <span className="ml-1 font-mono text-[12px] text-ink-50">{d.device}</span>
            </>
          )}
        </>
      }
      title={d.label}
      secondary={[d.size !== null ? `${size(d.size)} ${d.ssd ? "SSD" : "HDD"}` : d.ssd ? "SSD" : "HDD", space].filter(Boolean).join(" · ")}
      trailing={
        <>
          {state ? <Pill tone="down">{state.pill}</Pill> : null}
          {d.errors > 0 ? <Pill tone="down">{plural(d.errors, "error")}</Pill> : null}
          {/* A disk that isn't there isn't spun down. */}
          {d.temperature !== null ? (
            <Pill tone={h.tone ?? "muted"}>{d.temperature}°C</Pill>
          ) : d.spunDown && d.device ? (
            <Pill tone="muted">Spun down</Pill>
          ) : null}
        </>
      }
      below={usedRatio !== null ? <UsageBar ratio={usedRatio} tone={fullness(usedRatio)} className="h-1" /> : undefined}
    />
  );
}

const hottestOf = (data: UnraidDetailData | null) => (data?.disks ?? []).reduce<UnraidDisk | null>((top, d) => (d.temperature !== null && (top === null || d.temperature > (top.temperature ?? 0)) ? d : top), null);

// Space by data disk: the five fullest, each with the colour its temperature
// has on the chart too, and the rest.
function spaceOf(data: UnraidDetailData | null) {
  const filled = (data?.disks ?? []).filter((d) => d.kind === "data" && d.fsUsed !== null && d.fsSize);
  const shown = [...filled].sort((x, y) => (y.fsUsed ?? 0) - (x.fsUsed ?? 0)).slice(0, 5);
  const colorOf = (d: UnraidDisk) => (shown.includes(d) ? ((shown.indexOf(d) + 1) as ChartColor) : undefined);
  return { filled, shown, colorOf };
}

// The containers running, as the chart's legend says it: none while the array
// is stopped, unknown while Docker doesn't answer.
const runningNow = (data: UnraidDetailData | null) => (!data ? undefined : !data.array.started ? 0 : data.unread?.includes("containers") ? undefined : data.containerTotals.running);

// Null for one that hasn't answered since its address was changed: what was
// recorded of it is still here (#1530).
export function UnraidCharts({ data }: { data: UnraidDetailData | null }) {
  const sys = data?.system;
  const { colorOf } = spaceOf(data);
  return (
    <MovingCharts
      kept={data === null}
      none={(history) => (gaveNone(history, ["cpu", "mem"], [sys?.cpuLoad, sys?.memoryLoad, hottestOf(data)?.temperature]) ? "Unraid gave no CPU, memory or disk temperatures" : null)}
      charts={(history) => [
        {
          title: "CPU and memory",
          metrics: [
            { key: "cpu", label: "CPU", color: 1, now: ofHundred(sys?.cpuLoad) },
            { key: "mem", label: "Memory", color: 2, now: ofHundred(sys?.memoryLoad) },
          ],
          format: pct,
          note: sys?.memory ? `Of ${sys.cores ? `${plural(sys.cores, "core")} and ` : ""}${formatBytes(sys.memory).replace(" ", NBSP)} of memory.` : undefined,
        },
        ...(data
          ? diskChart(
              data.disks.map((d) => ({ metric: diskMetric(d.id), label: d.label, temperature: d.temperature, ssd: d.ssd, asleep: d.device === "" ? undefined : d.spunDown, color: colorOf(d) })),
              history
            )
          : unnamedDisks("Unraid", history)),
        {
          title: "Array used",
          metrics: [{ key: "used", label: "Array used", color: 1, now: data?.array.usedRatio ?? undefined }],
          format: pct,
        },
        {
          title: "Containers running",
          metrics: [{ key: "containers", label: "Containers running", color: 3, now: runningNow(data) }],
          format: count,
        },
      ]}
    />
  );
}

export default function UnraidDetail({
  data,
  actionsAllowed = false,
  onActed,
}: {
  data: UnraidDetailData;
  actionsAllowed?: boolean;
  onActed?: () => void;
}) {
  const confirm = useConfirm();
  const { run, ...acting } = useMonitorAction(onActed);
  const onAction = async (action: ContainerAction, c: UnraidContainer) => {
    if (acting.busy.has(c.id)) return;
    if (action !== "start") {
      const verb = action === "stop" ? "Stop" : "Restart";
      const ok = await confirm({ title: `${verb} container`, message: `${verb} “${c.name}”?`, confirmLabel: verb, danger: action === "stop" });
      if (!ok) return;
    }
    await run(c.id, { service: "unraid", action, container: c.id }, `${action} ${c.name}`);
  };
  const mounted = useMounted();
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  const a = data.array;
  const p = data.parity;
  const sys = data.system;
  const n = data.notifications.unread;
  const t = data.containerTotals;
  const unread = (part: NonNullable<UnraidDetailData["unread"]>[number]) => data.unread?.includes(part) === true;
  // What Unraid refused the key, with what it needs (#1133's try-out).
  const refused = data.refused ?? {};
  const byKind = (kind: UnraidDiskKind) => data.disks.filter((d) => d.kind === kind);
  const dataDisks = byKind("data");
  const parities = byKind("parity");
  const pools = byKind("cache");
  // A disk list Unraid didn't send whole this time: what it holds isn't all
  // of its kind, and none of it isn't none there.
  const listUnread = (kind: UnraidDiskKind) => unread(`disks:${kind}`);
  const listsUnread = (["parity", "data", "cache"] as const).filter(listUnread);
  const noParity = parities.length === 0 && !listUnread("parity");
  const setUp = arraySetUp(data);
  // Docker and the VMs run only while the array does.
  const dockerOff = !a.started && unread("containers");
  const bare = data.containers.length === 0 && !data.vms?.length;
  // What's wrong, first: the Array tile names it.
  const problems = unraidProblemList(data);
  // A pool's space, which its first device reports for all of them.
  const poolsWithSpace = pools.filter((d) => d.fsSize && d.fsUsed !== null);
  const troubled = data.disks.filter((d) => diskIssue(d, p) !== null).length;
  const hottest = hottestOf(data);
  const updates = data.containers.filter((c) => c.updateAvailable).length;
  const pill = noParity ? { tone: "muted" as Tone, label: "None" } : parityPill(p);
  const issue = parityIssue(p);
  const operation = OPERATION_NAMES[p.operation];
  const left = parityTimeLeft(p, data.disks)?.replaceAll(" ", NBSP) ?? null;
  const crashed = crashedVms(data);
  // One that crashed first, then as Unraid lists them.
  const vms = [...(data.vms ?? [])].sort((x, y) => Number(crashed.includes(y)) - Number(crashed.includes(x)));
  // Space by data disk: the five fullest by name, the rest together, and
  // what's free across them all.
  const { filled, shown, colorOf } = spaceOf(data);
  const others = filled.filter((d) => !shown.includes(d)).reduce((sum, d) => sum + (d.fsUsed ?? 0), 0);
  const notices = data.notifications.notices;
  const listed = notices.slice(0, NOTICES_SHOWN);
  const alerting = n.alert + n.warning;
  const kinds = [
    listUnread("parity") ? null : parities.length ? `${parities.length} parity` : "no parity disk",
    listUnread("data") ? null : plural(dataDisks.length, "data disk"),
    listUnread("cache") ? null : pools.length ? `${pools.length} in pools` : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <StatGrid six>
        <Stat
          label="Array"
          value={a.started ? "Started" : setUp ? "Stopped" : "Not set up"}
          // Started is fine: only the problem under it is in red.
          tone={!a.started && setUp ? "down" : undefined}
          hint={
            problems.length > 0
              ? // The first thing wrong, in the status colour (#1133's try-out).
                <span className="text-status-down">{problems[0].line}</span>
              : a.started
                ? [listUnread("data") ? null : plural(dataDisks.length, "data disk"), listUnread("parity") ? null : parities.length ? `${parities.length} parity` : "no parity"]
                    .filter(Boolean)
                    .join(" · ") || "Unraid didn't list its disks"
                : capital(arrayStateWords(a.state).replace(/^(Stopped|Not set up yet|Not started yet)(: )?/, "")) || "Start it in Unraid"
          }
        />
        <Stat
          label="Free space"
          value={a.free !== null ? bytes(a.free) : "—"}
          hint={a.usedRatio !== null && a.size !== null ? `${Math.round(a.usedRatio * 100)}% used of ${size(a.size)}` : "Counted while the array is started"}
          visual={a.usedRatio !== null ? <UsageBar ratio={a.usedRatio} tone={fullness(a.usedRatio)} /> : undefined}
        />
        <Stat
          label={p.running || p.paused ? operation : "Parity"}
          value={p.running || p.paused ? `${p.progress ?? 0}%` : pill.label}
          tone={issue ? "down" : undefined}
          hint={
            noParity && !(p.running || p.paused)
              ? "No parity disk protects the array"
              : p.running
                ? [left, p.errors ? plural(p.errors, "error") + " so far" : null, p.speed !== null ? `${p.speed}${NBSP}MB/s` : null].filter(Boolean).join(" · ") || "Running"
                : p.paused
                  ? "Paused"
                  : stoppedAt(p)
                    ? `${stoppedAt(p)}${p.startedAt !== null && now !== null ? `, ${since(p.startedAt, now)}` : ""}`
                    : p.startedAt !== null && now !== null
                      ? `Last ${since(p.startedAt, now)}${p.duration ? `, took ${durationLabel(p.duration)}` : ""}`
                      : undefined
          }
          visual={p.running || p.paused ? <UsageBar ratio={(p.progress ?? 0) / 100} tone="info" /> : undefined}
        />
        <Stat
          label="Containers"
          value={unread("containers") ? "—" : t.running}
          unit={unread("containers") || t.total === 0 ? undefined : `of ${t.total}`}
          tone={t.unhealthy > 0 ? "down" : undefined}
          hint={
            refused.containers
              ? "The key can't read Docker"
              : dockerOff
                ? "Docker starts with the array"
                : unread("containers")
                  ? "Docker didn't answer"
                  : t.total === 0
                    ? "No containers"
                    : [
                        t.unhealthy ? `${t.unhealthy} unhealthy` : null,
                        t.paused ? `${t.paused} paused` : null,
                        t.stopped ? `${t.stopped} stopped` : null,
                        updates ? plural(updates, "update") : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "All running"
          }
        />
        <Stat
          label="Alerts and warnings"
          value={unread("notifications") ? "—" : alerting}
          tone={n.alert > 0 ? "down" : n.warning > 0 || unread("notifications") ? "warn" : undefined}
          hint={
            refused.notifications
              ? "The key can't read them"
              : unread("notifications")
                ? "Couldn't be read"
                : alerting > 0
                  ? [n.alert ? plural(n.alert, "alert") : null, n.warning ? plural(n.warning, "warning") : null].filter(Boolean).join(" · ") + " unread"
                  : n.info > 0
                    ? // Its info notices aren't listed here: Unraid has them.
                      `None unread · ${plural(n.info, "info notice")} in Unraid`
                    : "None unread"
          }
        />
        <Stat
          label="Uptime"
          value={sys?.bootedAt && now !== null ? uptimeLabel(Math.max(0, (now - sys.bootedAt) / 1000)) : "—"}
          hint={
            [sys?.version ? `Unraid ${sys.version}` : null, sys?.cpuLoad != null ? `CPU ${Math.round(sys.cpuLoad)}%` : null].filter(Boolean).join(" · ") ||
            undefined
          }
        />
      </StatGrid>

      {/* Before the charts, as no number above counts it: in its list it was
          only a red chip, at the page's foot (#1138). */}
      {crashed.length > 0 && (
        <Section title="Crashed VMs" count={crashed.length} flush>
          <Notices items={crashed.map((v) => ({ tone: "down", label: "Crashed", message: `${v.name} crashed`, detail: "Start it again in Unraid, whose log for it may say why." }))} />
        </Section>
      )}

      <UnraidCharts data={data} />

      {alerting > 0 && (
        <Section
          title="Alerts and warnings"
          count={alerting}
          description={
            listed.length < alerting
              ? `${listed.length > 0 ? `The latest ${listed.length}, alerts first.` : "None among the latest unread."} The rest are in Unraid: archive them there once they're dealt with.`
              : "Unread, alerts first. Archive them in Unraid once they're dealt with."
          }
          flush
        >
          {listed.length > 0 && (
            <>
              <Notices
                items={listed.map((x) => ({
                  tone: x.level === "alert" ? "down" : "warn",
                  label: x.level === "alert" ? "Alert" : "Warning",
                  message: x.message,
                  // When Unraid raised it, and what about.
                  detail: [x.at !== null && now !== null ? since(x.at, now) : null, x.description || null].filter(Boolean).join(" · ") || undefined,
                }))}
              />
              {alerting > listed.length && (
                <p className="border-t border-fg/[0.07] px-5 py-3 text-xs text-ink-50">{grouped(alerting - listed.length)} more in Unraid.</p>
              )}
            </>
          )}
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Section
          title="Capacity"
          description={
            a.size !== null && a.used !== null
              ? `${bytes(a.used)} used of ${size(a.size)}${
                  listUnread("data")
                    ? ""
                    : ` across ${filled.length === dataDisks.length ? `${plural(filled.length, "data disk")}` : `the ${filled.length} of ${plural(dataDisks.length, "data disk")} reporting their space`}`
                }.`
              : undefined
          }
        >
          {a.size !== null && a.used !== null && a.usedRatio !== null ? (
            <Donut
              label="Space by disk"
              center={`${Math.round(a.usedRatio * 100)}%`}
              caption="used"
              parts={[
                ...shown.map((d) => ({
                  label: d.label,
                  value: d.fsUsed ?? 0,
                  color: colorOf(d)!,
                  display: bytes(d.fsUsed ?? 0),
                })),
                ...(others > 0 ? [{ label: "Other", value: others, color: "info" as ChartColor, display: bytes(others) }] : []),
                { label: "Free", value: Math.max(0, a.size - a.used), color: "muted" as ChartColor, display: bytes(Math.max(0, a.size - a.used)) },
              ]}
            />
          ) : (
            <p className="py-6 text-center text-sm text-ink-50">
              {a.started
                ? "Unraid didn't report the array's space."
                : setUp
                  ? "The array is stopped, so there's no space to count."
                  : "No array yet, so there's no space to count."}
            </p>
          )}
        </Section>

        <Section title="Array" flush>
          <List>
            <Row
              leading={<GlyphBubble name="server" tone={a.started || !setUp ? "muted" : "down"} />}
              primary="Array"
              secondary={a.started ? `${capital(kinds.join(", "))}` : arrayStateWords(a.state)}
              trailing={<Pill tone={a.started ? "up" : setUp ? "down" : "muted"}>{a.started ? "Started" : setUp ? "Stopped" : "Not set up"}</Pill>}
            />
            <Row
              leading={<GlyphBubble name="pulse" tone={issue ? "down" : p.running ? "info" : "muted"} />}
              primary={p.running || p.paused ? operation : "Parity check"}
              secondary={
                p.running || p.paused
                  ? [`${p.progress ?? 0}% done`, left, p.speed !== null ? `${p.speed}${NBSP}MB/s` : null, p.startedAt !== null && now !== null ? `started ${since(p.startedAt, now)}` : null, p.errors ? `${plural(p.errors, "error")} so far` : null]
                      .filter(Boolean)
                      .join(" · ")
                  : noParity
                    ? "No parity disk: nothing to check"
                    : p.status === "NEVER_RUN"
                      ? "Never run on this array"
                      : stoppedAt(p)
                        ? [
                            `${stoppedAt(p)}${p.startedAt !== null && now !== null ? `, ${since(p.startedAt, now)}` : ""}`,
                            p.duration ? `ran ${durationLabel(p.duration)}` : null,
                            p.errors ? `had found ${plural(p.errors, "error")}` : p.errors === 0 ? "no errors by then" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : [
                            p.startedAt !== null && now !== null ? `Last ${since(p.startedAt, now)}` : null,
                            p.duration ? `took ${durationLabel(p.duration)}` : null,
                            p.errors ? `found ${plural(p.errors, "error")}` : p.errors === 0 ? "no errors" : refused.parity ? "its errors unread: the key can't read Vars" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
              }
              trailing={<Pill tone={pill.tone}>{pill.label}</Pill>}
              below={p.running || p.paused ? <UsageBar ratio={(p.progress ?? 0) / 100} tone="info" /> : undefined}
            />
            {poolsWithSpace.map((d) => {
              const ratio = (d.fsUsed ?? 0) / (d.fsSize ?? 1);
              return (
                <Row
                  key={d.id}
                  leading={<GlyphBubble name="disk" tone="muted" />}
                  primary={`${d.label} pool`}
                  secondary={[`${Math.round(ratio * 100)}% used`, d.fsFree !== null ? `${bytes(d.fsFree)} free of ${size(d.fsSize ?? 0)} usable` : null, d.fsType]
                    .filter(Boolean)
                    .join(" · ")}
                  below={<UsageBar ratio={ratio} tone={fullness(ratio)} />}
                />
              );
            })}
            {hottest && (
              <Row
                leading={<GlyphBubble name="disk" tone={diskHeat(hottest).tone ?? "muted"} />}
                primary="Hottest disk"
                secondary={`${hottest.label}${hottest.device ? ` (${hottest.device})` : ""}`}
                trailing={<Pill tone={diskHeat(hottest).tone ?? "muted"}>{hottest.temperature}°C</Pill>}
              />
            )}
          </List>
        </Section>
      </div>

      {/* Each column as tall as it is: the Disks card stretched to the
          containers' height, with a screenful of nothing in it. With no
          container or VM to list, the disks have the width, over the two
          (#1484: a column of nothing stood beside a long list of them). */}
      <div className={bare ? "flex flex-col gap-6" : "grid items-start gap-6 lg:grid-cols-2"}>
        <Section
          title="Disks"
          count={listsUnread.length > 0 ? undefined : data.disks.length}
          // The kinds counted, then those with a problem; either alone when
          // the other has nothing to say (every list short leaves no count).
          description={
            data.disks.length > 0 && (kinds.length > 0 || troubled > 0)
              ? `${[kinds.length > 0 ? capital(kinds.join(", ")) : null, troubled > 0 ? `${plural(troubled, "disk")} with a problem` : null]
                  .filter(Boolean)
                  .join("; ")}.`
              : undefined
          }
          flush
        >
          {data.disks.length > 0 ? (
            <div className="divide-y divide-fg/[0.07]">
              {(["parity", "data", "cache"] as const).map((kind) =>
                byKind(kind).length === 0 && !listUnread(kind) ? null : (
                  <div key={kind}>
                    <h3 className="bg-fg/[0.02] px-5 py-1.5 text-[11px] font-medium tracking-wide text-ink-50 section-label">{KIND_HEADINGS[kind]}</h3>
                    {byKind(kind).length > 0 && (
                      <List>
                        {byKind(kind).map((d) => (
                          <DiskRow key={d.id} disk={d} parity={p} />
                        ))}
                      </List>
                    )}
                    {listUnread(kind) && (
                      <EmptyRow>{byKind(kind).length > 0 ? "Unraid didn't list all of these this time." : "Unraid didn't list these this time."}</EmptyRow>
                    )}
                  </div>
                )
              )}
            </div>
          ) : (
            // Unraid's API lists the disks assigned to the array or a pool.
            <EmptyRow>{listsUnread.length > 0 ? "Unraid didn't list its disks this time." : "No disks are assigned to the array or a pool yet."}</EmptyRow>
          )}
        </Section>

        <div className={bare ? "grid gap-6 lg:grid-cols-2" : "flex min-w-0 flex-col gap-6"}>
          <Section
            title="Containers"
            count={unread("containers") ? undefined : t.total}
            description={
              // Nothing to act on with none listed, or Docker off.
              unread("containers") || t.total === 0 ? undefined : actionsAllowed ? (
                "Start, stop or restart a container."
              ) : (
                // The switch is in its settings, at Page and tile (#988).
                <TurnOnActions>to start, stop and restart containers.</TurnOnActions>
              )
            }
            flush
          >
            {refused.containers ? (
              <EmptyRow>{refused.containers}.</EmptyRow>
            ) : dockerOff ? (
              <EmptyRow>Docker starts with the array: start the array to run its containers.</EmptyRow>
            ) : unread("containers") ? (
              <EmptyRow>Unraid didn&apos;t list its containers: Docker may be off, or the API key can&apos;t read them.</EmptyRow>
            ) : (
              <Containers
                containers={data.containers}
                total={t.total}
                acting={acting}
                startable={(c) => c.state === "exited"}
                onAction={actionsAllowed ? onAction : undefined}
              />
            )}
          </Section>

          <Section title="VMs" count={data.vms?.length} description={data.vmsEarlier && data.vms ? "From an earlier reading than the rest: only this page keeps them." : undefined} flush>
            {data.vms === null ? (
              <EmptyRow>
                {refused.vms
                  ? `${refused.vms}.`
                  : data.vmsEarlier
                  ? "Not read before Unraid stopped answering: only this page keeps them."
                  : a.started
                  ? "Unraid didn't list its VMs: the VM Manager may be off, or the API key can't read them."
                  : "VMs start with the array: start the array to run them."}
              </EmptyRow>
            ) : vms.length > 0 ? (
              <List>
                {vms.map((v) => {
                  const s = vmState(v);
                  return <Row key={v.id} leading={<Dot tone={s.tone} />} primary={v.name} title={v.name} trailing={<Pill tone={s.tone}>{s.label}</Pill>} />;
                })}
              </List>
            ) : (
              <EmptyRow>No VMs.</EmptyRow>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
