import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { announceToMembers, currentNotices, noticeFeeds } from "./member-announcements";
import { readMemberNotifications, resetMemberNotificationsCache, updateMemberNotifications } from "./member-notifications";
import { alertStateSaved, resetAlertState } from "./alert-state";
import { authSchema } from "./schema/auth";
import type { FollowedApp } from "./member-alerts";
import { settingsSchema, type StatusAnnouncement } from "./schema";

// Maintenance and announcements, for the people who want them (#635).
const NOW = Date.UTC(2026, 11, 5, 12);
const HOUR = 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();
const notice = (over: Partial<StatusAnnouncement>): StatusAnnouncement => ({
  id: "n1",
  title: "",
  body: "",
  kind: "info",
  startsAt: "",
  endsAt: "",
  apps: [],
  ...over,
});
const off = { enabled: false, message: "", tone: "accent" as const, dismissible: true };
const plex: FollowedApp = { id: "plex", name: "Plex", private: false };
const nas: FollowedApp = { id: "nas", name: "NAS", private: true, audience: { users: ["sam"] } };
const sam = { id: "sam", account: { id: "sam", groups: [] }, isAdmin: false };
const kai = { id: "kai", account: { id: "kai", groups: [] }, isAdmin: false };

describe("currentNotices", () => {
  it("is each status announcement that has begun, and the banner while it's on", () => {
    const list = [
      notice({ id: "m", kind: "maintenance", title: "Upgrading Plex", apps: ["plex"], startsAt: iso(NOW - HOUR), endsAt: iso(NOW + HOUR) }),
      notice({ id: "later", kind: "maintenance", startsAt: iso(NOW + HOUR) }),
      notice({ id: "over", kind: "incident", endsAt: iso(NOW - HOUR) }),
      notice({ id: "i", kind: "incident", body: "The internet is slow" }),
    ];
    const got = currentNotices(list, { ...off, enabled: true, message: "  Movie night at 8  " }, NOW);
    expect(got).toEqual([
      { key: "status:m", kind: "maintenance", title: "Maintenance: Upgrading Plex", until: NOW + HOUR, apps: ["plex"] },
      { key: "status:i", kind: "announcement", title: "Incident", detail: "The internet is slow", apps: [] },
      { key: expect.stringMatching(/^banner:[0-9a-f]{16}$/), kind: "announcement", title: "Movie night at 8", apps: [] },
    ]);
  });

  it("gives the banner a new key when its words change, and none while it's off", () => {
    const a = currentNotices([], { ...off, enabled: true, message: "One" }, NOW)[0].key;
    const b = currentNotices([], { ...off, enabled: true, message: "Two" }, NOW)[0].key;
    expect(a).not.toBe(b);
    expect(currentNotices([], { ...off, message: "One" }, NOW)).toEqual([]);
  });
});

describe("noticeFeeds", () => {
  const maint = { key: "status:m", kind: "maintenance" as const, title: "Maintenance", apps: ["nas"] };
  const everyone = { key: "status:e", kind: "maintenance" as const, title: "Maintenance", apps: [] };
  const news = { key: "status:i", kind: "announcement" as const, title: "Notice: hello", apps: ["plex"] };

  it("tells of maintenance on an app they follow and can see, whatever their switch", () => {
    const choices = new Map([
      ["sam", { apps: ["nas"], announcements: false }],
      ["kai", { apps: ["nas"], announcements: false }],
    ]);
    const feeds = noticeFeeds([maint], [plex, nas], [sam, kai], choices, NOW);
    expect([...feeds.keys()]).toEqual(["sam"]);
    expect(feeds.get("sam")?.[0]).toMatchObject({ kind: "maintenance", app: "nas" });
  });

  it("tells the rest only to those who want maintenance and announcements", () => {
    const choices = new Map([
      ["sam", { apps: [], announcements: true }],
      ["kai", { apps: [], announcements: false }],
    ]);
    const feeds = noticeFeeds([maint, everyone, news], [plex, nas], [sam, kai], choices, NOW);
    expect([...feeds.keys()]).toEqual(["sam"]);
    // Not maintenance on an app they don't follow.
    expect(feeds.get("sam")?.map((e) => e.title)).toEqual(["Maintenance", "Notice: hello"]);
  });
});

describe("announceToMembers", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-announce-"));
    vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
    resetAlertState();
    resetMemberNotificationsCache();
  });
  afterEach(async () => {
    await alertStateSaved();
    resetAlertState();
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("tells each one once, and again only once it's over and up anew", async () => {
    const auth = authSchema.parse({ users: [{ id: "sam" }] });
    await updateMemberNotifications("sam", (n) => ({ ...n, announcements: true }));
    const site = settingsSchema.parse({ alerts: { members: { enabled: true } } });
    const on = { ...site, statusAnnouncements: [], announcement: { ...off, enabled: true, message: "Hello" } };
    await announceToMembers(on, [], auth, NOW);
    await announceToMembers(on, [], auth, NOW + 60_000);
    expect((await readMemberNotifications("sam")).feed.map((e) => e.title)).toEqual(["Hello"]);
    await announceToMembers({ ...on, announcement: off }, [], auth, NOW + 120_000);
    await announceToMembers(on, [], auth, NOW + 180_000);
    expect((await readMemberNotifications("sam")).feed.map((e) => e.title)).toEqual(["Hello", "Hello"]);
  });
});
