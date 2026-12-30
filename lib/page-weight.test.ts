import { describe, it, expect } from "vitest";
import baseline from "../scripts/page-weight.json";
import { describeWeight, outgrown } from "../scripts/page-weight.mjs";

const KB = 1024;
const HOME = { page: 30 * KB, script: 500 * KB, style: 60 * KB, data: 5 * KB };

// #1440: the smoke run weighs these pages as a signed-out phone, and fails on
// what outgrown() finds.
describe("the page-weight budget", () => {
  it("lets a page weigh what it did, and up to a tenth more", () => {
    expect(outgrown({ "/": HOME }, { "/": HOME })).toEqual([]);
    expect(outgrown({ "/": { ...HOME, script: 549 * KB } }, { "/": HOME })).toEqual([]);
  });

  it("names the page that outgrew its baseline, and the kind that did it", () => {
    expect(outgrown({ "/": { ...HOME, script: 570 * KB } }, { "/": HOME })).toEqual([
      "/ takes 665 KB, where it took 595 KB (12% more)",
      "/: its script takes 570 KB, where it took 500 KB (14% more)",
    ]);
  });

  it("names a kind that grew on a page that as a whole didn't", () => {
    expect(outgrown({ "/": { ...HOME, style: 80 * KB } }, { "/": HOME })).toEqual(["/: its style takes 80 KB, where it took 60 KB (33% more)"]);
    expect(outgrown({ "/": { ...HOME, image: 20 * KB } }, { "/": HOME })).toEqual(["/: its image takes 20 KB, where it took 0 KB"]);
  });

  it("gives a small kind a few KB rather than a tenth", () => {
    expect(outgrown({ "/": { ...HOME, data: 12 * KB } }, { "/": HOME })).toEqual([]);
    expect(outgrown({ "/": { ...HOME, data: 14 * KB } }, { "/": HOME })).toHaveLength(1);
  });

  it("fails on a page that wasn't weighed, or can't have been counted", () => {
    expect(outgrown({}, { "/": HOME })).toEqual(["/ wasn't weighed"]);
    expect(outgrown({ "/": { page: 30 * KB } }, { "/": HOME })).toHaveLength(1);
  });

  it("says a page's weight by kind, in one order", () => {
    expect(describeWeight({ data: 5 * KB, script: 100 * KB, page: 20 * KB })).toBe("125 KB (page 20, script 100, data 5)");
  });

  it("has a baseline for the pages people open most", () => {
    expect(Object.keys(baseline)).toEqual(["/", "/status", "/weather"]);
    for (const kinds of Object.values(baseline)) expect(kinds.script).toBeGreaterThan(0);
  });
});
