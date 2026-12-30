import { describe, expect, it } from "vitest";
import { Busy, turns } from "./turns";

// Work that ends when it's told to, and says when it began.
function work() {
  const began: string[] = [];
  const ends = new Map<string, () => void>();
  const run = (name: string) => () => new Promise<string>((end) => (began.push(name), ends.set(name, () => end(name))));
  const finish = async (name: string) => (ends.get(name)!(), await new Promise((go) => setTimeout(go)));
  return { began, run, finish };
}

describe("turns", () => {
  it("runs so many at once, the rest in the order they came", async () => {
    const { began, run, finish } = work();
    const inTurn = turns("test-order", 2);
    const all = ["a", "b", "c", "d"].map((n) => inTurn(run(n)));
    expect(began).toEqual(["a", "b"]);
    await finish("b");
    expect(began).toEqual(["a", "b", "c"]);
    await finish("a");
    for (const n of ["c", "d"]) await finish(n);
    expect(await Promise.all(all)).toEqual(["a", "b", "c", "d"]);
  });

  it("gives each no more than its share, and the others the places it can't have", async () => {
    const { began, run, finish } = work();
    const inTurn = turns("test-share", 4, { each: 2 });
    const all = [1, 2, 3, 4, 5].map((n) => inTurn(run(`one-${n}`), "one"));
    expect(began).toEqual(["one-1", "one-2"]);
    all.push(...[1, 2, 3].map((n) => inTurn(run(`two-${n}`), "two")));
    expect(began.slice(2)).toEqual(["two-1", "two-2"]);
    await finish("two-1");
    expect(began.slice(4)).toEqual(["two-3"]);
    await finish("one-2");
    expect(began.slice(5)).toEqual(["one-3"]);
    for (const n of ["one-1", "one-3", "one-4", "one-5", "two-2", "two-3"]) await finish(n);
    expect(await Promise.all(all)).toHaveLength(8);
  });

  it("frees a place when the work fails, and turns away one more than may wait", async () => {
    const inTurn = turns("test-line", 1, { line: 1 });
    const fails = inTurn(async () => Promise.reject(new Error("no")));
    const waits = inTurn(async () => "yes");
    await expect(inTurn(async () => "late")).rejects.toBeInstanceOf(Busy);
    await expect(fails).rejects.toThrow("no");
    expect(await waits).toBe("yes");
    expect(await inTurn(async () => "after")).toBe("after");
  });
});
