import { afterEach, describe, expect, it } from "vitest";
import { forgetRestarts, keepRestarting, wereRestarting } from "./restarts";

afterEach(forgetRestarts);

// What Docker 29 lists of one container, second by second from its start, with
// how long it runs before it stops by itself. Its waits are 0.1 seconds, twice
// as long each time up to a minute, and 0.1 again after a run of ten seconds.
function loop(runs: number, until: number): (at: number) => { State: string; Status: string } {
  const spans: { from: number; to: number; up: boolean }[] = [];
  let wait = 0.1;
  for (let t = 0; t <= until; ) {
    spans.push({ from: t, to: t + runs, up: true });
    wait = runs >= 10 ? 0.1 : Math.min(60, wait);
    spans.push({ from: t + runs, to: t + runs + wait, up: false });
    t += runs + wait;
    wait *= 2;
  }
  const said = (s: number) => (s < 1 ? "Less than a second" : Math.floor(s) === 1 ? "1 second" : s < 60 ? `${Math.floor(s)} seconds` : s < 120 ? "About a minute" : `${Math.floor(s / 60)} minutes`);
  return (at) => {
    const s = spans.findLast((x) => x.from <= at)!;
    return s.up ? { State: "running", Status: `Up ${said(at - s.from)}` } : { State: "restarting", Status: `Restarting (1) ${said(at - s.from)} ago` };
  };
}

// The seconds, of those it's read at, at which it's said to keep restarting.
function saidAt(read: (at: number) => { State: string; Status: string }, times: number[], id: (at: number) => string = () => "a"): number[] {
  return times.filter((at) => keepRestarting("box", [{ Id: id(at), ...read(at) }], at * 1000).size > 0);
}
const every = (step: number, to: number, from = 0) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe("a container that keeps restarting", () => {
  it("is found within minutes when it stops as soon as it starts, and stays found while it goes on", () => {
    // With its page open, and once a minute with nobody looking.
    for (const step of [15, 60]) {
      const times = every(step, 1_800);
      const said = saidAt(loop(0.3, 1_800), times);
      expect(said[0]).toBeLessThanOrEqual(120);
      expect(said).toEqual(times.filter((t) => t >= said[0]));
      forgetRestarts();
    }
  });

  it("is found by its being started again and again, where it runs for a while first", () => {
    for (const [runs, step, by] of [
      [13, 15, 90],
      [13, 60, 240],
      [45, 60, 300],
      [170, 60, 600],
    ]) {
      const times = every(step, 3_600);
      const said = saidAt(loop(runs, 3_600), times);
      expect(said[0], `${runs} s, read each ${step} s`).toBeLessThanOrEqual(by);
      expect(said, `${runs} s, read each ${step} s`).toEqual(times.filter((t) => t >= said[0]));
      forgetRestarts();
    }
  });

  it("isn't one restarted once, by hand, by an update or with the computer", () => {
    const up = (since: number) => (at: number) => loop(1e9, 1)(at - since);
    // By hand, and then a second time some minutes on.
    expect(saidAt((at) => up(at < 300 ? -86_400 : at < 700 ? 300 : 700)(at), every(15, 1_800))).toEqual([]);
    // An update makes it another container.
    expect(saidAt((at) => up(at < 300 ? -86_400 : 300)(at), every(15, 1_800), (at) => (at < 300 ? "a" : "b"))).toEqual([]);
    // It fell over once: Docker had it running again a moment later.
    expect(saidAt((at) => (at === 300 ? { State: "restarting", Status: "Restarting (137) Less than a second ago" } : up(at < 300 ? -86_400 : 300)(at)), every(15, 1_800))).toEqual([]);
  });

  it("isn't a job that's started now and then, stopped between its runs", () => {
    const job = (at: number) => (at % 60 < 20 ? { State: "running", Status: `Up ${at % 60} seconds` } : { State: "exited", Status: "Exited (0) 20 seconds ago" });
    expect(saidAt(job, every(15, 3_600))).toEqual([]);
  });

  it("is over once it stays up, or is stopped", () => {
    const bad = loop(0.3, 600);
    const fixed = (at: number) => (at < 600 ? bad(at) : loop(1e9, 1)(at - 600));
    expect(saidAt(fixed, every(15, 900)).at(-1)).toBe(600);
    forgetRestarts();
    const slow = loop(30, 600);
    const steady = (at: number) => (at < 600 ? slow(at) : loop(1e9, 1)(at - 600));
    expect(saidAt(steady, every(15, 1_800)).at(-1)).toBeLessThanOrEqual(740);
    forgetRestarts();
    const stopped = (at: number) => (at < 600 ? bad(at) : { State: "exited", Status: "Exited (1) 5 seconds ago" });
    expect(saidAt(stopped, every(15, 900)).at(-1)).toBe(585);
  });

  it("is each host's own, and remembered as of the last list", () => {
    const list = (status: string) => [{ Id: "a", State: "restarting", Status: status }];
    expect([...keepRestarting("one", list("Restarting (1) 12 seconds ago"), 0)]).toEqual(["a"]);
    expect(keepRestarting("two", list("Restarting (1) 2 seconds ago"), 0).size).toBe(0);
    expect([wereRestarting("one"), wereRestarting("two"), wereRestarting("three")]).toEqual([true, false, false]);
    expect(keepRestarting("one", [], 1_000).size).toBe(0);
    expect(wereRestarting("one")).toBe(false);
  });

  it("holds no more than a home has, whatever a service says", () => {
    const list = Array.from({ length: 1_500 }, (_, i) => ({ Id: `c${i}`, State: "restarting", Status: "Restarting (1) 12 seconds ago" }));
    expect(keepRestarting("one", list, 0).size).toBe(1_000);
    for (let i = 0; i < 250; i++) keepRestarting(`host${i}`, list.slice(0, 1), 1);
    expect([wereRestarting("one"), wereRestarting("host49"), wereRestarting("host50"), wereRestarting("host249")]).toEqual([false, false, true, true]);
  });

  it("makes nothing of a list it can't read", () => {
    for (const list of [null, {}, [null], [{ Id: 1, State: "restarting", Status: "Restarting (1) 40 seconds ago" }], [{ Id: "a", State: "restarting" }], [{ Id: "a", State: "restarting", Status: "" }]])
      expect(keepRestarting("box", list, 0).size).toBe(0);
    expect(keepRestarting("box", [{ Id: "a", State: "restarting", Status: "Restarting (0) About a minute ago" }], 0).size).toBe(1);
  });
});
