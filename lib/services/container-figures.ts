// What each running container takes (#1445): its CPU and its memory, for the
// list on a Docker host's page and in an open Portainer environment, which
// pass on the same Docker API. Server-side only.
//
// Docker keeps a container's CPU time as a count that only goes up, so a figure
// takes two readings. Asked for one shot (`one-shot`, Docker 20.10), it gives
// the count at once, in a millisecond or two; an older one ignores that, takes
// a second reading of its own first and answers with both, after a second or
// two. So the reading before is kept here, and the CPU is what was used since:
// over the page's own refresh, and over one second when it has just opened.
//
// The list never waits for any of it: the page asks for the figures by
// themselves once it has the list, and shows them as they come.
import { mapLimit } from "../concurrency";
import { globalSingleton } from "../singleton";

// CPU as `docker stats` counts it, 100 for the whole of one CPU, and memory in
// bytes, without the files Linux keeps in what's spare. Null where Docker
// doesn't say, as on a Raspberry Pi that doesn't count memory.
export type ContainerFigures = { cpu: number | null; memory: number | null };

// What a page's asking gets: the figures by container id, and of the host how
// many CPUs it has and how much memory, as far as those say. `none`: why there
// are no figures of any, while containers run: they're refused, as by a socket
// proxy that passes on the list alone, or didn't come in time.
export type HostFigures = {
  figures: Record<string, ContainerFigures>;
  cpus: number | null;
  memory: number | null;
  none?: "refused" | "unanswered";
};

// A Docker API as a page reaches it: a host's socket proxy, or an environment
// in Portainer. `key` tells it from the others.
export type ContainerHost = {
  key: string;
  get: (path: string, timeoutMs: number) => Promise<{ status: number; text: string }>;
};

// Which to read. On a large host, each refresh reads the busiest and those on
// the page's screen; the rest when it asks, to list them by their figures.
export type Wanted = {
  all: boolean;
  // Their ids' first twelve digits.
  shown: ReadonlySet<string>;
};
export const LARGE_HOST = 20;
export const BUSIEST = 10;

// All of one asking, whatever a host's size: what hasn't been read by then
// comes first the next time.
export const FIGURES_BUDGET_MS = 5_000;
const AT_ONCE = 4;
// The least between the two readings a figure is made of, and the most.
const LEAST_MS = 1_000;
const MOST_MS = 2 * 60_000;
// One read this recently is good enough for a second page, and one read longer
// ago than this isn't shown.
const FRESH_MS = 3_000;
const STALE_MS = 60_000;
// A host nobody has looked at for this long is forgotten.
const FORGOTTEN_MS = 10 * 60_000;

type Count = { cpu: number; system: number };
type Known = {
  figures: ContainerFigures;
  // When that was read, and the count its next CPU figure starts from.
  at: number;
  from: (Count & { at: number }) | null;
};
// `limit`: the most memory any of them may have.
type Host = { askedAt: number; known: Map<string, Known>; cpus: number; limit: number };
const hosts = globalSingleton<Map<string, Host>>("__ctrlcenterContainerFigures", () => new Map());

export function forgetContainerFigures(): void {
  hosts.clear();
}

function hostAt(key: string, now: number): Host {
  for (const [k, h] of hosts) if (now - h.askedAt > FORGOTTEN_MS) hosts.delete(k);
  const host = hosts.get(key) ?? { askedAt: now, known: new Map(), cpus: 0, limit: 0 };
  host.askedAt = now;
  hosts.set(key, host);
  return host;
}

type RawCpu = { cpu_usage?: { total_usage?: unknown; percpu_usage?: unknown }; system_cpu_usage?: unknown; online_cpus?: unknown };
type RawStats = {
  cpu_stats?: RawCpu;
  precpu_stats?: RawCpu;
  memory_stats?: { usage?: unknown; limit?: unknown; stats?: Record<string, unknown> };
};
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

function cpuOf(raw: RawCpu | undefined): Count | null {
  const cpu = count(raw?.cpu_usage?.total_usage);
  const system = count(raw?.system_cpu_usage);
  // A one-shot answer has a reading before it too, of zeros.
  return cpu !== null && system ? { cpu, system } : null;
}

// Exported for the unit tests: one container's /stats answer. Memory as
// `docker stats` has it: less the inactive files, which the two versions of
// Linux's cgroups call by two names.
export function mapContainerStats(raw: unknown): { now: Count | null; before: Count | null; cpus: number; memory: number | null; limit: number } | null {
  if (!raw || typeof raw !== "object" || !("cpu_stats" in raw)) return null;
  const { cpu_stats, precpu_stats, memory_stats } = raw as RawStats;
  const each = cpu_stats?.cpu_usage?.percpu_usage;
  const used = count(memory_stats?.usage);
  const files = count(memory_stats?.stats?.total_inactive_file) ?? count(memory_stats?.stats?.inactive_file) ?? 0;
  return {
    now: cpuOf(cpu_stats),
    before: cpuOf(precpu_stats),
    cpus: count(cpu_stats?.online_cpus) || (Array.isArray(each) ? each.length : 0),
    memory: used === null ? null : files < used ? used - files : used,
    limit: count(memory_stats?.limit) ?? 0,
  };
}

// The share of one CPU between two counts: null where the container was
// started again between them, which sets its own back.
function share(from: Count, to: Count, cpus: number): number | null {
  const [cpu, system] = [to.cpu - from.cpu, to.system - from.system];
  return cpu >= 0 && system > 0 && cpus > 0 ? Number(((cpu / system) * cpus * 100).toFixed(2)) : null;
}

// A container without a limit of its own has all the host's memory for one, and
// Docker keeps the rest under that. A limit somebody set is a round number, in
// whole MiB, where what Linux counts all but never is: with nothing but those,
// how much the host has isn't said. (Docker's own /info has it, which the
// socket proxies turn down unless told otherwise.)
const MIB = 1024 ** 2;
const hostMemory = (limit: number): number | null => (limit > 0 && limit % MIB !== 0 ? limit : null);

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

// Which to read, and in what order: those read longest ago first, so one asking
// goes on from where the last ran out of time.
function chosen(ids: string[], known: Map<string, Known>, wanted: Wanted): string[] {
  const cpu = (id: string) => known.get(id)?.figures.cpu ?? -1;
  const readAt = (id: string) => known.get(id)?.at ?? 0;
  if (ids.length > LARGE_HOST && !wanted.all && known.size > 0) {
    const busiest = [...ids].sort((a, b) => cpu(b) - cpu(a)).slice(0, BUSIEST);
    const shown = ids.filter((id) => wanted.shown.has(id.slice(0, 12)));
    return [...new Set([...busiest, ...shown])];
  }
  return [...ids].sort((a, b) => readAt(a) - readAt(b) || cpu(b) - cpu(a));
}

// The figures of a host's running containers, by their ids. One that won't say,
// or none at all where a socket proxy refuses to pass the question on, is left
// out: the list says the rest of it. Throws only where the containers
// themselves can't be read.
export async function readContainerFigures(host: ContainerHost, wanted: Wanted): Promise<HostFigures> {
  const until = Date.now() + FIGURES_BUDGET_MS;
  const left = () => until - Date.now();
  const kept = hostAt(host.key, Date.now());
  const { known } = kept;
  const list = await host.get("/containers/json", left());
  const raw = parsed(list.text);
  if (list.status !== 200 || !Array.isArray(raw)) throw new Error(`HTTP ${list.status}`);
  const ids = (raw as { Id?: unknown; State?: unknown }[]).flatMap((c) => (typeof c?.Id === "string" && /^[0-9a-f]{12,64}$/.test(c.Id) && c.State === "running" ? [c.Id] : []));
  const running = new Set(ids);
  for (const id of known.keys()) if (!running.has(id)) known.delete(id);

  let over = false;
  let refused = false;
  let [answered, failed] = [0, 0];
  const read = async (id: string): Promise<void> => {
    if (over || left() <= 0) return;
    const last = known.get(id);
    if (last && last.figures.cpu !== null && Date.now() - last.at < FRESH_MS) return;
    const res = await host.get(`/containers/${id}/stats?stream=false&one-shot=true`, left()).catch(() => null);
    const stats = res?.status === 200 ? mapContainerStats(parsed(res.text)) : null;
    if (!stats) {
      refused ||= res?.status === 401 || res?.status === 403;
      // The first few all refused, or none answered: the rest are the same.
      if (++failed >= AT_ONCE && answered === 0) over = true;
      return;
    }
    answered++;
    kept.cpus = stats.cpus || kept.cpus;
    kept.limit = Math.max(kept.limit, stats.limit);
    const at = Date.now();
    const before = last?.from && at - last.from.at <= MOST_MS ? last.from : null;
    const since = before && at - before.at >= LEAST_MS ? before : stats.before;
    const cpu = stats.now && since ? share(since, stats.now, stats.cpus) : null;
    // Too soon after the last count to go by: that one stands, and its figure.
    const early = before !== null && cpu === null && at - before.at < LEAST_MS;
    known.set(id, {
      figures: { cpu: early ? (last?.figures.cpu ?? null) : cpu, memory: stats.memory },
      at,
      from: early ? before : stats.now && { ...stats.now, at },
    });
  };
  const readAll = async () => {
    const asked = chosen(ids, known, wanted);
    const from = Date.now();
    await mapLimit(asked, AT_ONCE, read);
    // Once more, a second on, for those with nothing before it to go by.
    const once = asked.filter((id) => {
      const k = known.get(id);
      return k?.from && k.figures.cpu === null && k.at >= from;
    });
    await mapLimit(once, AT_ONCE, async (id) => {
      const wait = (known.get(id)?.from?.at ?? 0) + LEAST_MS - Date.now();
      if (over || wait >= left()) return;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      await read(id);
    });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, Math.max(0, left()))));
  await Promise.race([readAll(), late]).finally(() => clearTimeout(timer));
  over = true;

  const oldest = Date.now() - STALE_MS;
  const figures = Object.fromEntries(
    ids.flatMap((id) => {
      const k = known.get(id);
      return k && k.at >= oldest && (k.figures.cpu !== null || k.figures.memory !== null) ? [[id, k.figures]] : [];
    })
  );
  const none = ids.length === 0 || Object.keys(figures).length > 0 ? {} : { none: refused ? ("refused" as const) : ("unanswered" as const) };
  return { figures, cpus: kept.cpus || null, memory: hostMemory(kept.limit), ...none };
}

// What the page's request asks for.
export function wantedOf(params: URLSearchParams): Wanted {
  const shown = (params.get("shown") ?? "").split(",").filter((id) => /^[0-9a-f]{12}$/.test(id));
  return { all: params.get("all") === "1", shown: new Set(shown.slice(0, 100)) };
}
