import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// Each person's own notifications (#635): their feed and the apps they
// follow, while an admin has members' notifications on.
let route: typeof import("./route");
let updateSettings: typeof import("@/lib/config").updateSettings;
let addToFeeds: typeof import("@/lib/member-notifications").addToFeeds;
let sam: string;
let admin: string;

const CONFIG = `
apps:
  - { id: plex, name: Plex, url: "https://plex.test" }
  - { id: nas, name: NAS, url: "https://nas.test", private: true, audience: { users: [kai] } }
`;

beforeAll(async () => {
  await useScratchConfig(CONFIG);
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  ({ updateSettings } = await import("@/lib/config"));
  ({ addToFeeds } = await import("@/lib/member-notifications"));
  admin = await adminSession();
  sam = await memberSession("sam");
});

const call = (method: "GET" | "PATCH", session?: string, body?: unknown) =>
  route[method](request("/api/account/notifications", { method, session, body }));

describe("/api/account/notifications", () => {
  it("isn't there until an admin turns members' notifications on", async () => {
    expect((await call("GET", sam)).status).toBe(404);
    expect((await call("PATCH", sam, { apps: ["plex"] })).status).toBe(404);
    await updateSettings({ alerts: { members: { enabled: true } } });
    expect((await call("GET", sam)).status).toBe(200);
  });

  it("is for the signed-in only", async () => {
    expect((await call("GET")).status).toBe(401);
  });

  it("follows only apps the account can see", async () => {
    const res = await call("PATCH", sam, { apps: ["plex", "nas", "nope"], announcements: false });
    expect(await res.json()).toMatchObject({ apps: ["plex"], announcements: false, unread: 0, feed: [] });
    // The admin's are the admin's.
    expect(await (await call("GET", admin)).json()).toMatchObject({ apps: [], announcements: true });
  });

  it("counts what's new, marks it read, and clears it", async () => {
    const at = Date.now() - 1000;
    await addToFeeds(new Map([["sam", [{ id: "a", at, kind: "down", title: "Plex is down", detail: "Connection refused", app: "plex" }]]]));
    // Why in words, as an entry from before 3.10 has it in full (#1183).
    expect(await (await call("GET", sam)).json()).toMatchObject({ unread: 1, feed: [{ id: "a", title: "Plex is down", detail: "Unreachable" }] });
    expect(await (await call("PATCH", sam, { read: true })).json()).toMatchObject({ unread: 0, feed: [{ id: "a" }] });
    expect(await (await call("PATCH", sam, { clear: true })).json()).toMatchObject({ unread: 0, feed: [] });
  });

  it("refuses what isn't a change to them", async () => {
    expect((await call("PATCH", sam, { apps: "plex" })).status).toBe(400);
    expect((await call("PATCH", sam, "nope")).status).toBe(400);
  });

  it("offers email only once an admin picks a channel for it", async () => {
    const body = await (await call("GET", sam)).json();
    expect(body).toMatchObject({ emailOffered: false, email: { address: "", confirmed: false, on: false, pending: false } });
    const res = await call("PATCH", sam, { email: { address: "sam@example.com" } });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/isn't offered/);
  });

  it("won't turn email on before the address is confirmed, or take a code never asked for", async () => {
    expect((await call("PATCH", sam, { emailOn: true })).status).toBe(400);
    const res = await call("PATCH", sam, { code: "123456" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Ask for a code first/);
  });

  it("keeps the quiet hours it's given", async () => {
    const quiet = { enabled: true, start: "23:00", end: "06:30" };
    expect(await (await call("PATCH", sam, { quiet })).json()).toMatchObject({ quiet });
    expect((await call("PATCH", sam, { quiet: { ...quiet, start: "25:00" } })).status).toBe(400);
  });
});
