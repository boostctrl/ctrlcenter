import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScratchConfig, adminSession, request } from "@/lib/testing/routes";
import { firstCallDue, pushReadings, recordPush, resetPushState } from "./push";
import { pushWords } from "./status";

const MIN = 60_000;
// The server has been on throughout.
beforeEach(() => resetPushState(0));
afterEach(() => resetPushState());

// A push check's last ping and when the next is due, for the admin (#1192).
describe("pushReadings", () => {
  it("has each checked push app that's been pinged, by its own interval or the site's", () => {
    recordPush("backup", 1000);
    recordPush("sync", 2000);
    recordPush("off", 3000);
    const app = (id: string, over = {}) => ({ id, monitor: true, checkType: "push", ...over });
    expect(pushReadings([app("backup", { interval: 1440 }), app("sync"), app("off", { monitor: false }), app("new"), app("web", { checkType: "http" })], 5)).toEqual({
      backup: { last: 1000, due: 1000 + 1440 * MIN },
      sync: { last: 2000, due: 2000 + 5 * MIN },
    });
  });

  it("says by when one nothing has pinged is to be, once it's been checked", () => {
    const daily = { id: "new", monitor: true, checkType: "push", interval: 1440 };
    expect(pushReadings([daily], 5)).toEqual({});
    const now = Date.now();
    expect(firstCallDue("new", 1440, now)).toBe(now + 1441 * MIN);
    expect(pushReadings([daily], 5)).toEqual({ new: { last: null, due: now + 1441 * MIN } });
    // An hour at least, however often it runs.
    expect(firstCallDue("often", 5, now)).toBe(now + 60 * MIN);
  });

  it("gives one that waited through a start the hour from there, unless it's down already", () => {
    const now = Date.now();
    const often = { id: "often", monitor: true, checkType: "push", interval: 5 };
    firstCallDue("often", 5, now - 120 * MIN);
    // Off when its hour ran out, and on again just now.
    resetPushState(now);
    firstCallDue("often", 5, now - 120 * MIN);
    expect(pushReadings([often], 5).often.due).toBe(now + 60 * MIN);
    expect(pushReadings([often], 5, (id) => id === "often").often.due).toBe(now - 60 * MIN);
  });

  it("goes to an admin alone", async () => {
    await useScratchConfig("apps:\n  - { id: backup, name: Backup, url: 'http://nas', monitor: true, checkType: push, interval: 60 }\n");
    vi.stubEnv("ADMIN_PASSWORD", "pw");
    const { GET } = await import("@/app/api/apps/pushes/route");
    recordPush("backup", 1000);
    expect((await GET(request("/api/apps/pushes"))).status).toBe(401);
    const res = await GET(request("/api/apps/pushes", { session: await adminSession() }));
    expect(await res.json()).toEqual({ backup: { last: 1000, due: 1000 + 60 * MIN } });
  });
});

describe("pushWords", () => {
  const at = (s: string) => Date.parse(s);
  const plain = (w: ReturnType<typeof pushWords>) => [w.last, w.next, w.late].map((x) => (typeof x === "string" ? x.replace(/\u00a0/g, " ") : x));
  const now = at("2026-12-23T09:00:00Z");
  it("says the time today, the day in the week ahead, and the date before", () => {
    expect(plain(pushWords({ last: at("2026-12-23T02:00:00Z"), due: at("2026-12-24T02:00:00Z") }, now, "UTC"))).toEqual(["Last ping 2:00 AM", "Next due Thursday, 2:00 AM", false]);
    expect(plain(pushWords({ last: at("2026-12-20T02:00:00Z"), due: at("2026-12-21T02:00:00Z") }, now, "UTC", "24h"))).toEqual(["Last ping Dec 20, 02:00", "Was due Dec 21, 02:00, with a minute’s grace", true]);
  });
  it("says when one never pinged counts as down, and leaves why to its state from then on", () => {
    expect(plain(pushWords({ last: null, due: at("2026-12-23T10:30:00Z") }, now, "UTC"))).toEqual(["No ping yet", "Counts as down after 10:30 AM", false]);
    expect(plain(pushWords({ last: null, due: at("2026-12-23T08:30:00Z") }, now, "UTC"))).toEqual([null, "Was due by 8:30 AM, with a minute’s grace", true]);
  });
});
