import { describe, expect, it } from "vitest";
import { gatherAt, stepTogether } from "./moveTogether";

// Several cards moved as one (#830).
const list = [..."abcdef"];
const move = (members: string) => (x: string) => members.includes(x);

describe("stepTogether", () => {
  it("passes the next card that isn't one of them, keeping their order", () => {
    expect(stepTogether(list, move("bc"), 1).join("")).toBe("adbcef");
    expect(stepTogether(list, move("bc"), -1).join("")).toBe("bcadef");
  });
  it("brings ones apart together at the end they move toward", () => {
    expect(stepTogether(list, move("be"), 1).join("")).toBe("acdfbe");
    expect(stepTogether(list, move("be"), -1).join("")).toBe("beacdf");
  });
  it("stops at the ends", () => {
    expect(stepTogether(list, move("ab"), -1)).toEqual(list);
    expect(stepTogether(list, move("ef"), 1)).toEqual(list);
    expect(stepTogether(list, move("abcdef"), 1)).toEqual(list);
  });
});

describe("gatherAt", () => {
  it("lands them all where the one held was dropped", () => {
    expect(gatherAt(list, move("ae"), 4, 2).join("")).toBe("baecdf");
    expect(gatherAt(list, move("ab"), 0, 5).join("")).toBe("cdefab");
  });
});
