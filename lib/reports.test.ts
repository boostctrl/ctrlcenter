import { describe, expect, it } from "vitest";
import { inNewYork, missing } from "../scripts/reports.mjs";

const said = (at: string, body: string, login = "boostctrl") => ({ created_at: at, body, user: { login } });
const names = (comments: ReturnType<typeof said>[], now: string, releases: object[] = []) =>
  missing(comments, releases, Date.parse(now)).map((g) => `${g.name} ${g.day}${g.fresh ? " new" : ""}`);

// A scheduled run that ended without its report on the tracker (#1277).
describe("the runs' reports", () => {
  it("reads New York's hours in winter and summer", () => {
    expect(new Date(inNewYork("2026-12-19", 23)).toISOString()).toBe("2026-12-20T04:00:00.000Z");
    expect(new Date(inNewYork("2027-07-03", 6)).toISOString()).toBe("2027-07-03T10:00:00.000Z");
  });

  const saturday = said("2026-12-19T08:07:09Z", "## Daily run, December 19, 2026\n\n…");

  it("names December 19's security pass once it's due, and as new for three hours", () => {
    expect(names([saturday], "2026-12-20T03:45:00Z")).toEqual([]);
    expect(names([saturday], "2026-12-20T04:45:00Z")).toEqual(["Security pass 2026-12-19 new"]);
    expect(names([saturday], "2026-12-20T08:45:00Z")).toEqual(["Security pass 2026-12-19"]);
    expect(names([saturday, said("2026-12-20T01:10:00Z", "Security pass, December 19\n")], "2026-12-20T04:45:00Z")).toEqual([]);
  });

  it("goes by our own report of that night, not an earlier one's or what someone else wrote", () => {
    const friday = said("2026-12-18T06:46:57Z", "## Daily run, December 18, 2026");
    expect(names([friday], "2026-12-19T11:30:00Z")).toEqual(["Daily run 2026-12-19 new"]);
    expect(names([friday, said("2026-12-19T08:00:00Z", "Daily run, December 19", "someone")], "2026-12-19T11:30:00Z")).toEqual(["Daily run 2026-12-19 new"]);
    expect(names([friday, saturday], "2026-12-19T11:30:00Z")).toEqual([]);
  });

  it("gives Friday's run until 10, for its persona audit (#1281)", () => {
    const thursday = said("2026-12-31T07:00:00Z", "## Daily run, December 31, 2026");
    expect(names([thursday], "2027-01-01T14:30:00Z")).toEqual([]);
    expect(names([thursday], "2027-01-01T15:30:00Z")).toEqual(["Daily run 2027-01-01 new"]);
  });

  it("waits for Wednesday's planning run until 6 in the evening (#1278)", () => {
    const night = said("2026-12-30T07:00:00Z", "## Daily run, December 30, 2026");
    expect(names([night], "2026-12-30T22:30:00Z")).toEqual([]);
    expect(names([night], "2026-12-30T23:30:00Z")).toEqual(["Planning run 2026-12-30 new"]);
    expect(names([night, said("2026-12-30T20:00:00Z", "## Planning run, December 30, 2026")], "2026-12-30T23:30:00Z")).toEqual([]);
  });

  it("gives Sunday's run until 10, and waits for a release run only where one is planned", () => {
    const pass = said("2026-12-20T01:10:00Z", "Security pass, December 19");
    expect(names([saturday, pass], "2026-12-20T14:30:00Z")).toEqual([]);
    const sunday = said("2026-12-20T13:54:49Z", "## Daily run, December 20, 2026 (Sunday: 3.8.0 ready)");
    const final = { day: "2026-12-20", byHand: false };
    expect(names([saturday, pass, sunday], "2026-12-20T17:30:00Z", [final])).toEqual(["Release run 2026-12-20 new"]);
    expect(names([saturday, pass, sunday], "2026-12-20T17:30:00Z", [{ ...final, byHand: true }])).toEqual([]);
    expect(names([saturday, pass, sunday, said("2026-12-20T15:48:10Z", "## Release run, December 20, 2026")], "2026-12-20T17:30:00Z", [final])).toEqual([]);
  });
});
