import { afterEach, describe, expect, it, vi } from "vitest";
import { useScratchConfig, adminSession, request } from "@/lib/testing/routes";
import { pushReadings, recordPush, resetPushState } from "./push";
import { pushWords } from "./status";

const MIN = 60_000;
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
  const plain = (s: string) => s.replace(/\u00a0/g, " ");
  const now = at("2026-12-23T09:00:00Z");
  it("says the time today, the day in the week ahead, and the date before", () => {
    expect(plain(pushWords({ last: at("2026-12-23T02:00:00Z"), due: at("2026-12-24T02:00:00Z") }, now, "UTC"))).toBe("Last ping 2:00 AM, next due Thursday 2:00 AM");
    expect(plain(pushWords({ last: at("2026-12-20T02:00:00Z"), due: at("2026-12-21T02:00:00Z") }, now, "UTC", "24h"))).toBe("Last ping Dec 20 02:00, was due Dec 21 02:00");
  });
});
