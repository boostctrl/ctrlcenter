import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import {
  FEED_MAX,
  NO_EMAIL,
  NO_NOTIFICATIONS,
  NO_QUIET,
  addToFeeds,
  cleanNotifications,
  exportMemberNotifications,
  pruneMemberNotifications,
  readMemberNotifications,
  removeMemberNotifications,
  resetMemberNotificationsCache,
  trimFeed,
  unreadCount,
  updateMemberNotifications,
  type FeedEntry,
} from "./member-notifications";

// Each person's own notifications (#635).
const dir = () => path.join(path.dirname(process.env.CONFIG_PATH!), "notifications");
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12);
const entry = (id: string, at: number, kind: FeedEntry["kind"] = "down"): FeedEntry => ({ id, at, kind, title: `${id} is down` });

beforeEach(async () => {
  resetMemberNotificationsCache();
  await fs.rm(dir(), { recursive: true, force: true });
});

describe("a person's notifications", () => {
  it("start with nothing followed, announcements on and an empty feed", async () => {
    expect(await readMemberNotifications("sam")).toEqual({
      apps: [],
      announcements: true,
      feed: [],
      readAt: 0,
      email: { on: false, address: "", confirmed: false },
      quiet: { enabled: false, start: "22:00", end: "07:00" },
    });
  });

  it("keep their choices and feed in a file of their own, 0600", async () => {
    await updateMemberNotifications("sam", (n) => ({ ...n, apps: ["plex", "plex", "jellyfin"], announcements: false }));
    await addToFeeds(new Map([["sam", [entry("a", NOW)]]]), NOW);
    resetMemberNotificationsCache();
    const n = await readMemberNotifications("sam");
    expect(n).toMatchObject({ apps: ["plex", "jellyfin"], announcements: false });
    expect(n.feed.map((e) => e.id)).toEqual(["a"]);
    const stat = await fs.stat(path.join(dir(), "sam.json"));
    expect(stat.mode & 0o777).toBe(0o600);
  });

  // #724: a backup reads them as they stand without holding them, so a
  // file that changes afterwards is still read afresh.
  it("are read for a backup without being held", async () => {
    expect(await exportMemberNotifications(["sam"], true)).toEqual({});
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(path.join(dir(), "sam.json"), JSON.stringify({ version: 1, values: { apps: ["plex"] } }));
    expect((await readMemberNotifications("sam")).apps).toEqual(["plex"]);
  });

  it("count what came after they last opened the feed", () => {
    expect(unreadCount({ feed: [entry("b", NOW), entry("a", NOW - 10)], readAt: NOW - 5 })).toBe(1);
  });

  it("keep the feed newest first, for a month, and no more than its cap", () => {
    const old = entry("old", NOW - 31 * DAY);
    const many = Array.from({ length: FEED_MAX + 5 }, (_, i) => entry(`e${i}`, NOW - i * 1000));
    const kept = trimFeed([old, ...many].reverse(), NOW);
    expect(kept).toHaveLength(FEED_MAX);
    expect(kept[0].id).toBe("e0");
    expect(kept.some((e) => e.id === "old")).toBe(false);
  });

  it("drop what a hand edit or another version left in the file", () => {
    const n = cleanNotifications(
      {
        apps: ["plex", 3, "", null],
        announcements: "yes",
        readAt: "soon",
        feed: [entry("ok", NOW), { id: "x", at: NOW, kind: "warning", title: "Not one of ours" }, { id: "y", at: NOW, kind: "up" }, "junk"],
        extra: true,
      },
      NOW
    );
    expect(n).toEqual({ apps: ["plex"], announcements: true, readAt: 0, feed: [entry("ok", NOW)], email: NO_EMAIL, quiet: NO_QUIET });
    expect(cleanNotifications(null, NOW)).toEqual(NO_NOTIFICATIONS);
  });

  it("keep an email only to an address, and on only once it's confirmed", () => {
    const clean = (email: unknown, quiet?: unknown) => cleanNotifications({ email, quiet }, NOW);
    expect(clean({ on: true, address: "sam@example.com", confirmed: false }).email).toEqual({ on: false, address: "sam@example.com", confirmed: false });
    expect(clean({ on: true, address: "sam@example.com", confirmed: true }).email).toMatchObject({ on: true, confirmed: true });
    expect(clean({ on: true, address: "not an address", confirmed: true }).email).toEqual(NO_EMAIL);
    expect(clean({ address: "a@b.co", code: "zz" }).email).not.toHaveProperty("code");
    expect(clean(null, { enabled: true, start: "25:00", end: "06:30" }).quiet).toEqual({ enabled: true, start: "22:00", end: "06:30" });
  });

  it("start afresh from a file that isn't JSON", async () => {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(path.join(dir(), "sam.json"), "{nope");
    expect((await readMemberNotifications("sam")).feed).toEqual([]);
  });

  it("go with the account, and with an account a restore doesn't have", async () => {
    await updateMemberNotifications("sam", (n) => ({ ...n, apps: ["plex"] }));
    await updateMemberNotifications("kai", (n) => ({ ...n, apps: ["plex"] }));
    await removeMemberNotifications("sam");
    expect((await readMemberNotifications("sam")).apps).toEqual([]);
    await pruneMemberNotifications(["admin"]);
    resetMemberNotificationsCache();
    expect((await readMemberNotifications("kai")).apps).toEqual([]);
    expect(await fs.readdir(dir())).toEqual([]);
  });

  it("refuse a name that isn't an account's", async () => {
    await expect(updateMemberNotifications("../x", (n) => n)).rejects.toThrow("Not an account id");
  });
});
