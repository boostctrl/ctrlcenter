// What's wrong with a Proxmox VE cluster (#651), as the server and the
// browser both read it: nothing here talks to Proxmox VE or needs Node, so
// the card, the page, the deck and the alerts say the same thing in the same
// words. Each problem comes as a sentence, for the deck's list, the
// Overview and the alerts, and as a line short enough for a card (34
// characters).
//
// Red: the cluster without quorum, a node offline, a guest in HA's error
// state, a storage nearly full, and a backup task that failed in the last
// day. A guest that's stopped isn't a problem: it's often meant to be.
import type { ProxmoxBackup, ProxmoxGuest, ProxmoxGuestRef, ProxmoxPart, ProxmoxSnapshot, ProxmoxStorage } from "./proxmox";

// What a token without a privilege needs. With privilege separation (the
// default), a token may do only what both it and its user may.
export const GIVE_AUDITOR =
  "in Proxmox VE, give the token the PVEAuditor role on / (Datacenter → Permissions → Add → API Token Permission), and its user too unless it's root@pam";

// What each part is, where it can't be read; the same in a card's line;
// and what goes unwatched while it can't be.
export const PART_NAMES: Record<ProxmoxPart, string> = {
  cluster: "the cluster's status",
  nodes: "the nodes' tasks",
  guests: "the VMs and containers",
  storages: "the storages",
};
const PART_SHORT: Record<ProxmoxPart, string> = { cluster: "cluster status", nodes: "tasks", guests: "guests", storages: "storages" };
const WATCHED: Record<ProxmoxPart, string> = { cluster: "quorum", nodes: "backups", guests: "guests under HA", storages: "storages" };
const PARTS: readonly ProxmoxPart[] = ["cluster", "nodes", "guests", "storages"];
const listed = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// How far back the backups are shown: a backup task that failed in the
// last day, by when it ended, is a problem. A later one that succeeded
// doesn't clear it, as Proxmox VE doesn't say whether it was the same job;
// the day's end does. Proxmox VE lists tasks by when they started, so each
// node is asked for twice that, and those that ended in the day are kept:
// a backup that ran for hours and then failed counts from its failure.
export const PROXMOX_BACKUP_HOURS = 24;
export const PROXMOX_BACKUP_ASK_HOURS = 48;
// The most backup tasks one node is asked for in that time: one with as
// many may have more, and isn't read whole.
export const PROXMOX_BACKUP_LIMIT = 500;
// How far back the page's other failed tasks are read: for information,
// as what failed may have been done since. They colour nothing.
export const PROXMOX_TASK_DAYS = 14;
// The most of the other failed tasks one node is asked for: for
// information, so a node with more lists only these.
export const PROXMOX_TASK_LIMIT = 100;

// HA's error state: "Service is disabled because of LRM errors. Needs
// manual intervention" (Proxmox VE's HA manager documentation).
export const haFailed = (g: Pick<ProxmoxGuest, "ha">) => g.ha === "error";

// Past this share used, a storage is nearly full: red on its card, as a
// TrueNAS pool and an Unraid array are. Its alert clears below
// PROXMOX_FULL_CLEARS, so one hovering at the line doesn't come and go.
export const PROXMOX_FULL = 0.9;
export const PROXMOX_FULL_CLEARS = 0.88;

// A card's line is 34 characters (glances.ts).
const LINE = 34;
const cut = (s: string) => (s.length > LINE ? `${s.slice(0, LINE - 1)}…` : s);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// "VM 101", "CT 105": how Proxmox VE's own tree names a guest by its id.
export const guestId = (g: Pick<ProxmoxGuestRef, "kind" | "vmid">) => `${g.kind === "qemu" ? "VM" : "CT"} ${g.vmid}`;
// "web (VM 101)".
export const guestName = (g: Pick<ProxmoxGuestRef, "kind" | "vmid" | "name">) => `${g.name} (${guestId(g)})`;

// What a backup task was of: one guest, where it names it, on its node.
export function backupOf(b: Pick<ProxmoxBackup, "vmid" | "guest" | "node">): string {
  if (b.vmid === null) return `on ${b.node}`;
  return `of ${b.guest ? `${b.guest} (${b.vmid})` : `guest ${b.vmid}`} on ${b.node}`;
}

// A storage as its own page and alerts name it: a node's own with its node.
export const storageName = (s: Pick<ProxmoxStorage, "name" | "node">) => (s.node ? `${s.name} on ${s.node}` : s.name);

export const storageFull = (s: Pick<ProxmoxStorage, "usedRatio">) => s.usedRatio !== null && s.usedRatio >= PROXMOX_FULL;

type Health = Pick<ProxmoxSnapshot, "cluster" | "nodes" | "haErrors" | "storages" | "backups" | "backupsCut" | "unread">;

// The nodes whose backups of the day weren't all read: one whose answer
// may have cut into the day, and one not known to be offline whose list
// didn't come back (a timeout, an error). An offline node is said as
// that, and red, already.
export function backupsNotRead(d: Pick<Health, "nodes" | "backupsCut" | "unread">): string[] {
  const unanswered = d.nodes.filter((n) => n.online !== false && d.unread?.includes(`backups:${n.name}`)).map((n) => n.name);
  return [...new Set([...(d.backupsCut ?? []), ...unanswered])];
}

// "pve1's", "pve1's and pve2's", "3 nodes'".
const whose = (nodes: readonly string[]) =>
  nodes.length > 3 ? `${nodes.length} nodes'` : nodes.length === 1 ? `${nodes[0]}'s` : `${nodes.slice(0, -1).map((n) => `${n}'s`).join(", ")} and ${nodes.at(-1)}'s`;

// What isn't known of the day's backups: the nodes not read whole, or
// whose list didn't come back. Said when no failure was seen among those
// read, as a failure that was seen is said, with "at least", as red.
// Amber, worth a look: nothing is known to have failed.
export function proxmoxBackupsUnsure(d: Pick<Health, "backups" | "backupsCut" | "nodes" | "unread">): string | null {
  const notRead = backupsNotRead(d);
  if (notRead.length === 0 || d.backups.some((b) => b.outcome === "failed")) return null;
  return `Not all of ${whose(notRead)} backups in the last day could be read`;
}

// That a day has passed with no backup, while the integration's alert for it
// is on (#1482): many homes back up weekly, or with something else. After as
// long as the alert waits, up to the two days that are read. Not said while a
// node's backups can't be read, as the alert isn't sent then.
export function proxmoxNoBackup(d: Pick<ProxmoxSnapshot, "backups" | "backupsCut" | "backupsFrom" | "lastBackup" | "noBackupAfter" | "nodes" | "refused" | "unread">): string | null {
  if (d.noBackupAfter === undefined || d.refused?.nodes || d.backups.length > 0) return null;
  if (!d.nodes.some((n) => n.online !== false) || backupsNotRead(d).length > 0) return null;
  if (!d.lastBackup) return "No backup has run in the last two days";
  const wait = Math.min(d.noBackupAfter / 60, PROXMOX_BACKUP_ASK_HOURS - PROXMOX_BACKUP_HOURS) * 3_600_000;
  if (d.lastBackup > d.backupsFrom - wait) return null;
  const hours = Math.round((d.backupsFrom - d.lastBackup) / 3_600_000) + PROXMOX_BACKUP_HOURS;
  return `No backup has run in the last day: the last one ended ${hours} hours ago`;
}

// What a problem is about: the cluster's own (quorum, a node, a guest under
// HA), a storage's or a backup's, which each have a tile of their own on
// the page.
export type ProxmoxProblem = { says: string; line: string; about: "cluster" | "storage" | "backup" };

// What can't be watched as it wasn't read: the parts the token may not
// read, with what to give it, and those that didn't answer this time.
// Amber, worth a look: nothing is known to be wrong, but what's wrong
// there would go unseen, its alerts unsent.
export function proxmoxPartsNotRead(d: Pick<ProxmoxSnapshot, "refused" | "unread">): { says: string; line: string }[] {
  const refused = PARTS.filter((p) => d.refused?.[p]);
  const missed = PARTS.filter((p) => p !== "nodes" && !d.refused?.[p] && d.unread?.includes(p));
  const out: { says: string; line: string }[] = [];
  if (refused.length > 0)
    out.push({
      says: `The token can't read ${listed(refused.map((p) => PART_NAMES[p]))}, so ${listed(refused.map((p) => WATCHED[p]))} can't be watched: ${GIVE_AUDITOR}`,
      line: refused.length === 1 ? cut(`Token can't read ${PART_SHORT[refused[0]]}`) : `Token can't read ${refused.length} parts`,
    });
  if (missed.length > 0)
    out.push({
      says: `Proxmox VE didn't answer for ${listed(missed.map((p) => PART_NAMES[p]))} this time, so ${listed(missed.map((p) => WATCHED[p]))} can't be watched until it does`,
      line: missed.length === 1 ? cut(`Couldn't read ${PART_SHORT[missed[0]]}`) : `${missed.length} parts not read`,
    });
  return out;
}

// Everything on the card's red list, each as a sentence and as a card's
// line, the most far-reaching first.
export function proxmoxProblemList(d: Health): ProxmoxProblem[] {
  const out: ProxmoxProblem[] = [];
  if (d.cluster.quorate === false) out.push({ says: "The cluster has lost quorum", line: "The cluster has lost quorum", about: "cluster" });
  const offline = d.nodes.filter((n) => n.online === false);
  if (offline.length === 1) out.push({ says: `Node ${offline[0].name} is offline`, line: cut(`${offline[0].name} is offline`), about: "cluster" });
  else if (offline.length > 1)
    out.push({
      says: `${offline[0].name} and ${plural(offline.length - 1, "more node")} are offline`,
      line: `${offline.length} nodes are offline`,
      about: "cluster",
    });
  const ha = d.haErrors;
  if (ha.length === 1) out.push({ says: `${guestName(ha[0])} is in HA's error state`, line: cut(`${ha[0].name}: HA error`), about: "cluster" });
  else if (ha.length > 1) out.push({ says: `${ha.length} guests are in HA's error state`, line: `${ha.length} guests in HA error`, about: "cluster" });
  const failed = d.backups.filter((b) => b.outcome === "failed");
  // A node whose backups weren't all read may have more: "at least".
  const more = backupsNotRead(d).length > 0;
  if (failed.length === 1 && !more) {
    const b = failed[0];
    out.push({
      says: `A backup ${backupOf(b)} failed in the last day`,
      line: cut(b.vmid === null ? `Backup on ${b.node} failed` : `Backup of ${b.guest ?? b.vmid} failed`),
      about: "backup",
    });
  } else if (failed.length > 0) {
    const n = `${failed.length} backup${failed.length === 1 ? "" : "s"}`;
    out.push(
      more
        ? { says: `At least ${n} failed in the last day`, line: `${failed.length}+ backup${failed.length === 1 ? "" : "s"} failed`, about: "backup" }
        : { says: `${n} failed in the last day`, line: `${n} failed`, about: "backup" }
    );
  }
  const full = d.storages.filter(storageFull);
  if (full.length > 0) {
    const s = full[0];
    const pct = Math.round((s.usedRatio ?? 0) * 100);
    out.push({
      says: `Storage ${storageName(s)} is ${pct}% full${full.length > 1 ? `, and ${plural(full.length - 1, "more storage")} over ${PROXMOX_FULL * 100}%` : ""}`,
      line: full.length > 1 ? `${full.length} storages are nearly full` : cut(`${s.name} is ${pct}% full`),
      about: "storage",
    });
  }
  return out;
}

// The problems as one sentence, for the deck's list and the Overview.
export function proxmoxTrouble(d: Health): string | undefined {
  const parts = proxmoxProblemList(d).map((p) => p.says);
  return parts.length ? parts.map((x, i) => (i ? lower(x) : x)).join(", and ") : undefined;
}

// The cluster's CPU and memory in use, as shares, across the nodes online
// that report them: each node's CPU weighted by its CPUs.
export function clusterUse(nodes: Health["nodes"]): { cpu: number | null; mem: number | null; memUsed: number | null; memTotal: number | null; cpus: number | null } {
  const up = nodes.filter((n) => n.online !== false);
  const cpus = up.filter((n) => n.cpu !== null && n.cpus);
  const cpuTotal = cpus.reduce((s, n) => s + (n.cpus ?? 0), 0);
  const mems = up.filter((n) => n.mem !== null && n.maxmem);
  const memTotal = mems.reduce((s, n) => s + (n.maxmem ?? 0), 0);
  const memUsed = mems.reduce((s, n) => s + (n.mem ?? 0), 0);
  return {
    cpu: cpuTotal > 0 ? cpus.reduce((s, n) => s + (n.cpu ?? 0) * (n.cpus ?? 0), 0) / cpuTotal : null,
    cpus: cpuTotal > 0 ? cpuTotal : null,
    mem: memTotal > 0 ? Math.min(1, memUsed / memTotal) : null,
    memUsed: memTotal > 0 ? memUsed : null,
    memTotal: memTotal > 0 ? memTotal : null,
  };
}
