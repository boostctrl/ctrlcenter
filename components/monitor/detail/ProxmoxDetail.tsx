"use client";

import { useState } from "react";
import type { ProxmoxBackup, ProxmoxDetail as ProxmoxDetailData, ProxmoxGuest, ProxmoxNode, ProxmoxStorage, ProxmoxTask } from "@/lib/services/proxmox";
import { PROXMOX_BACKUP_LIMIT, PROXMOX_FULL, PROXMOX_TASK_DAYS, backupOf, backupsNotRead, proxmoxBackupsUnsure, proxmoxNoBackup, clusterUse, guestId, haFailed, proxmoxProblemList, storageFull, storageName } from "@/lib/services/proxmox-health";
import { formatBytes, uptimeLabel } from "@/lib/format";
import { useNow } from "@/components/useNow";
import { useViewerZone } from "@/components/PrefsProvider";
import { Dot, EmptyRow, GlyphBubble, List, MoreButton, Pill, Row, Section, Stat, StatGrid, UsageBar, ago, clock, useMounted, type Tone } from "../kit";
import { HistoryCharts } from "../kit/timeline";

// Proxmox VE's page (#651), on the page kit: the cluster and its quorum,
// each node with its CPU, memory, uptime and version, each storage's
// space, the backup tasks of the last day, the other tasks that failed
// lately, and every VM and LXC container. Read-only: nothing here starts or
// stops a guest.

const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
// Kept on one line: "4.4 TiB" broke between its figure and its unit on a
// phone, "12d 4h" between its parts, "16 CPUs" and "2 GiB of 8 GiB" too.
const NBSP = "\u00a0";
const together = (s: string) => s.replace(/ /g, NBSP);
// A row's facts, a line breaking after a dot rather than before one.
const facts = (parts: (string | number | null | false | undefined)[]) => parts.filter((p): p is string => typeof p === "string" && p !== "").join(`${NBSP}· `);
const bytes = (n: number) => formatBytes(n).replace(" ", NBSP);
const since = (at: number, now: number) => ago(at, now).replace(" ", NBSP);
const pct = (r: number) => `${Math.round(r * 100)}%`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// What isn't watched as it wasn't read: worth a look, in amber (#651's
// try-out: a token that could read nothing of it looked healthy).
const amber = (s: string) => <span className="text-status-warning">{s}</span>;

// How full a storage is, as a tone: past 90% it's urgent, past 80% it
// needs a look.
const fullness = (ratio: number): Tone | undefined => (ratio >= PROXMOX_FULL ? "down" : ratio >= 0.8 ? "warn" : undefined);

// A task's kind in Proxmox VE's own words for it, where it's a common one;
// else the name it has in Proxmox VE.
const TASK_WORDS: Record<string, string> = {
  vzdump: "Backup",
  qmstart: "VM start",
  qmstop: "VM stop",
  qmshutdown: "VM shutdown",
  qmreboot: "VM reboot",
  qmigrate: "VM migration",
  qmrestore: "VM restore",
  qmclone: "VM clone",
  vzstart: "CT start",
  vzstop: "CT stop",
  vzshutdown: "CT shutdown",
  vzreboot: "CT reboot",
  vzmigrate: "CT migration",
  vzrestore: "CT restore",
  vzcreate: "CT create",
  aptupdate: "Package update",
  srvrestart: "Service restart",
  startall: "Start all guests",
  stopall: "Stop all guests",
};

// The rows shown before "Show all".
const FIRST = { backups: 8, tasks: 8, storages: 10, guests: 25 };

const OUTCOME: Record<ProxmoxBackup["outcome"], { tone: Tone; label: string }> = {
  failed: { tone: "down", label: "Failed" },
  warnings: { tone: "warn", label: "Warnings" },
  ok: { tone: "up", label: "OK" },
};

function NodeRow({ node: n, version }: { node: ProxmoxNode; version?: string }) {
  const tone: Tone = n.online === true ? "up" : n.online === false ? "down" : "muted";
  const memRatio = n.mem !== null && n.maxmem ? n.mem / n.maxmem : null;
  return (
    <Row
      leading={<GlyphBubble name="server" tone={n.online === false ? "down" : "muted"} />}
      primary={n.name}
      title={n.name}
      secondary={
        n.online === false
          ? "Offline: its figures come back with it"
          : facts([
              version && `Proxmox VE ${version}`,
              n.uptime !== null && `up ${uptimeLabel(n.uptime)}`,
              n.cpus && together(plural(n.cpus, "CPU")),
              memRatio !== null && n.maxmem && together(`${bytes(n.mem ?? 0)} of ${bytes(n.maxmem)}`),
            ]) || "No figures"
      }
      trailing={<Pill tone={tone}>{n.online === true ? "Online" : n.online === false ? "Offline" : "Unknown"}</Pill>}
      below={
        n.online !== false && (n.cpu !== null || memRatio !== null) ? (
          <div className="grid grid-cols-2 gap-3 text-[11px] text-ink-50">
            {n.cpu !== null && (
              <span className="flex flex-col gap-1">
                <span>CPU {pct(n.cpu)}</span>
                <UsageBar ratio={n.cpu} className="h-1" />
              </span>
            )}
            {memRatio !== null && (
              <span className="flex flex-col gap-1">
                <span>Memory {pct(memRatio)}</span>
                <UsageBar ratio={memRatio} className="h-1" />
              </span>
            )}
          </div>
        ) : undefined
      }
    />
  );
}

function StorageRow({ storage: s }: { storage: ProxmoxStorage }) {
  const ratio = s.usedRatio;
  return (
    <Row
      leading={<GlyphBubble name="disk" tone={ratio !== null && storageFull(s) ? "down" : "muted"} />}
      primary={storageName(s)}
      title={storageName(s)}
      secondary={facts([
        s.shared && "Shared",
        s.type,
        ratio !== null && s.size !== null && s.used !== null
          ? together(`${bytes(s.used)} used of ${bytes(s.size)}`)
          : `No space reported${s.status !== "available" ? ` (Proxmox VE says ${s.status})` : ""}`,
      ])}
      trailing={ratio !== null ? <Pill tone={fullness(ratio) ?? "muted"}>{pct(ratio)}</Pill> : undefined}
      below={ratio !== null ? <UsageBar ratio={ratio} tone={fullness(ratio)} className="h-1" /> : undefined}
    />
  );
}

function GuestRow({ guest: g }: { guest: ProxmoxGuest }) {
  const failed = haFailed(g);
  const tone: Tone = failed ? "down" : g.running ? "up" : "muted";
  const memRatio = g.mem !== null && g.maxmem ? g.mem / g.maxmem : null;
  return (
    <Row
      // The dot beside the name, not the middle of a phone's three lines,
      // and a long name in full: clamped, it lost its id ("CT…").
      top
      wrap
      leading={<Dot tone={tone} />}
      primary={
        <>
          {g.name}
          {/* A space, not only a margin: a screen reader ran the two together. */}{" "}
          {/* "CT 205" on one line: it broke between its two parts. */}
          <span className="ml-1 font-mono text-[12px] text-ink-50">{guestId(g).replace(" ", NBSP)}</span>
        </>
      }
      title={`${g.name} (${guestId(g)})`}
      secondary={facts([
        g.node,
        g.running && g.cpu !== null && `CPU ${pct(g.cpu)}${g.cpus ? ` of${NBSP}${together(plural(g.cpus, "CPU"))}` : ""}`,
        g.running && memRatio !== null && g.maxmem && together(`${bytes(g.mem ?? 0)} of ${bytes(g.maxmem)}`),
        g.running && g.uptime && `up ${uptimeLabel(g.uptime)}`,
      ])}
      // Side by side: stacked, they sat at two widths.
      trailing={
        <span className="flex gap-1">
          <Pill tone={g.running ? "up" : "muted"}>{capital(g.status)}</Pill>
          {g.ha && <Pill tone={failed ? "down" : "info"}>{failed ? "HA error" : "HA"}</Pill>}
        </span>
      }
    />
  );
}

// One backup task, with when it started in the viewer's zone.
function BackupRow({ backup: b, now }: { backup: ProxmoxBackup; now: number | null }) {
  const { timezone, zoneTag, timeFormat } = useViewerZone();
  const o = OUTCOME[b.outcome];
  const started = b.startedAt !== null && now !== null ? clock(b.startedAt, timezone, zoneTag, timeFormat).replace(" ", NBSP) : null;
  return (
    <Row
      leading={<GlyphBubble name="box" tone={b.outcome === "failed" ? "down" : "muted"} />}
      // A failure's words in full, at every width.
      wrap
      primary={`Backup ${backupOf(b)}`}
      secondary={facts([
        started && `started ${started}`,
        b.at !== null && now !== null && since(b.at, now),
        b.outcome !== "ok" && b.status,
      ])}
      trailing={<Pill tone={o.tone}>{o.label}</Pill>}
    />
  );
}

function TaskRow({ task: t, now }: { task: ProxmoxTask; now: number | null }) {
  const what = TASK_WORDS[t.type] ?? t.type;
  const of = t.guest ? `${t.guest} (${t.id})` : t.id;
  // A backup named as the day's are: of its guest, or on its node.
  const vmid = /^\d+$/.test(t.id) ? Number(t.id) : null;
  const name = t.type === "vzdump" ? `Backup ${backupOf({ vmid, guest: t.guest, node: t.node })}` : of ? `${what}: ${of}` : what;
  return (
    <Row
      // For information: it colours nothing, as what failed may have been
      // done since.
      leading={<GlyphBubble name="error" tone="muted" />}
      wrap
      primary={name}
      secondary={facts([t.node, t.at !== null && now !== null && since(t.at, now), t.user, t.status])}
    />
  );
}

// A list's first rows, and the rest of those listed on asking. `of`: how
// many there are, where fewer are listed, for the button to say.
function Shown<T>({ items, first, of, render }: { items: readonly T[]; first: number; of?: number; render: (item: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <List>{(all ? items : items.slice(0, first)).map(render)}</List>
      {items.length > first && <MoreButton expanded={all} total={items.length} of={of} onToggle={() => setAll((v) => !v)} />}
    </>
  );
}

export default function ProxmoxDetail({ data }: { data: ProxmoxDetailData }) {
  const mounted = useMounted();
  const clockNow = useNow(60_000);
  const now = mounted ? clockNow : null;
  const c = data.cluster;
  const g = data.guests;
  const refused = data.refused ?? {};
  const unread = (part: string) => data.unread?.includes(part) === true;
  // The cluster's own problems (quorum, a node, a guest under HA), for its
  // tile: a storage's and a backup's are under their own tiles.
  const clusterProblems = proxmoxProblemList(data).filter((p) => p.about === "cluster");
  const online = data.nodes.filter((n) => n.online === true);
  const offline = data.nodes.filter((n) => n.online === false);
  const use = clusterUse(data.nodes);
  const fullest = data.storages.find((s) => s.usedRatio !== null) ?? null;
  const failedBackups = data.backups.filter((b) => b.outcome === "failed");
  const lastOk = data.backups.filter((b) => b.outcome !== "failed").reduce<number | null>((top, b) => (b.at !== null && (top === null || b.at > top) ? b.at : top), null);
  // The nodes whose backups and tasks weren't read: offline, or not
  // answering this time.
  const unreadBackups = data.nodes.filter((n) => n.online === false || unread(`backups:${n.name}`)).map((n) => n.name);
  const guestsUnread = unread("guests");
  const storagesUnread = unread("storages");
  const tasksRefused = refused.nodes;
  const guests = data.guestList;
  const haErrors = data.haErrors.length;
  const tasks = data.failedTasks;
  // Nodes with more backups in the day than are read at once.
  const cut = data.backupsCut ?? [];
  // The nodes whose backups weren't all read: not read whole, or not
  // answering. With none failed among those read, it's unsure.
  const notWhole = backupsNotRead(data);
  const unsure = proxmoxBackupsUnsure(data);
  // Said under Backups: an offline node can't be asked.
  const notRead =
    unreadBackups.length > 0
      ? `The backups on ${unreadBackups.length > 3 ? plural(unreadBackups.length, "node") : unreadBackups.join(", ")} couldn't be read: ${
          unreadBackups.every((n) => offline.some((o) => o.name === n)) ? "a node that's offline can't be asked" : "not every node answered"
        }.`
      : "";
  // Each empty list says what there's none of, and where or when, the
  // same way (#651's try-out): "No storages in this cluster."
  const where = c.standalone === true ? "on this node" : "in this cluster";
  const answered = unreadBackups.length > 0 ? " on the nodes that answered" : "";
  // How the guests are listed.
  const order = `${haErrors > 0 ? "those in HA's error state first, then the running" : "running first"}, by name`;

  return (
    <div className="flex flex-col gap-6">
      <StatGrid six>
        <Stat
          label="Cluster"
          value={c.standalone === true ? "Single node" : c.quorate === true ? "Quorate" : c.quorate === false ? "No quorum" : "—"}
          tone={c.quorate === false ? "down" : undefined}
          hint={
            clusterProblems.length > 0 ? (
              // The first thing wrong with it, in the status colour, as
              // Unraid's page does (#1133's try-out).
              <span className="text-status-down">{clusterProblems[0].line}</span>
            ) : refused.cluster ? (
              amber("The token can't read its status: quorum isn't watched")
            ) : unread("cluster") ? (
              amber("Not read this time")
            ) : c.standalone === true ? (
              "Not in a cluster"
            ) : (
              c.name ?? undefined
            )
          }
        />
        <Stat
          label="Nodes online"
          value={online.length}
          unit={`of ${data.nodes.length}`}
          tone={offline.length > 0 ? "down" : undefined}
          hint={offline.length > 0 ? `${offline.map((n) => n.name).join(", ")} offline` : online.length === data.nodes.length ? "All online" : "Some don't say"}
        />
        <Stat
          label="Guests running"
          value={guestsUnread ? "—" : g.running}
          unit={guestsUnread ? undefined : `of ${g.total}`}
          tone={haErrors > 0 ? "down" : undefined}
          hint={
            refused.guests
              ? amber("The token can't read them")
              : guestsUnread
                ? amber("Not read this time")
                : haErrors > 0
                  ? `${plural(haErrors, "guest")} in HA's error state`
                  : g.total === 0
                    ? `No VMs or containers ${where}`
                    : `${g.vmsRunning} of ${plural(g.vms, "VM")} · ${g.containersRunning} of ${plural(g.containers, "container")}`
          }
        />
        <Stat
          label="Fullest storage"
          value={fullest ? pct(fullest.usedRatio ?? 0) : "—"}
          tone={fullest && storageFull(fullest) ? "down" : undefined}
          hint={
            refused.storages
              ? amber("The token can't read them: they aren't watched")
              : storagesUnread
                ? amber("Not read this time")
                : fullest
                  ? `${storageName(fullest)}${fullest.size !== null && fullest.used !== null ? ` · ${bytes(Math.max(0, fullest.size - fullest.used))} free` : ""}`
                  : data.storageCount === 0
                    ? `No storages ${where}`
                    : "None reports its space"
          }
          visual={fullest ? <UsageBar ratio={fullest.usedRatio ?? 0} tone={fullness(fullest.usedRatio ?? 0)} /> : undefined}
        />
        <Stat
          label="Backups"
          value={
            tasksRefused
              ? "—"
              : failedBackups.length > 0
                ? `${failedBackups.length}${notWhole.length > 0 ? "+" : ""} failed`
                : unsure
                  ? "Not all read"
                  : data.backups.length > 0
                    ? "OK"
                    : "None"
          }
          // Red for a failure seen; amber where one may not have been, and
          // for a day with none while there's an alert for it (#1482).
          tone={failedBackups.length > 0 ? "down" : unsure || tasksRefused || proxmoxNoBackup(data) ? "warn" : undefined}
          hint={
            tasksRefused
              ? amber("The token can't read them: they aren't watched")
              : unsure
                ? `${notWhole.length === 1 ? `${notWhole[0]}'s` : `${plural(notWhole.length, "node")}'`} couldn't all be read`
                : failedBackups.length > 0
                ? `${capital(backupOf(failedBackups[0]))}${failedBackups[0].at !== null && now !== null ? `, ${since(failedBackups[0].at, now)}` : ""}`
                : lastOk !== null && now !== null
                  ? `Last ${since(lastOk, now)}`
                  : data.backups.length === 0
                    ? data.lastBackup && now !== null
                      ? `None in the last day, the last ${Math.round((now - data.lastBackup) / 3_600_000)} hours ago`
                      : "No backups in the last day"
                    : undefined
          }
        />
        <Stat
          label="Memory"
          value={use.mem !== null ? pct(use.mem) : "—"}
          hint={
            [use.memUsed !== null && use.memTotal !== null ? `${bytes(use.memUsed)} of ${bytes(use.memTotal)}` : null, use.cpu !== null ? `CPU ${pct(use.cpu)}` : null]
              .filter(Boolean)
              .join(" · ") || "Proxmox VE didn't report it"
          }
          visual={use.mem !== null ? <UsageBar ratio={use.mem} /> : undefined}
        />
      </StatGrid>

      <HistoryCharts
        charts={[
          {
            title: "CPU and memory",
            metrics: [
              { key: "cpu", label: "CPU", color: 1, now: use.cpu ?? undefined },
              { key: "mem", label: "Memory", color: 2, now: use.mem ?? undefined },
            ],
            format: (r) => pct(r),
          },
          {
            title: "Guests running",
            metrics: [{ key: "guests", label: "Running", color: 3, now: guestsUnread ? undefined : g.running }],
            format: (v) => String(Math.round(v)),
          },
        ]}
      />

      {/* Each column as tall as it is, its sections one under another, as
          Unraid's page has them: in rows, the shorter of two left a
          screenful of nothing beside the other (#651's try-out). */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title="Backups"
            count={tasksRefused ? undefined : data.backupCount}
            description={
              tasksRefused
                ? undefined
                : `Each backup task of the last day, the failed first. A failure counts for a day: one that succeeds later doesn't clear it, as Proxmox VE doesn't say it was the same job.${
                    cut.length > 0
                      ? ` Not all of ${cut.join(", ")}'s could be read: CtrlCenter reads up to ${PROXMOX_BACKUP_LIMIT} of a node's in two days${failedBackups.length > 0 ? ", so at least these failed" : ""}.`
                      : ""
                  }${
                    data.backups.length < data.backupCount
                      ? ` ${data.backups.length} of ${data.backupCount.toLocaleString("en-US")} are listed: every one that failed, and the newest of the rest.`
                      : ""
                  }${notRead ? ` ${notRead}` : ""}`
            }
            flush
          >
            {tasksRefused ? (
              <EmptyRow>{tasksRefused}.</EmptyRow>
            ) : data.backups.length > 0 ? (
              <Shown items={data.backups} first={FIRST.backups} of={data.backupCount} render={(b) => <BackupRow key={b.key} backup={b} now={now} />} />
            ) : (
              <EmptyRow>No backups in the last day{answered}.</EmptyRow>
            )}
          </Section>
          <Section
            title="Nodes"
            count={data.nodes.length}
            description={
              c.standalone === true
                ? "A single node, not in a cluster."
                : c.name
                  ? `Cluster ${c.name}: ${c.quorate === false ? "without quorum" : c.quorate === true ? "quorate" : "its quorum unread"}.`
                  : undefined
            }
            flush
          >
            <List>
              {data.nodes.map((n) => (
                <NodeRow key={n.name} node={n} version={data.versions[n.name]} />
              ))}
            </List>
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title="Failed tasks"
            count={tasksRefused ? undefined : data.failedTaskCount}
            description={
              tasksRefused
                ? undefined
                : `Tasks that ended in an error in the last ${PROXMOX_TASK_DAYS} days, newest first, backups older than a day among them, for information: what failed may have been done since. The last day's backups are under Backups.${
                    tasks.length < data.failedTaskCount || data.failedTasksCut
                      ? ` The newest ${tasks.length} of ${data.failedTasksCut ? "at least " : ""}${data.failedTaskCount.toLocaleString("en-US")} are listed.`
                      : ""
                  }`
            }
            flush
          >
            {tasksRefused ? (
              <EmptyRow>{tasksRefused}.</EmptyRow>
            ) : tasks.length > 0 ? (
              <Shown items={tasks} first={FIRST.tasks} of={data.failedTaskCount} render={(t) => <TaskRow key={t.upid || `${t.node}:${t.at}:${t.type}`} task={t} now={now} />} />
            ) : (
              <EmptyRow>
                No tasks failed in the last {PROXMOX_TASK_DAYS} days{answered}.
              </EmptyRow>
            )}
          </Section>
          <Section
            title="Storage"
            count={storagesUnread ? undefined : data.storageCount}
            description={
              storagesUnread || data.storageCount === 0
                ? undefined
                : `Fullest first. A shared storage once, a node's own under its node.${data.storageCount > data.storages.length ? ` The first ${data.storages.length} of ${data.storageCount}.` : ""}`
            }
            flush
          >
            {refused.storages ? (
              <EmptyRow>{refused.storages}.</EmptyRow>
            ) : storagesUnread ? (
              <EmptyRow>Proxmox VE didn&apos;t list its storages this time.</EmptyRow>
            ) : data.storages.length > 0 ? (
              <Shown items={data.storages} first={FIRST.storages} render={(s) => <StorageRow key={s.key} storage={s} />} />
            ) : (
              <EmptyRow>No storages {where}.</EmptyRow>
            )}
          </Section>
        </div>
      </div>

      <Section
        title="VMs and containers"
        count={guestsUnread ? undefined : g.total}
        description={
          guestsUnread || g.total === 0
            ? undefined
            : `${[`${plural(g.vms, "VM")}, ${plural(g.containers, "container")}`, g.templates > 0 ? `${plural(g.templates, "template")} not counted` : null].filter(Boolean).join("; ")}. ${
                g.total > guests.length ? `The first ${guests.length} of ${g.total.toLocaleString("en-US")} are listed: ${order}` : capital(order)
              }.`
        }
        flush
      >
        {refused.guests ? (
          <EmptyRow>{refused.guests}.</EmptyRow>
        ) : guestsUnread ? (
          <EmptyRow>Proxmox VE didn&apos;t list its guests this time.</EmptyRow>
        ) : guests.length > 0 ? (
          <Shown items={guests} first={FIRST.guests} of={g.total} render={(x) => <GuestRow key={x.id} guest={x} />} />
        ) : (
          <EmptyRow>
            No VMs or containers {where}
            {g.templates > 0 ? `, only ${plural(g.templates, "template")}` : ""}.
          </EmptyRow>
        )}
      </Section>
    </div>
  );
}
