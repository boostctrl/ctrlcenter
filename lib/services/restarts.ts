// Which containers keep restarting (#1528): one that Docker starts again each
// time it stops, all day, which nothing pointed out. Read from the container
// list alone, a Docker host's or an environment's of Portainer's, with no
// request for each container: how often one has been started again
// (RestartCount) is only in its own /json. Server-side only.
//
// Two things in the list tell, seen with Docker 29:
//
// - One that stops soon after each start is "Restarting (1) 12 seconds ago"
//   most of the time. Docker waits before each new try, 0.1 seconds at first
//   and twice as long each time, up to a minute. So one that has waited ten
//   seconds has stopped by itself eight times in a row.
// - Docker starts from 0.1 seconds again once it ran for ten. So one that runs
//   for a while first, until it gives up on its database say, only ever reads
//   "Up 14 seconds", as if it had just been started. What tells is several
//   readings: that it was started again between them, three times.
//
// One restart by hand, by an update or with the computer is a single start
// ("Up 3 seconds", never "Restarting"), and a container that was updated is a
// new one, so neither counts. Nor does a job that's stopped between its runs.
import { globalSingleton } from "../singleton";

const WAITED_S = 10;
const RAN_S = 10;
const TIMES = 3;
// The three starts within this. One that lasts longer than half of it between
// two isn't noticed.
const WITHIN_MS = 10 * 60_000;
// Two starts are at least RAN_S apart where the state doesn't say it, and the
// time read for one is out by a second or two.
const APART_MS = 5_000;
// Over once it has been up for twice as long as it was between two starts, and
// for this long at least.
const STEADY_MS = 2 * 60_000;
// A host that nobody has read for this long is forgotten.
const FORGOTTEN_MS = 30 * 60_000;
// What's watched at most, whatever a service says there is.
const MOST_CONTAINERS = 1000;
const MOST_HOSTS = 200;

// `startedAt`: when it last started, as far as was read. `starts`: when it was
// started again while it was watched, the last few. `waiting`: Docker had it
// wait, and it hasn't run for long since.
type Watched = { startedAt: number; starts: number[]; waiting: boolean };
type Host = { at: number; containers: Map<string, Watched>; found: number };
const hosts = globalSingleton<Map<string, Host>>("__ctrlcenterRestarts", () => new Map());

export function forgetRestarts(): void {
  hosts.clear();
}

// How many seconds it has been so, in Docker's words: "Up Less than a second",
// "Restarting (1) 12 seconds ago". Infinity past a minute, null where it isn't
// said.
function secondsOf(status: string): number | null {
  const said = /^(?:Up|Restarting \(-?\d+\)) (?:(Less than a second)|(\d+) seconds?\b|\S)/.exec(status);
  return !said ? null : said[1] ? 0 : said[2] ? Number(said[2]) : Infinity;
}

// Whether it was started again often enough, and lately.
function often(starts: number[], now: number): boolean {
  if (starts.length < TIMES) return false;
  const last = starts[starts.length - 1];
  const apart = starts.slice(1).map((t, i) => t - starts[i]);
  return last - starts[0] <= WITHIN_MS && now - last <= Math.max(STEADY_MS, 2 * Math.max(...apart));
}

type Listed = { Id?: unknown; State?: unknown; Status?: unknown };

// The ids of those that keep restarting, in a list just read. `host` tells the
// list from others: the address it's read at.
export function keepRestarting(host: string, list: unknown, now = Date.now()): ReadonlySet<string> {
  for (const [k, h] of hosts) if (now - h.at > FORGOTTEN_MS) hosts.delete(k);
  const before = hosts.get(host)?.containers;
  const containers = new Map<string, Watched>();
  const found = new Set<string>();
  for (const c of Array.isArray(list) ? (list as Listed[]).slice(0, MOST_CONTAINERS) : []) {
    if (typeof c?.Id !== "string" || typeof c.Status !== "string") continue;
    const { Id: id, Status: status } = c;
    const was = before?.get(id);
    const seconds = secondsOf(status);
    const next: Watched = { startedAt: was?.startedAt ?? now, starts: was?.starts ?? [], waiting: was?.waiting === true };
    if (c.State === "restarting") next.waiting ||= (seconds ?? 0) >= WAITED_S;
    else if (c.State === "running") {
      const just = seconds !== null && Number.isFinite(seconds);
      const startedAt = just ? now - seconds * 1000 : (was?.startedAt ?? 0);
      if (!was) next.startedAt = startedAt;
      else if (startedAt > was.startedAt + APART_MS) Object.assign(next, { startedAt, starts: [...was.starts, startedAt].slice(-TIMES) });
      next.waiting &&= just && seconds < RAN_S;
    } else continue;
    containers.set(id, next);
    if (next.waiting || often(next.starts, now)) found.add(id);
  }
  // The one read longest ago makes room.
  hosts.delete(host);
  if (hosts.size >= MOST_HOSTS) hosts.delete(hosts.keys().next().value!);
  hosts.set(host, { at: now, containers, found: found.size });
  return found;
}

// Whether any did in the last list of a host's that was read.
export const wereRestarting = (host: string): boolean => (hosts.get(host)?.found ?? 0) > 0;
