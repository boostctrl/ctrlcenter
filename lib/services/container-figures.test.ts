import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUSIEST, FIGURES_BUDGET_MS, LARGE_HOST, forgetContainerFigures, mapContainerStats, readContainerFigures, wantedOf, type ContainerHost, type Wanted } from "./container-figures";

// What each running container takes (#1445), from Docker's own answers.

const NS = 1e6; // in a millisecond
const CPUS = 4;
const id = (n: number) => n.toString(16).padStart(12, "0").padEnd(64, "a");
const start = Date.UTC(2026, 11, 31);

type Box = { cpu?: number; memory?: number; limit?: number; state?: string; status?: number; since?: number };
// A Docker of `boxes`, each using `cpu` percent of one CPU. `takes`: how long
// it is about one's stats. `old`: one from before `one-shot`, which gives the
// reading before too.
function docker(boxes: Box[], { takes = 0, old = false }: { takes?: number; old?: boolean } = {}) {
  const asked: number[] = [];
  let [going, most] = [0, 0];
  const counts = (box: Box, at: number) => ({
    cpu_usage: { total_usage: ((box.cpu ?? 0) / 100) * (at - (box.since ?? 0)) * NS },
    system_cpu_usage: at * NS * CPUS,
    online_cpus: CPUS,
  });
  const host: ContainerHost = {
    key: "box",
    get: async (path) => {
      if (path === "/containers/json") return { status: 200, text: JSON.stringify(boxes.map((b, i) => ({ Id: id(i), State: b.state ?? "running" }))) };
      const n = boxes.findIndex((_, i) => path === `/containers/${id(i)}/stats?stream=false&one-shot=true`);
      asked.push(n);
      most = Math.max(most, ++going);
      if (takes) await new Promise((r) => setTimeout(r, takes));
      going--;
      const box = boxes[n];
      if (box.status) return { status: box.status, text: "<html>Forbidden</html>" };
      const now = Date.now();
      return { status: 200, text: JSON.stringify({ cpu_stats: counts(box, now), precpu_stats: old ? counts(box, now - 1000) : { cpu_usage: { total_usage: 0 } }, memory_stats: { usage: (box.memory ?? 1) * 2, limit: box.limit, stats: { inactive_file: box.memory ?? 1 } } }) };
    },
  };
  return { host, asked, most: () => most, take: () => asked.splice(0) };
}
const TOP: Wanted = { all: false, shown: new Set() };
const whole = async (host: ContainerHost, wanted = TOP) => {
  const reading = readContainerFigures(host, wanted);
  reading.catch(() => {});
  await vi.advanceTimersByTimeAsync(FIGURES_BUDGET_MS);
  return reading;
};
const read = async (host: ContainerHost, wanted = TOP) => (await whole(host, wanted)).figures;

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  forgetContainerFigures();
});
afterEach(() => vi.useRealTimers());

describe("mapContainerStats", () => {
  // As Docker 29 answers for a container of 96.5 MiB with a limit.
  it("reads Docker's answer as `docker stats` does", () => {
    const answer = {
      cpu_stats: { cpu_usage: { total_usage: 1_708_854_000, usage_in_kernelmode: 20_107_000 }, system_cpu_usage: 38_273_687_980_000_000, online_cpus: 20, throttling_data: { periods: 0 } },
      precpu_stats: { cpu_usage: { total_usage: 1_208_106_000 }, system_cpu_usage: 38_273_668_000_000_000, online_cpus: 20 },
      memory_stats: { usage: 101_154_816, stats: { anon: 100_200_448, inactive_file: 20_480 }, limit: 268_435_456 },
    };
    expect(mapContainerStats(answer)).toEqual({ now: { cpu: 1_708_854_000, system: 38_273_687_980_000_000 }, before: { cpu: 1_208_106_000, system: 38_273_668_000_000_000 }, cpus: 20, memory: 101_134_336, limit: 268_435_456 });
  });

  it("reads the older cgroups, where the CPUs are a list and the files go by another name", () => {
    const answer = {
      cpu_stats: { cpu_usage: { total_usage: 100_215_355, percpu_usage: [8_646_879, 24_472_255, 36_438_778, 30_657_443] }, system_cpu_usage: 739_306_590_000_000 },
      precpu_stats: { cpu_usage: { total_usage: 0 } },
      memory_stats: { usage: 6_537_216, max_usage: 6_651_904, stats: { total_inactive_file: 37_216, inactive_file: 1 }, limit: 67_108_864 },
    };
    expect(mapContainerStats(answer)).toEqual({ now: { cpu: 100_215_355, system: 739_306_590_000_000 }, before: null, cpus: 4, memory: 6_500_000, limit: 67_108_864 });
  });

  it("says nothing of what Docker didn't", () => {
    expect(mapContainerStats({ cpu_stats: {}, memory_stats: {} })).toEqual({ now: null, before: null, cpus: 0, memory: null, limit: 0 });
    for (const odd of [null, [], "x", { message: "No such container" }]) expect(mapContainerStats(odd)).toBeNull();
  });
});

describe("readContainerFigures", () => {
  it("takes two readings a second apart on opening, and one at each refresh, over the time between", async () => {
    const boxes: Box[] = [{ cpu: 150, memory: 7 }, { cpu: 0 }];
    const { host, take } = docker(boxes);
    expect(await read(host)).toEqual({ [id(0)]: { cpu: 150, memory: 7 }, [id(1)]: { cpu: 0, memory: 1 } });
    expect(take()).toEqual([0, 1, 0, 1]);
    // At 150 until now, and at 50 for the ten seconds to the next.
    boxes[0] = { cpu: 50, memory: 8, since: Date.now() - (Date.now() * 150) / 50 };
    await vi.advanceTimersByTimeAsync(10_000);
    const [first] = Object.values(await read(host));
    expect(first.cpu).toBeGreaterThan(50);
    expect(first.cpu).toBeLessThan(90);
    expect(first.memory).toBe(8);
    expect(take()).toEqual([0, 1]);
  });

  it("asks once where Docker gives the reading before too, as one older than 20.10 does", async () => {
    const { host, asked } = docker([{ cpu: 25 }], { old: true });
    expect(await read(host)).toEqual({ [id(0)]: { cpu: 25, memory: 1 } });
    expect(asked).toEqual([0]);
  });

  it("starts over with a container that was started again", async () => {
    const boxes: Box[] = [{ cpu: 40 }];
    const { host, take } = docker(boxes);
    await read(host);
    await vi.advanceTimersByTimeAsync(10_000);
    take();
    boxes[0] = { cpu: 40, since: Date.now() - 500 };
    expect((await read(host))[id(0)].cpu).toBe(40);
    expect(take()).toEqual([0, 0]);
  });

  it("asks only of those running, four at once, and not again for a second page", async () => {
    const { host, take, most } = docker([...Array.from({ length: 12 }, () => ({ cpu: 1 })), { state: "exited" }, { state: "paused" }], { takes: 10 });
    const reading = async () => {
      const got = readContainerFigures(host, TOP);
      await vi.advanceTimersByTimeAsync(1_200);
      return (await got).figures;
    };
    const first = await reading();
    expect(Object.keys(first)).toHaveLength(12);
    expect(new Set(take())).toEqual(new Set(Array.from({ length: 12 }, (_, i) => i)));
    expect(most()).toBe(4);
    // A page opened beside it gets what was read a moment ago.
    expect(await reading()).toEqual(first);
    expect(take()).toEqual([]);
  });

  it("reads the ten busiest of a large host and those on the screen, and the rest when it's asked to", async () => {
    const count = LARGE_HOST + 15;
    const { host, take } = docker(Array.from({ length: count }, (_, i) => ({ cpu: i })));
    // Nothing's known of it yet, so each is read, twice.
    expect(Object.keys(await read(host))).toHaveLength(count);
    expect(take()).toHaveLength(count * 2);
    await vi.advanceTimersByTimeAsync(15_000);
    const top = Array.from({ length: BUSIEST }, (_, i) => count - 1 - i);
    await read(host);
    expect(take()).toEqual(top);
    await vi.advanceTimersByTimeAsync(15_000);
    await read(host, wantedOf(new URLSearchParams({ shown: [id(3), id(4), id(count - 1)].map((x) => x.slice(0, 12)).join(",") })));
    expect(take()).toEqual([...top, 3, 4]);
    await vi.advanceTimersByTimeAsync(15_000);
    await read(host, wantedOf(new URLSearchParams({ all: "1" })));
    expect(take()).toHaveLength(count);
  });

  it("gives what it has within its time, and goes on from there the next time", async () => {
    // Two seconds each: what a Docker older than 20.10 takes.
    const { host, take } = docker(Array.from({ length: 16 }, () => ({ cpu: 5 })), { takes: 2000, old: true });
    const from = Date.now();
    const reading = readContainerFigures(host, TOP).then(({ figures }) => [Object.keys(figures).length, Date.now() - from]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await reading).toEqual([8, FIGURES_BUDGET_MS]);
    take();
    await read(host);
    // Those that weren't in time are first.
    expect(take().slice(0, 4).every((n) => n >= 8)).toBe(true);
  });

  it("gives none where a proxy refuses them, without asking for each", async () => {
    const { host, asked } = docker(Array.from({ length: 40 }, () => ({ status: 403 })));
    expect(await whole(host)).toEqual({ figures: {}, cpus: null, memory: null, none: "refused" });
    expect(asked.length).toBeLessThanOrEqual(4);
  });

  it("tells a refusal from an answer that doesn't come, and from nothing running", async () => {
    const { host: slow } = docker([{ cpu: 5 }, { cpu: 5 }], { takes: FIGURES_BUDGET_MS * 2 });
    expect((await whole({ ...slow, key: "slow" })).none).toBe("unanswered");
    const { host: idle } = docker([{ state: "exited" }]);
    expect((await whole({ ...idle, key: "idle" })).none).toBeUndefined();
    // One of them refused is only that one's.
    const { host: some } = docker([{ status: 403 }, { cpu: 5 }]);
    expect((await whole({ ...some, key: "some" })).none).toBeUndefined();
  });

  // #1445's try-out: 143% and 701 MiB were out of an unknown.
  it("says how many CPUs the host has, and how much memory where one may use all of it", async () => {
    const MIB = 1024 ** 2;
    const total = 65_753_572 * 1024;
    const of = async (key: string, limits: number[]) => {
      const { cpus, memory } = await whole({ ...docker(limits.map((limit) => ({ limit }))).host, key });
      return [cpus, memory];
    };
    expect(await of("open", [512 * MIB, total, 2048 * MIB])).toEqual([CPUS, total]);
    // Each held to a limit of its own: the largest isn't the host's.
    expect(await of("held", [512 * MIB, 2048 * MIB])).toEqual([CPUS, null]);
  });

  it("leaves out one that won't say, and gives the rest", async () => {
    const { host } = docker([{ status: 500 }, { status: 404 }, { cpu: 3 }]);
    expect(await read(host)).toEqual({ [id(2)]: { cpu: 3, memory: 1 } });
  });

  it("fails where the containers themselves can't be read", async () => {
    const answer = (status: number, text: string) => readContainerFigures({ key: "off", get: async () => ({ status, text }) }, TOP);
    await expect(answer(403, "Forbidden")).rejects.toThrow();
    await expect(answer(200, "{}")).rejects.toThrow();
  });

  it("puts nothing but an id in a request, whatever the list says", async () => {
    const paths: string[] = [];
    const get: ContainerHost["get"] = async (path) => {
      paths.push(path);
      return { status: 200, text: JSON.stringify([{ Id: "x/../../info?", State: "running" }, { State: "running" }, null]) };
    };
    expect(await read({ key: "odd", get })).toEqual({});
    expect(paths).toEqual(["/containers/json"]);
    expect(wantedOf(new URLSearchParams({ shown: "../info,ABCDEF012345,abcdef012345" }))).toEqual({ all: false, shown: new Set(["abcdef012345"]) });
  });
});
