import { describe, it, expect } from "vitest";
import { DRIFT, driftAt, isNight } from "./kiosk";

// A kiosk's ways (#548).
describe("kiosk", () => {
  it("dims from ten at night to seven in the morning", () => {
    expect([21, 22, 23, 0, 6, 7, 12].map(isNight)).toEqual([false, true, true, true, true, false, false]);
  });

  it("drifts round a small square and back, a few pixels at most", () => {
    expect(driftAt(0)).toEqual([0, 0]);
    expect(driftAt(DRIFT.length)).toEqual([0, 0]);
    for (let i = 0; i < DRIFT.length; i++) for (const d of driftAt(i)) expect(Math.abs(d)).toBeLessThanOrEqual(6);
  });
});
