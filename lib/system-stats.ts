// Server-side collector for the System Stats widget (#153): CPU, memory, and
// disk usage rendered as a home-page card. The hard part is honesty — a
// containerized deployment sees cgroup-scoped numbers while a bare-metal one
// sees the whole machine — so every result carries a `source` label the widget
// shows, and the numbers always describe what the label says:
//
// - "container": cgroup v2 readings (/sys/fs/cgroup) — this container's own
//   CPU time and memory, against its configured limits. The default inside
//   Docker/Podman/Kubernetes, with no extra privileges or mounts.
// - "host": whole-machine readings. Chosen on bare metal (reads /proc
//   directly), or opted into from a container by mounting the host's /proc
//   read-only (default mount point /host/proc, override with
//   CTRLCENTER_HOST_PROC) — see the Help's System stats card.
//
// The uptime, the load average and the CPU's temperature (#1234) are the
// machine's whatever the rest is: the kernel tells a container the same as
// anyone. So each of those says whose it is.
//
// Reads are cheap local files, but the collector is still time-boxed and
// cached: the home page is force-dynamic and reachable anonymously, so a
// slow or hung read degrades the card — it must never hang the render.

import fs from "fs/promises";
import os from "os";
import { basename } from "path";
import { CONFIG_DIR } from "./config";
import { MAX_STAT_DISKS, type StatPart } from "./schema";
import { log, errorReason } from "./log";
import { globalSingleton } from "./singleton";

export type SystemStatsSource = "container" | "host";

export type DiskStat = {
  label: string;
  usedBytes: number;
  totalBytes: number;
};

export type SystemStats = {
  // What the CPU/memory numbers describe — shown on the card so a reading is
  // never silently wrong about its scope. Disks are per-path either way.
  source: SystemStatsSource;
  // Overall CPU load, 0–100 across all available cores; null until a second
  // sample exists (or when the platform exposes no counters).
  cpu: { percent: number; cores: number } | null;
  memory: { usedBytes: number; totalBytes: number } | null;
  disks: DiskStat[];
  // The rest of the rows (#1234), each there where it could be read. `host`:
  // it's the machine's, even beside a container's own CPU and memory.
  load?: { one: number; five: number; fifteen: number; host: boolean };
  // Always the machine's.
  temperature?: { celsius: number };
  // Bytes a second, in and out.
  // `measuring`: read, and too soon after the first time to say how much.
  network?: ({ inPerSecond: number; outPerSecond: number } | { measuring: true }) & { host: boolean };
  uptime?: { seconds: number; host: boolean };
};

// Where a host-mode deployment mounts the host's /proc (read-only).
const HOST_PROC = process.env.CTRLCENTER_HOST_PROC || "/host/proc";
const CGROUP = "/sys/fs/cgroup";
const SYS = "/sys";

// One fresh collection per CACHE_MS serves any burst of renders; SAMPLE_MS is
// the paired-sample interval used only when no previous CPU counter exists
// (first render of a process); TIMEBOX_MS bounds the whole collection.
const CACHE_MS = 5_000;
const SAMPLE_MS = 180;
const TIMEBOX_MS = 800;

// --- Pure parsers (unit-tested; the collector wires them to real files) ---

// cgroup v2 cpu.max: "<quota> <period>" in usec, or "max <period>" for
// unlimited. Returns the core budget (quota/period), or null when unlimited.
export function parseCpuMax(text: string): number | null {
  const [quota, period] = text.trim().split(/\s+/);
  if (quota === "max") return null;
  const q = Number(quota);
  const p = Number(period);
  return Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0
    ? q / p
    : null;
}

// cgroup v2 cpu.stat: the cumulative "usage_usec <n>" line.
export function parseCpuUsageUsec(text: string): number | null {
  const m = /^usage_usec\s+(\d+)/m.exec(text);
  return m ? Number(m[1]) : null;
}

// cgroup v2 memory.current / memory.max: a byte count, or "max" for no limit.
export function parseBytesOrMax(text: string): number | null {
  const t = text.trim();
  if (t === "max") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// cgroup v2 memory.stat: the "inactive_file <n>" line — reclaimable page
// cache, subtracted from memory.current so the reading matches what `docker
// stats` reports instead of counting cache as pressure.
export function parseInactiveFile(text: string): number | null {
  const m = /^inactive_file\s+(\d+)/m.exec(text);
  return m ? Number(m[1]) : null;
}

// /proc/stat's aggregate "cpu " line → cumulative idle and total jiffies.
// idle includes iowait (both are "not doing work"); total is the sum of all
// columns so the percentage self-normalizes across core counts.
export function parseProcStatCpu(
  text: string
): { idleTicks: number; totalTicks: number } | null {
  const m = /^cpu\s+(.+)$/m.exec(text);
  if (!m) return null;
  const cols = m[1].trim().split(/\s+/).map(Number);
  if (cols.length < 4 || cols.some((n) => !Number.isFinite(n))) return null;
  const idle = cols[3] + (cols[4] ?? 0); // idle + iowait
  const total = cols.reduce((a, b) => a + b, 0);
  return { idleTicks: idle, totalTicks: total };
}

// /proc/meminfo → total and available bytes (the kernel's own estimate of
// what's usable without swapping, so page cache doesn't read as pressure).
export function parseMeminfo(
  text: string
): { totalBytes: number; availableBytes: number } | null {
  const total = /^MemTotal:\s+(\d+)\s*kB/m.exec(text);
  const avail = /^MemAvailable:\s+(\d+)\s*kB/m.exec(text);
  if (!total || !avail) return null;
  return {
    totalBytes: Number(total[1]) * 1024,
    availableBytes: Number(avail[1]) * 1024,
  };
}

// /proc/uptime: seconds since the machine started, then idle ones.
export function parseUptime(text: string): number | null {
  const n = Number(text.trim().split(/\s+/)[0] || NaN);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// /proc/loadavg: over the last 1, 5 and 15 minutes.
export function parseLoadavg(text: string): { one: number; five: number; fifteen: number } | null {
  const [one, five, fifteen] = text.trim().split(/\s+/).slice(0, 3).map(Number);
  return [one, five, fifteen].every((n) => Number.isFinite(n) && n >= 0) ? { one, five, fifteen } : null;
}

// What an interface's name says of one that carries what another has carried
// already (a bridge, a tunnel, a container's end, a VLAN or a bond over the
// cards under it) or nothing off the machine: counted too, a download into a
// container on this machine would be there three times.
const CARRIED = /^(lo$|docker|br-|br\d|bridge|virbr|vmbr|veth|vnet|tap|tun|wg|tailscale|zt|fw(br|ln|pr)|cni|flannel|cali|cilium|lxc|lxd|incus|kube|podman|ovs|dummy|ifb|bond|team|sit|ip6tnl|gre|macv)|[.:@]/;
// And one only a machine that runs containers or guests has: a container on
// that machine's own network reads its interfaces, not any of its own.
const RUNS_CONTAINERS = /^(docker|br-|veth|virbr|vmbr|cni|podman)/;

// /proc/net/dev: bytes received and sent, since each interface came up.
export function parseNetDev(text: string): { inBytes: number; outBytes: number; host: boolean } | null {
  const all = text.split("\n").flatMap((line) => {
    const m = /^\s*(\S+):\s*(\d+(?:\s+\d+)+)\s*$/.exec(line);
    const counts = m ? m[2].split(/\s+/).map(Number) : [];
    return m && counts.length >= 9 ? [{ name: m[1], in: counts[0], out: counts[8] }] : [];
  });
  const own = all.filter((i) => !CARRIED.test(i.name));
  if (own.length === 0) return null;
  return {
    inBytes: own.reduce((n, i) => n + i.in, 0),
    outBytes: own.reduce((n, i) => n + i.out, 0),
    host: all.some((i) => RUNS_CONTAINERS.test(i.name)),
  };
}

// --- Collection ---

async function readText(path: string): Promise<string | null> {
  try {
    return await fs.readFile(path, "utf8");
  } catch {
    return null;
  }
}

// The previous reading of each counter, kept between renders so a percentage
// or a rate can be computed as a delta without sleeping on every request. The
// key pins a sample to its source (cgroup vs a /proc path) so switching modes
// can't mix counters. Held on globalThis: Next bundles lib/* per route entry,
// so a module-level variable would keep a separate sample per route.
type CpuCounter =
  | { kind: "cgroup"; usec: number; at: number }
  | { kind: "proc"; idleTicks: number; totalTicks: number; at: number };
type NetCounter = { inBytes: number; outBytes: number; host: boolean; at: number };

type StatsState = {
  prev: Map<string, CpuCounter | NetCounter>;
  cache: { stats: SystemStats | null; disksKey: string; at: number } | null;
};
const state = globalSingleton<StatsState>("__ctrlcenterSystemStats", () => ({
  prev: new Map(),
  cache: null,
}));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const clampPct = (n: number) => Math.min(100, Math.max(0, n));

// Two readings of a counter to tell its pace by: the last render's and one
// now, or else a one-off pair (~180 ms, once per process start). The last
// one is usable when it's old enough that the delta is meaningful, and fresh
// enough that it still describes "now" rather than an average since long ago.
// The current reading always replaces it, so the next render is delta-based.
async function twice<T extends CpuCounter | NetCounter>(key: string, read: (now: number) => Promise<T | null>): Promise<[T, T] | null> {
  const now = Date.now();
  let cur = await read(now);
  if (cur === null) return null;
  // What's kept under a key is what `read` gave for it.
  let prev = state.prev.get(key) as T | undefined;
  const age = prev ? now - prev.at : 0;
  if (!prev || age < 500 || age > 5 * 60_000) {
    prev = cur;
    await sleep(SAMPLE_MS);
    cur = await read(Date.now());
    if (cur === null) return null;
  }
  state.prev.set(key, cur);
  return [prev, cur];
}

async function readCgroupCounter(now: number): Promise<CpuCounter | null> {
  const stat = await readText(`${CGROUP}/cpu.stat`);
  const usec = stat ? parseCpuUsageUsec(stat) : null;
  return usec === null ? null : { kind: "cgroup", usec, at: now };
}

async function readProcCounter(
  base: string,
  now: number
): Promise<CpuCounter | null> {
  const stat = await readText(`${base}/stat`);
  const ticks = stat ? parseProcStatCpu(stat) : null;
  return ticks === null ? null : { kind: "proc", ...ticks, at: now };
}

function cpuPercent(prev: CpuCounter, cur: CpuCounter, cores: number): number | null {
  if (prev.kind === "cgroup" && cur.kind === "cgroup") {
    const elapsedUsec = (cur.at - prev.at) * 1000;
    if (elapsedUsec <= 0) return null;
    return clampPct(((cur.usec - prev.usec) / (elapsedUsec * cores)) * 100);
  }
  if (prev.kind === "proc" && cur.kind === "proc") {
    const dTotal = cur.totalTicks - prev.totalTicks;
    const dIdle = cur.idleTicks - prev.idleTicks;
    if (dTotal <= 0) return null;
    return clampPct(((dTotal - dIdle) / dTotal) * 100);
  }
  return null;
}

// CPU percentage for one source.
async function collectCpu(
  key: string,
  read: (now: number) => Promise<CpuCounter | null>,
  cores: number
): Promise<{ percent: number; cores: number } | null> {
  const pair = await twice(key, read);
  const percent = pair && cpuPercent(...pair, cores);
  return percent === null ? null : { percent, cores };
}

// Some network cards add up what they've carried only every second or two, so
// two readings closer than this can say nothing went by while plenty did (ms).
const COUNTED_MS = 2500;
// What went over the network, a second. Null where a counter went back, as
// when an interface was taken down and up.
export function networkPace(prev: NetCounter, cur: NetCounter): SystemStats["network"] | null {
  const seconds = (cur.at - prev.at) / 1000;
  const [got, sent] = [cur.inBytes - prev.inBytes, cur.outBytes - prev.outBytes];
  if (seconds > 0 && cur.at - prev.at < COUNTED_MS && got === 0 && sent === 0) return { measuring: true, host: cur.host };
  return seconds > 0 && got >= 0 && sent >= 0 ? { inPerSecond: got / seconds, outPerSecond: sent / seconds, host: cur.host } : null;
}

async function collectNetwork(file: string): Promise<SystemStats["network"]> {
  const pair = await twice<NetCounter>(`net:${file}`, async (at) => {
    const text = await readText(file);
    const counts = text ? parseNetDev(text) : null;
    return counts && { ...counts, at };
  });
  return (pair && networkPace(...pair)) ?? undefined;
}

// The files of /proc a container of LXC's has of its own (lxcfs), where
// Docker's are the machine's.
async function ownProcFiles(): Promise<Set<string>> {
  const mounts = (await readText("/proc/self/mounts")) ?? "";
  return new Set(
    mounts
      .split("\n")
      .map((line) => line.split(" "))
      .filter(([, , kind]) => kind === "fuse.lxcfs")
      .map(([, file]) => file)
  );
}

// The machine's uptime and load, out of `proc`; in a container, whether
// they're the machine's or its own.
async function collectKernel(proc: string, inContainer: boolean): Promise<Pick<SystemStats, "uptime" | "load">> {
  const [up, load, own] = await Promise.all([readText(`${proc}/uptime`), readText(`${proc}/loadavg`), inContainer ? ownProcFiles() : new Set<string>()]);
  const seconds = up ? parseUptime(up) : null;
  const loads = load ? parseLoadavg(load) : null;
  return {
    ...(seconds === null ? {} : { uptime: { seconds, host: !own.has("/proc/uptime") } }),
    ...(loads === null ? {} : { load: { ...loads, host: !own.has("/proc/loadavg") } }),
  };
}

// Which of the kernel's thermal zones is the processor's, the surest first:
// Intel's, then the names boards such as a Raspberry Pi give theirs. Not
// ACPI's (`acpitz`), which on many boards never moves, or is the case's.
const CPU_ZONES = [/^x86_pkg_temp$/, /^package[-_]thermal/, /^cpu[-_\d]*thermal/, /^soc[-_\d]*thermal/];
// AMD's processors have no zone, but a sensor of their own.
const CPU_SENSORS = ["k10temp", "zenpower", "coretemp", "cpu_thermal"];

// The processor's temperature, or undefined where nothing says it. `sys`:
// where the kernel's /sys is, which a container has as the machine does.
export async function cpuTemperature(sys = SYS): Promise<SystemStats["temperature"]> {
  const list = (dir: string, start: string) => fs.readdir(dir).then((names) => names.filter((n) => n.startsWith(start)).map((n) => `${dir}/${n}`), () => []);
  // In thousandths of a degree; a sensor that's off can say 0 or worse.
  const degrees = async (file: string) => {
    const n = Number((await readText(file))?.trim() || NaN) / 1000;
    return n > 0 && n < 150 ? { celsius: n } : undefined;
  };
  const named = (dirs: string[], file: string) => Promise.all(dirs.map(async (dir) => ({ dir, name: (await readText(`${dir}/${file}`))?.trim() ?? "" })));

  const zones = await named(await list(`${sys}/class/thermal`, "thermal_zone"), "type");
  for (const is of CPU_ZONES) {
    for (const zone of zones.filter((z) => is.test(z.name))) {
      const read = await degrees(`${zone.dir}/temp`);
      if (read) return read;
    }
  }
  const sensors = await named(await list(`${sys}/class/hwmon`, "hwmon"), "name");
  for (const name of CPU_SENSORS) {
    for (const { dir } of sensors.filter((s) => s.name === name)) {
      // Some of AMD's first add an offset to the reading for their fans, and
      // have the die's own beside it.
      const die = (await readText(`${dir}/temp2_label`))?.trim() === "Tdie";
      const read = await degrees(`${dir}/temp${die ? 2 : 1}_input`);
      if (read) return read;
    }
  }
  return undefined;
}

async function collectContainer(): Promise<SystemStats> {
  const [cpuMaxText, memCurrent, memMax, memStat] = await Promise.all([
    readText(`${CGROUP}/cpu.max`),
    readText(`${CGROUP}/memory.current`),
    readText(`${CGROUP}/memory.max`),
    readText(`${CGROUP}/memory.stat`),
  ]);
  // Core budget from the cgroup quota; an unlimited container is measured
  // against every core the host shows it (that's what it may actually use).
  const cores = (cpuMaxText ? parseCpuMax(cpuMaxText) : null) ?? os.cpus().length;
  const cpu = await collectCpu("cgroup", readCgroupCounter, cores);

  const current = memCurrent ? parseBytesOrMax(memCurrent) : null;
  const inactive = memStat ? parseInactiveFile(memStat) : null;
  // Unlimited memory (max = "max") is measured against the host's total —
  // that's the real ceiling the container can hit.
  const limit = (memMax ? parseBytesOrMax(memMax) : null) ?? os.totalmem();
  const memory =
    current === null
      ? null
      : {
          usedBytes: Math.max(0, current - (inactive ?? 0)),
          totalBytes: limit,
        };
  return { source: "container", cpu, memory, disks: [] };
}

async function collectProc(base: string): Promise<SystemStats> {
  const cpu = await collectCpu(
    `proc:${base}`,
    (now) => readProcCounter(base, now),
    os.cpus().length
  );
  const meminfoText = await readText(`${base}/meminfo`);
  const meminfo = meminfoText ? parseMeminfo(meminfoText) : null;
  const memory = meminfo
    ? {
        usedBytes: meminfo.totalBytes - meminfo.availableBytes,
        totalBytes: meminfo.totalBytes,
      }
    : null;
  return { source: "host", cpu, memory, disks: [] };
}

// A disk row's public-facing label. The System Stats card renders on the
// anonymous home page, so a blank label must never fall through to the raw
// mount path — that would hand signed-out visitors an internal filesystem-layout
// detail (#184). Fall back to the path's last segment ("/mnt/nas/media" →
// "media"), or a generic "Disk" when even that is empty (e.g. the root "/").
export function diskLabel(label: string, mountPath: string): string {
  const trimmed = label.trim();
  if (trimmed !== "") return trimmed;
  const base = basename(mountPath.trim());
  return base !== "" ? base : "Disk";
}

async function collectDisks(
  extra: { label: string; path: string }[]
): Promise<DiskStat[]> {
  // The data volume first (it's where this app's own state lives), then the
  // admin's explicit mount rows. A path has to be mounted into this
  // container's namespace to be measurable — that's documented on /help.
  const rows = [
    { label: "Data", path: CONFIG_DIR },
    ...extra
      .map((d) => ({ label: d.label.trim(), path: d.path.trim() }))
      .filter((d) => d.path !== "")
      .slice(0, MAX_STAT_DISKS),
  ];
  const out: DiskStat[] = [];
  for (const row of rows) {
    try {
      const s = await fs.statfs(row.path);
      // Only the label reaches the client — the raw path is never serialized,
      // so it can't leak through the props even for a well-labelled row.
      out.push({
        label: diskLabel(row.label, row.path),
        usedBytes: (s.blocks - s.bfree) * s.bsize,
        totalBytes: s.blocks * s.bsize,
      });
    } catch {
      // Not mounted / typo'd path: skip the row rather than fail the card.
    }
  }
  return out;
}

async function collect(
  extraDisks: { label: string; path: string }[]
): Promise<SystemStats> {
  // Source detection, most-specific first:
  // 1. Host /proc mounted in (opt-in host mode from a container).
  // 2. cgroup v2 files present — memory.max only exists in a NON-root cgroup,
  //    which is what distinguishes a container from bare metal (where
  //    /sys/fs/cgroup is the root cgroup and carries no limits files).
  // 3. Bare metal: read /proc directly — the numbers genuinely are the host.
  const [hostStat, memMax] = await Promise.all([
    readText(`${HOST_PROC}/stat`),
    readText(`${CGROUP}/memory.max`),
  ]);
  const mounted = hostStat !== null;
  const proc = mounted ? HOST_PROC : "/proc";
  const inContainer = !mounted && memMax !== null;
  const [base, kernel, temperature, network, disks] = await Promise.all([
    inContainer ? collectContainer() : collectProc(proc),
    collectKernel(proc, inContainer),
    cpuTemperature(),
    // The host's network is its first process's: a container reading the
    // mounted /proc/net/dev would get its own.
    collectNetwork(mounted ? `${proc}/1/net/dev` : `${proc}/net/dev`),
    collectDisks(extraDisks),
  ]);
  return {
    ...base,
    ...kernel,
    ...(temperature ? { temperature } : {}),
    ...(network ? { network: { ...network, host: !inContainer || network.host } } : {}),
    disks,
  };
}

// The rows a card shows, out of all that was read (#1234): what it doesn't
// show doesn't reach its page.
export function statsShown(stats: SystemStats | null, parts: readonly StatPart[]): SystemStats | null {
  if (!stats) return null;
  const has = (part: StatPart) => parts.includes(part);
  const { load, temperature, network, uptime } = stats;
  return {
    source: stats.source,
    cpu: has("cpu") ? stats.cpu : null,
    memory: has("memory") ? stats.memory : null,
    disks: has("disks") ? stats.disks : [],
    ...(load && has("load") ? { load } : {}),
    ...(temperature && has("temperature") ? { temperature } : {}),
    ...(network && has("network") ? { network } : {}),
    ...(uptime && has("uptime") ? { uptime } : {}),
  };
}

// Collect the stats for one render, cached for CACHE_MS and time-boxed to
// TIMEBOX_MS. Returns null when collection failed or timed out — the widget's
// cell degrades; the page renders regardless.
export async function collectSystemStats(
  extraDisks: { label: string; path: string }[]
): Promise<SystemStats | null> {
  const disksKey = JSON.stringify(extraDisks);
  const cached = state.cache;
  if (cached && cached.disksKey === disksKey && Date.now() - cached.at < CACHE_MS) {
    return cached.stats;
  }
  let stats: SystemStats | null = null;
  try {
    stats = await Promise.race([
      collect(extraDisks),
      sleep(TIMEBOX_MS).then(() => null),
    ]);
  } catch (e) {
    log.warn("system stats collection failed", { reason: errorReason(e) });
  }
  state.cache = { stats, disksKey, at: Date.now() };
  return stats;
}
