import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MAX_SPOOL_BYTES,
  holdForDigest,
  holdUntil,
  pendingHeld,
  pendingWebhookDigests,
  resetWebhookDigest,
  restoreWebhookDigests,
  webhookDigestSpooled,
} from "./webhook-digest";
import { keyForLog, mergeHeld, mergeLate, parseArrWebhook, type WebhookNotification } from "./webhooks";
import { log } from "./log";

// The burst store (#346) on fake timers: when a group goes out, what it
// holds, and that nothing leaks between tests. Each test gets its own
// scratch directory for the spool (#351), as a fresh install would.
const MIN = 60_000;
let dir: string;
const spool = () => path.join(dir, "webhook-digest.json");

// One Sonarr import event for an episode of series `sid`.
const imported = (ep: number, sid = 1, over: Record<string, unknown> = {}) =>
  parseArrWebhook("sonarr", {
    eventType: "Download",
    series: { id: sid, title: sid === 1 ? "The Bear" : "Silo" },
    episodes: [{ id: sid * 1000 + ep, seasonNumber: 4, episodeNumber: ep, title: `Ep ${ep}` }],
    episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
    ...over,
  })!;
// The import that replaced an episode's file, and the delete Sonarr posts
// for the file it replaced (#351) — by default for the upgrade's reason.
const upgraded = (ep: number) => imported(ep, 1, { isUpgrade: true, deletedFiles: [{ quality: "HDTV-720p" }] });
const deleted = (ep: number, reason = "Upgrade") =>
  parseArrWebhook("sonarr", {
    eventType: "EpisodeFileDelete",
    series: { id: 1, title: "The Bear" },
    episodes: [{ id: 1000 + ep, seasonNumber: 4, episodeNumber: ep, title: `Ep ${ep}` }],
    episodeFile: { relativePath: `Season 04/The Bear - S04E0${ep}.mkv`, quality: "HDTV-720p" },
    deleteReason: reason,
  })!;

const sent = () => vi.fn<(c: unknown) => Promise<void>>().mockResolvedValue(undefined);
// A Sonarr grab of an episode of Silo, and a Radarr grab: other keys.
const grabbed = (ep: number) =>
  parseArrWebhook("sonarr", {
    eventType: "Grab",
    series: { id: 2, title: "Silo" },
    episodes: [{ id: 2000 + ep, seasonNumber: 3, episodeNumber: ep, title: `Silo ${ep}` }],
    release: { quality: "WEBDL-1080p" },
  })!;
const movie = (id: number) =>
  parseArrWebhook("radarr", { eventType: "Grab", movie: { id, title: `Movie ${id}`, year: 2026 }, release: {} })!;
// A Radarr upgrade: the import, and the delete of the file it replaced.
const movieUpgraded = (id: number) =>
  parseArrWebhook("radarr", {
    eventType: "Download",
    movie: { id, title: `Movie ${id}`, year: 2026 },
    movieFile: { quality: "Bluray-2160p" },
    isUpgrade: true,
    deletedFiles: [{ quality: "Bluray-1080p" }],
  })!;
const movieDeleted = (id: number) =>
  parseArrWebhook("radarr", {
    eventType: "MovieFileDelete",
    movie: { id, title: `Movie ${id}`, year: 2026 },
    deleteReason: "Upgrade",
  })!;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-digest-"));
  vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-10T20:00:00Z"));
});

afterEach(async () => {
  resetWebhookDigest();
  // A spool write still in flight lands before the directory goes away.
  await webhookDigestSpooled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("holdForDigest", () => {
  it("sends one merged notification once the burst has been quiet for a window", async () => {
    const send = sent();
    for (let e = 1; e <= 8; e += 1) {
      holdForDigest(imported(e), { windowMs: MIN, send });
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 8 }]);
    // The window slides: a minute after the LAST event, not the first.
    await vi.advanceTimersByTimeAsync(MIN - 5_000 - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      title: "Sonarr imported 8 episodes of The Bear (S04E01-E08)",
    });
    expect(pendingWebhookDigests()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("caps a burst that never goes quiet at five windows, ten minutes at most", async () => {
    const send = sent();
    // A trickle every 30 s with a 60 s window: the slide alone would never
    // fire; the cap fires at 5 × 60 s from the first event.
    for (let t = 0; t < 7 * MIN; t += 30_000) {
      holdForDigest(imported(t / 30_000 + 1), { windowMs: MIN, send });
      expect(send).toHaveBeenCalledTimes(t + 30_000 > 5 * MIN ? 1 : 0);
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ title: expect.stringMatching(/^Sonarr imported 10 episodes/) });
    resetWebhookDigest();
    // A 200 s window would allow 1000 s; ten minutes wins.
    const slow = sent();
    for (let t = 0; t < 12 * MIN; t += 100_000) {
      holdForDigest(imported(t / 100_000 + 1, 2), { windowMs: 200_000, send: slow });
      expect(slow).toHaveBeenCalledTimes(t + 100_000 > 10 * MIN ? 1 : 0);
      await vi.advanceTimersByTimeAsync(100_000);
    }
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("keeps separate keys apart and sends each", async () => {
    const send = sent();
    holdForDigest(imported(1, 1), { windowMs: MIN, send });
    holdForDigest(imported(1, 2), { windowMs: MIN, send });
    holdForDigest(imported(2, 1), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr||Download|1", count: 2 },
      { key: "sonarr||Download|2", count: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(2);
    const titles = send.mock.calls.map((c) => (c[0] as { title: string }).title).sort();
    expect(titles).toEqual(["Sonarr imported 2 episodes of The Bear (S04E01-E02)", "Sonarr imported: Silo S04E01"]);
  });

  it("sends a group of one event unchanged, only later", async () => {
    const send = sent();
    const only = imported(3);
    holdForDigest(only, { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(only);
  });

  it("keeps a hundred items, counts the rest, and counts a resent item once, kept or not", async () => {
    const send = sent();
    for (let e = 1; e <= 101; e += 1) holdForDigest(imported(e), { windowMs: MIN, send });
    // A kept item resent, and a resend of one that was only counted.
    holdForDigest(imported(50), { windowMs: MIN, send });
    holdForDigest(imported(101), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 101 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    const merged = send.mock.calls[0][0] as { title: string; body: string };
    expect(merged.title).toMatch(/^Sonarr imported 101 episodes of The Bear \(S04E01-E100\)$/);
    expect(merged.body.endsWith("\nand 93 more")).toBe(true);
  });

  it("counts the items past the per-event read cap, which it never keeps", async () => {
    const send = sent();
    // An event listing 250 items (the parsers cap a list at 200 themselves,
    // so this is the store's own contract): 100 kept, 150 counted, and the
    // one more event that makes it a burst.
    const pack = imported(1);
    const item = pack.digest!.items[0];
    const big = {
      ...pack,
      digest: {
        ...pack.digest!,
        items: Array.from({ length: 250 }, (_, i) => ({ ...item, id: `ep:${i + 1}`, episode: i + 1 })),
      },
    };
    holdForDigest(big, { windowMs: MIN, send });
    holdForDigest(imported(251), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 251 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    const merged = send.mock.calls[0][0] as { title: string; body: string };
    expect(merged.title).toMatch(/^Sonarr imported 251 episodes of The Bear \(S04E01-E100\)$/);
    expect(merged.body.endsWith("\nand 243 more")).toBe(true);
  });

  it("sends the latest event when every event in the window was about the one item", async () => {
    const send = sent();
    // A Radarr grab, its download failing (relayed at once, never held) and
    // the re-grab of the same movie inside the window: what goes out names
    // the release that replaced the failed one, not the one that failed.
    const grab = (release: string) =>
      parseArrWebhook("radarr", {
        eventType: "Grab",
        movie: { id: 1, title: "Dune: Part Three", year: 2026 },
        release: { releaseTitle: release, quality: "WEBDL-1080p" },
      })!;
    const a = grab("Dune.2026.720p.A");
    const b = grab("Dune.2026.1080p.B");
    holdForDigest(a, { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(20_000);
    holdForDigest(b, { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([{ key: "radarr||Grab", count: 1 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(b);
    // An episode imported and then upgraded inside the window: the upgrade.
    const upgrade = parseArrWebhook("sonarr", {
      eventType: "Download",
      series: { id: 1, title: "The Bear" },
      episodes: [{ id: 1003, seasonNumber: 4, episodeNumber: 3, title: "Ep 3" }],
      episodeFile: { quality: "Bluray-1080p", size: 2 * 1024 ** 3 },
      isUpgrade: true,
    })!;
    holdForDigest(imported(3), { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(20_000);
    holdForDigest(upgrade, { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toBe(upgrade);
    expect(send.mock.calls[1][0]).toMatchObject({ title: "Sonarr upgraded: The Bear S04E03" });
  });

  it("holds 64 groups at most: a 65th key is not held, the rest still flush, then a key is held again", async () => {
    vi.spyOn(log, "info").mockImplementation(() => undefined);
    const send = sent();
    // One series per event: a new key each time, up to the cap.
    for (let sid = 1; sid <= 64; sid += 1) expect(holdForDigest(imported(1, sid), { windowMs: MIN, send })).toBe(true);
    expect(pendingWebhookDigests()).toHaveLength(64);
    expect(holdForDigest(imported(1, 65), { windowMs: MIN, send })).toBe(false);
    expect(pendingWebhookDigests()).toHaveLength(64);
    expect(pendingWebhookDigests().some((g) => g.key === "sonarr||Download|65")).toBe(false);
    expect(send).not.toHaveBeenCalled();
    // A key already pending still takes its event.
    expect(holdForDigest(imported(2, 64), { windowMs: MIN, send })).toBe(true);
    expect(pendingWebhookDigests().find((g) => g.key === "sonarr||Download|64")?.count).toBe(2);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(64);
    expect(pendingWebhookDigests()).toEqual([]);
    expect(holdForDigest(imported(1, 65), { windowMs: MIN, send })).toBe(true);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|65", count: 1 }]);
  });

  it("opens a fresh group for an event arriving after the send", async () => {
    const send = sent();
    holdForDigest(imported(1), { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    holdForDigest(imported(2), { windowMs: MIN, send });
    holdForDigest(imported(3), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 2 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toMatchObject({ title: "Sonarr imported 2 episodes of The Bear (S04E02-E03)" });
  });

  it("logs a failed send once and forgets the group", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const send = vi.fn<(c: unknown) => Promise<void>>().mockRejectedValue(new Error("SMTP down"));
    holdForDigest(imported(1), { windowMs: MIN, send });
    holdForDigest(imported(2), { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("webhook digest failed", { key: "sonarr||Download|1", reason: "SMTP down" });
    expect(pendingWebhookDigests()).toEqual([]);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("logs a short, clean form of the key, never the raw one", async () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    // A key whose every segment the sender sized — instance, event type and
    // a title standing in for a series id — each already cut at parse time,
    // and together still longer than a log line should carry.
    const hostile = parseArrWebhook("sonarr", {
      eventType: "Download\u001b[31m\u0007" + "x".repeat(200_000),
      instanceName: "I".repeat(500),
      series: { title: "T".repeat(500) },
      episodes: [{ id: 1, seasonNumber: 1, episodeNumber: 1 }],
    })!;
    const key = hostile.digest!.key;
    expect(key.length).toBeGreaterThan(80);
    holdForDigest(hostile, { windowMs: MIN, send: sent() });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(info).toHaveBeenCalledWith("webhook digest relayed", { key: keyForLog(key), events: 1, items: 1 });
    const failing = vi.fn<(c: unknown) => Promise<void>>().mockRejectedValue(new Error("SMTP down"));
    holdForDigest(hostile, { windowMs: MIN, send: failing });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(warn).toHaveBeenCalledWith("webhook digest failed", { key: keyForLog(key), reason: "SMTP down" });
    for (const call of [...info.mock.calls, ...warn.mock.calls]) {
      const logged = (call[1] as { key: string }).key;
      expect(logged).not.toBe(key);
      expect(logged.length).toBeLessThanOrEqual(80);
      expect(logged).not.toMatch(/\p{Cc}/u);
      expect(key.startsWith(logged.slice(0, -1))).toBe(true);
    }
    // The helper itself: controls and whitespace runs become one space.
    expect(keyForLog("a\u001b[31m\u0007 \r\n b")).toBe("a [31m b");
    expect(keyForLog("sonarr||Download|1")).toBe("sonarr||Download|1");
  });

  it("ignores an event with no digest", () => {
    const send = sent();
    const test = parseArrWebhook("sonarr", { eventType: "Test" })!;
    expect(holdForDigest(test, { windowMs: MIN, send })).toBe(false);
    expect(pendingWebhookDigests()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resets to nothing pending and no timers", async () => {
    const send = sent();
    holdForDigest(imported(1, 1), { windowMs: MIN, send });
    holdForDigest(imported(1, 2), { windowMs: MIN, send });
    expect(vi.getTimerCount()).toBe(2);
    resetWebhookDigest();
    expect(pendingWebhookDigests()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("holdForDigest scopes (#359)", () => {
  it("holds everything one app posts in one group under the app scope, each key still its own burst", async () => {
    const send = sent();
    const o = { windowMs: MIN, send, scope: "app" as const };
    holdForDigest(imported(1), o);
    holdForDigest(imported(2), o);
    holdForDigest(imported(1, 2), o);
    holdForDigest(grabbed(1), o);
    // Another service is another group.
    const only = movie(1);
    holdForDigest(only, o);
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr|", count: 4 },
      { key: "radarr|", count: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(2);
    const titles = send.mock.calls.map((c) => (c[0] as { title: string; body?: string }));
    expect(titles[0]).toMatchObject({
      title: "Sonarr: 3 updates",
      body: "Sonarr imported 2 episodes of The Bear (S04E01-E02)\nSonarr imported: Silo S04E01\nSonarr grabbed: Silo S03E01",
    });
    // A group of one burst goes out as that burst alone.
    expect(titles[1]).toBe(only);
    expect(pendingWebhookDigests()).toEqual([]);
  });

  it("holds everything in the one group under the all scope", async () => {
    const send = sent();
    const o = { windowMs: MIN, send, scope: "all" as const };
    holdForDigest(imported(1), o);
    holdForDigest(movie(1), o);
    holdForDigest(movie(2), o);
    expect(pendingWebhookDigests()).toEqual([{ key: "*", count: 3 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      title: "Sonarr and Radarr: 2 updates",
      body: "Sonarr imported: The Bear S04E01\nRadarr grabbed 2 movies",
    });
  });

  it("slides the window on any event of the group and caps it from the group's first", async () => {
    const send = sent();
    const o = { windowMs: MIN, send, scope: "app" as const };
    holdForDigest(imported(1), o);
    await vi.advanceTimersByTimeAsync(MIN - 1);
    holdForDigest(grabbed(1), o);
    await vi.advanceTimersByTimeAsync(MIN - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    // A trickle of new keys every 30 s: the cap at five windows still fires.
    for (let t = 0; t < 7 * MIN; t += 30_000) {
      holdForDigest(grabbed(t / 30_000 + 2), o);
      await vi.advanceTimersByTimeAsync(30_000);
    }
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("holds 32 bursts per group at most: a 33rd key is not held", () => {
    const send = sent();
    const o = { windowMs: MIN, send, scope: "app" as const };
    for (let sid = 1; sid <= 32; sid += 1) expect(holdForDigest(imported(1, sid), o)).toBe(true);
    expect(holdForDigest(imported(1, 33), o)).toBe(false);
    // A key already in the group still takes its event.
    expect(holdForDigest(imported(2, 32), o)).toBe(true);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr|", count: 33 }]);
  });
});

describe("holdForDigest folds an upgrade's delete into its import (#351)", () => {
  it("drops the delete Sonarr posts before each upgraded import, and sends the imports alone", async () => {
    const send = sent();
    // Sonarr deletes the file an upgrade replaces and then imports, episode
    // by episode: the first delete finds no import pending and opens a
    // burst of its own, which its import then empties.
    expect(holdForDigest(deleted(1), { windowMs: MIN, send })).toBe(true);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||EpisodeFileDelete|1", count: 1 }]);
    for (let e = 1; e <= 3; e += 1) {
      if (e > 1) expect(holdForDigest(deleted(e), { windowMs: MIN, send })).toBe(true);
      expect(holdForDigest(upgraded(e), { windowMs: MIN, send })).toBe(true);
      expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: e }]);
      await vi.advanceTimersByTimeAsync(2_000);
    }
    // The emptied delete group's timer went with it.
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Sonarr upgraded 3 episodes of The Bear (S04E01-E03)" });
    expect(pendingWebhookDigests()).toEqual([]);
  });

  it("drops a delete arriving after its import, sliding the import's window", async () => {
    const send = sent();
    const only = upgraded(3);
    holdForDigest(only, { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(holdForDigest(deleted(3), { windowMs: MIN, send })).toBe(true);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 1 }]);
    await vi.advanceTimersByTimeAsync(MIN - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    // The import alone was one event about one item: it goes out unchanged.
    expect(send.mock.calls[0][0]).toBe(only);
  });

  it("folds a Radarr upgrade's delete into its import the same way (#452)", async () => {
    const send = sent();
    for (const id of [1, 2]) {
      expect(holdForDigest(movieDeleted(id), { windowMs: MIN, send })).toBe(true);
      expect(holdForDigest(movieUpgraded(id), { windowMs: MIN, send })).toBe(true);
    }
    expect(pendingWebhookDigests()).toEqual([{ key: "radarr||Download", count: 2 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Radarr upgraded 2 movies" });
  });

  it("relays a delete whose import never comes, and a manual one beside an import, on their own", async () => {
    const send = sent();
    const alone = deleted(5);
    holdForDigest(alone, { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(alone);
    // A manual delete of an episode and an import of it in one window are
    // two pieces of news.
    const manual = deleted(3, "Manual");
    holdForDigest(manual, { windowMs: MIN, send });
    holdForDigest(imported(3), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr||EpisodeFileDelete|1", count: 1 },
      { key: "sonarr||Download|1", count: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[1][0]).toBe(manual);
  });

  it("keeps the deletes an import doesn't cover, standing for what is left by its own events", async () => {
    const send = sent();
    for (const e of [3, 4, 5]) holdForDigest(deleted(e), { windowMs: MIN, send });
    holdForDigest(upgraded(3), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr||EpisodeFileDelete|1", count: 2 },
      { key: "sonarr||Download|1", count: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Sonarr deleted 2 episodes of The Bear (S04E04-E05)" });
    // One left: its own event goes out, not the burst's first, which the
    // import covered.
    const seventh = deleted(7);
    holdForDigest(deleted(6), { windowMs: MIN, send });
    holdForDigest(seventh, { windowMs: MIN, send });
    holdForDigest(upgraded(6), { windowMs: MIN, send });
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr||EpisodeFileDelete|1", count: 1 },
      { key: "sonarr||Download|1", count: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls[2][0]).toBe(seventh);
  });

  it("folds inside the one group under a wider scope, which stays for its other bursts", async () => {
    const send = sent();
    const o = { windowMs: MIN, send, scope: "app" as const };
    holdForDigest(deleted(1), o);
    holdForDigest(grabbed(1), o);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr|", count: 2 }]);
    holdForDigest(upgraded(1), o);
    holdForDigest(deleted(2), o);
    holdForDigest(upgraded(2), o);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr|", count: 3 }]);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      title: "Sonarr: 2 updates",
      body: "Sonarr grabbed: Silo S03E01\nSonarr upgraded 2 episodes of The Bear (S04E01-E02)",
    });
  });
});

describe("the digest spool (#351)", () => {
  it("spools the pending groups and reads them back after a restart, due as they were", async () => {
    const send = sent();
    holdForDigest(imported(1), { windowMs: MIN, send });
    await vi.advanceTimersByTimeAsync(10_000);
    holdForDigest(imported(2), { windowMs: MIN, send });
    holdForDigest(imported(1, 2), { windowMs: MIN, send });
    await webhookDigestSpooled();
    const file = JSON.parse(fs.readFileSync(spool(), "utf8"));
    expect(file.version).toBe(1);
    expect(file.groups.map((g: { key: string }) => g.key)).toEqual(["sonarr||Download|1", "sonarr||Download|2"]);
    expect(file.groups[0].bursts[0].items).toHaveLength(2);
    expect(fs.statSync(spool()).mode & 0o777).toBe(0o600);
    // The process stops: the memory goes, the spool stays. Twenty seconds
    // later it is back, with a delivery of its own for what it reads.
    resetWebhookDigest();
    expect(pendingWebhookDigests()).toEqual([]);
    await vi.advanceTimersByTimeAsync(20_000);
    const relay = sent();
    expect(await restoreWebhookDigests({ send: relay })).toBe(2);
    expect(pendingWebhookDigests()).toEqual([
      { key: "sonarr||Download|1", count: 2 },
      { key: "sonarr||Download|2", count: 1 },
    ]);
    // An event after the restart joins its restored group and slides it.
    holdForDigest(imported(3), { windowMs: MIN, send });
    expect(pendingWebhookDigests()[0]).toEqual({ key: "sonarr||Download|1", count: 3 });
    // Silo was due a minute after its event, forty seconds from now.
    await vi.advanceTimersByTimeAsync(40_000 - 1);
    expect(relay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(relay).toHaveBeenCalledTimes(1);
    expect(relay.mock.calls[0][0]).toEqual(imported(1, 2));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(relay).toHaveBeenCalledTimes(2);
    expect(relay.mock.calls[1][0]).toMatchObject({ title: "Sonarr imported 3 episodes of The Bear (S04E01-E03)" });
    expect(send).not.toHaveBeenCalled();
    // Nothing pending: the spool goes.
    await webhookDigestSpooled();
    expect(fs.existsSync(spool())).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends a group whose due passed while the process was down at once", async () => {
    holdForDigest(imported(1), { windowMs: MIN, send: sent() });
    await webhookDigestSpooled();
    resetWebhookDigest();
    await vi.advanceTimersByTimeAsync(5 * MIN);
    const relay = sent();
    expect(await restoreWebhookDigests({ send: relay })).toBe(1);
    expect(relay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(relay).toHaveBeenCalledTimes(1);
    expect(relay.mock.calls[0][0]).toEqual(imported(1));
  });

  it("folds a spooled burst into a group an event opened before the restore", async () => {
    const send = sent();
    holdForDigest(imported(1), { windowMs: MIN, send });
    await webhookDigestSpooled();
    const spooled = fs.readFileSync(spool(), "utf8");
    resetWebhookDigest();
    holdForDigest(imported(2), { windowMs: MIN, send });
    await webhookDigestSpooled();
    fs.writeFileSync(spool(), spooled);
    expect(await restoreWebhookDigests({ send: sent() })).toBe(1);
    expect(pendingWebhookDigests()).toEqual([{ key: "sonarr||Download|1", count: 2 }]);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Sonarr imported 2 episodes of The Bear (S04E01-E02)" });
  });

  it("starts empty from a missing, unreadable, corrupt or foreign spool, saying so", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const send = sent();
    expect(await restoreWebhookDigests({ send })).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    fs.writeFileSync(spool(), "{not json");
    expect(await restoreWebhookDigests({ send })).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/^webhook digest spool unparseable, starting empty/);
    const burst = { key: "x", first: { title: 1 }, last: { title: "t" }, events: 1, items: [], dropped: 0, droppedIds: [] };
    fs.writeFileSync(spool(), JSON.stringify({ version: 1, groups: [{ key: "x", firstAt: 1, due: 2, bursts: [burst] }] }));
    expect(await restoreWebhookDigests({ send })).toBe(0);
    fs.writeFileSync(spool(), JSON.stringify({ version: 2, groups: [] }));
    expect(await restoreWebhookDigests({ send })).toBe(0);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls[2][0]).toMatch(/^webhook digest spool isn't one, starting empty/);
    fs.rmSync(spool());
    fs.mkdirSync(spool());
    expect(await restoreWebhookDigests({ send })).toBe(0);
    expect(warn).toHaveBeenCalledTimes(4);
    expect(warn.mock.calls[3][0]).toMatch(/^webhook digest spool unreadable, starting empty/);
    expect(pendingWebhookDigests()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  // #506: each burst keeps two whole reports, so a sender with a valid
  // token could fill the spool to tens of MB within the count caps.
  it("spools the groups due soonest within a byte cap, keeping the rest in memory and saying so once", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    // A season import of a hundred episodes with long titles: tens of KB.
    const big = (sid: number) =>
      parseArrWebhook("sonarr", {
        eventType: "Download",
        series: { id: sid, title: `Series ${sid} ${"x".repeat(200)}` },
        episodes: Array.from({ length: 100 }, (_, i) => ({
          id: sid * 1000 + i,
          seasonNumber: 1,
          episodeNumber: i + 1,
          title: `${"t".repeat(200)} ${i}`,
        })),
        episodeFile: { quality: "WEBDL-1080p", size: 1024 ** 3 },
      })!;
    const send = sent();
    // One group every 100 ms, all inside the first one's window, so the
    // first held is the first due.
    for (let sid = 1; sid <= 64; sid++) {
      expect(holdForDigest(big(sid), { windowMs: MIN, send })).toBe(true);
      await vi.advanceTimersByTimeAsync(100);
    }
    await webhookDigestSpooled();
    const text = fs.readFileSync(spool(), "utf8");
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_SPOOL_BYTES);
    const kept = JSON.parse(text).groups.map((g: { key: string }) => g.key);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(64);
    expect(kept).toEqual(Array.from({ length: kept.length }, (_, i) => `sonarr||Download|${i + 1}`));
    // Said once, by whichever write first went past the cap. The writes are
    // real file I/O that the fake clock doesn't wait for, so on a busy
    // machine that write can land when only one group is over (#631).
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/^webhook digest spool past 1048576 bytes: \d+ pending groups? kept in memory only/);
    // Every group is still sent when due.
    expect(pendingWebhookDigests()).toHaveLength(64);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(64);
  });

  it("holds on in memory when the spool can't be written, saying so once", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    // The config directory is a file: nothing can be written beside it.
    fs.writeFileSync(path.join(dir, "blocked"), "");
    vi.stubEnv("CONFIG_PATH", path.join(dir, "blocked", "config.yaml"));
    const send = sent();
    expect(holdForDigest(imported(1), { windowMs: MIN, send })).toBe(true);
    await webhookDigestSpooled();
    expect(holdForDigest(imported(2), { windowMs: MIN, send })).toBe(true);
    await webhookDigestSpooled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/^can't spool pending webhook digests, they end with the process/);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ title: "Sonarr imported 2 episodes of The Bear (S04E01-E02)" });
    await webhookDigestSpooled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// #541: what a channel may not send during its quiet hours waits here, due
// when the window ends, and goes out to that channel as one summary.
describe("holdUntil (quiet hours, #541)", () => {
  const HOUR = 60 * MIN;
  const heldSend = () => vi.fn<(c: WebhookNotification, channel: string) => Promise<void>>().mockResolvedValue(undefined);
  // An alert as lib/alerts.ts hands it over: a report made here, no digest.
  const alert = (app: string, headline: string, level: "warning" | "error" | "success" = "warning"): WebhookNotification => ({
    title: `🟠 ${app}: ${headline}`,
    url: `https://home.example/${app.toLowerCase()}`,
    sheet: {
      app,
      event: level === "error" ? "Service down" : level === "success" ? "Cleared" : "Warning",
      level,
      headline,
      summary: `${app}: ${headline}`,
      facts: [],
      link: { label: "Open in CtrlCenter", url: `https://home.example/${app.toLowerCase()}` },
    },
  });
  const morning = () => Date.now() + 8 * HOUR;

  it("holds until the window ends, then sends the channel one summary", async () => {
    const send = heldSend();
    const due = morning();
    expect(holdUntil(alert("TrueNAS", "Pool tank is DEGRADED"), { channel: "phone", due, send })).toBe(true);
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(holdUntil(movie(1), { channel: "phone", due, send })).toBe(true);
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 2, due }]);
    // It is no burst: the hook route's list of pending bursts leaves it out.
    expect(pendingWebhookDigests()).toEqual([]);
    await vi.advanceTimersByTimeAsync(6 * HOUR - 1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    const [summary, channel] = send.mock.calls[0];
    expect(channel).toBe("phone");
    expect(summary.title).toBe("2 updates during quiet hours");
    expect(summary.body).toBe("🟠 TrueNAS: Pool tank is DEGRADED\nRadarr grabbed: Movie 1 (2026)");
    expect(summary.sheet).toMatchObject({
      app: "CtrlCenter",
      event: "Quiet hours",
      // The most serious of what was held.
      level: "warning",
      headline: "2 updates during quiet hours",
      facts: [
        { label: "TrueNAS · Warning", value: "Pool tank is DEGRADED", href: "https://home.example/truenas" },
        { label: "Radarr · Grabbed", value: "Movie 1 (2026)" },
      ],
    });
    expect(pendingHeld()).toEqual([]);
  });

  it("sends a single held event as itself", async () => {
    const send = heldSend();
    const only = alert("Plex", "Certificate expires in 3 days");
    holdUntil(only, { channel: "phone", due: morning(), send });
    await vi.advanceTimersByTimeAsync(8 * HOUR);
    expect(send).toHaveBeenCalledWith(only, "phone");
  });

  it("merges like events as a burst does: a season imported overnight is one row", async () => {
    const send = heldSend();
    const due = morning();
    for (let e = 1; e <= 8; e += 1) {
      holdUntil(imported(e), { channel: "phone", due, send });
      await vi.advanceTimersByTimeAsync(20 * MIN);
    }
    holdUntil(alert("Plex", "Certificate expires in 3 days"), { channel: "phone", due, send });
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 9, due }]);
    await vi.advanceTimersByTimeAsync(8 * HOUR);
    const [summary] = send.mock.calls[0];
    expect(summary.title).toBe("2 updates during quiet hours");
    expect(summary.sheet?.facts[0].label).toBe("Sonarr · Imported");
    expect(summary.sheet?.facts[0].value).toContain("The Bear S04E01-E08");
  });

  it("keeps each channel's own, and apart from the bursts", async () => {
    const send = heldSend();
    const relay = sent();
    const due = morning();
    holdUntil(movie(1), { channel: "phone", due, send });
    holdUntil(movie(1), { channel: "desk", due: due + HOUR, send });
    holdUntil(movie(2), { channel: "desk", due: due + HOUR, send });
    // The same event still joins its burst, for the channels that aren't quiet.
    holdForDigest(movie(1), { windowMs: MIN, send: relay });
    await vi.advanceTimersByTimeAsync(MIN);
    expect(relay).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8 * HOUR);
    expect(send.mock.calls.map((c) => c[1])).toEqual(["phone"]);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(send.mock.calls.map((c) => [c[1], c[0].title])).toEqual([
      ["phone", "Radarr grabbed: Movie 1 (2026)"],
      // Two movies grabbed are one burst, so one event: it goes as itself.
      ["desk", "Radarr grabbed 2 movies"],
    ]);
  });

  it("follows a window whose end moved, from the next event", async () => {
    const send = heldSend();
    holdUntil(movie(1), { channel: "phone", due: morning(), send });
    // The admin moved the end two hours earlier.
    holdUntil(alert("Plex", "Certificate expires in 3 days"), { channel: "phone", due: Date.now() + 6 * HOUR, send });
    await vi.advanceTimersByTimeAsync(6 * HOUR);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("counts what comes past a hundred lines, and says so", async () => {
    const send = heldSend();
    const due = morning();
    for (let i = 0; i < 103; i += 1) holdUntil(alert(`App ${i}`, "Warning"), { channel: "phone", due, send });
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 103, due }]);
    await vi.advanceTimersByTimeAsync(8 * HOUR);
    const [summary] = send.mock.calls[0];
    expect(summary.title).toBe("103 updates during quiet hours");
    // Twenty-four rows, then the count of the rest.
    expect(summary.sheet?.facts).toHaveLength(25);
    expect(summary.sheet?.facts.at(-1)).toEqual({ label: "Not listed", value: "79 more" });
    expect(summary.body?.split("\n").at(-1)).toBe("and 95 more");
  });

  it("is spooled, and goes back to its channel after a restart", async () => {
    const due = morning();
    holdUntil(alert("TrueNAS", "Pool tank is DEGRADED"), { channel: "phone", due, send: heldSend() });
    holdUntil(movie(1), { channel: "phone", due, send: heldSend() });
    await webhookDigestSpooled();
    const file = JSON.parse(fs.readFileSync(spool(), "utf8")) as { groups: { key: string; quiet?: string; due: number }[] };
    expect(file.groups).toMatchObject([{ key: "quiet:phone", quiet: "phone", due }]);

    // A restart three hours in.
    resetWebhookDigest();
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    const relay = sent();
    const send = heldSend();
    expect(await restoreWebhookDigests({ send: relay, sendHeld: send })).toBe(1);
    expect(pendingHeld()).toEqual([{ channel: "phone", events: 2, due }]);
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(relay).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toBe("phone");
    expect(send.mock.calls[0][0].title).toBe("2 updates during quiet hours");
    await webhookDigestSpooled();
    expect(fs.existsSync(spool())).toBe(false);
  });

  it("sends at once what a restart found already due", async () => {
    holdUntil(movie(1), { channel: "phone", due: morning(), send: heldSend() });
    await webhookDigestSpooled();
    resetWebhookDigest();
    // Down through the end of the window.
    await vi.advanceTimersByTimeAsync(9 * HOUR);
    const send = heldSend();
    await restoreWebhookDigests({ send: sent(), sendHeld: send });
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("won't read back a held alert whose report isn't one", async () => {
    holdUntil(alert("Plex", "x"), { channel: "phone", due: morning(), send: heldSend() });
    await webhookDigestSpooled();
    const file = JSON.parse(fs.readFileSync(spool(), "utf8"));
    file.groups[0].bursts[0].first.sheet = { app: "Plex" };
    fs.writeFileSync(spool(), JSON.stringify(file));
    resetWebhookDigest();
    vi.spyOn(log, "warn").mockImplementation(() => undefined);
    expect(await restoreWebhookDigests({ send: sent(), sendHeld: heldSend() })).toBe(0);
  });
});

describe("mergeHeld (#541)", () => {
  const group = (first: WebhookNotification) => ({ first, events: 1, items: [], dropped: 0 });

  it("names a row by whose it was and how it stood, with what happened", () => {
    const merged = mergeHeld([
      group({ title: "Backup finished", body: "All good", url: "https://x.test/" }),
      group(movie(1)),
      group({
        title: "🔴 Plex is down",
        sheet: { app: "Plex", event: "Service down", level: "error", headline: "Plex is down", summary: "Plex is down", facts: [] },
      }),
    ]);
    expect(merged.sheet?.level).toBe("error");
    expect(merged.sheet?.facts).toEqual([
      // A notification with no report of its own.
      { label: "Notification", value: "Backup finished", href: "https://x.test/" },
      { label: "Radarr · Grabbed", value: "Movie 1 (2026)" },
      { label: "Plex · Service down", value: "Plex is down" },
    ]);
    // It is a report made here: nothing says it was relayed from an app.
    expect(merged.report).toBeUndefined();
  });

  // #1364: a night's summary the channel couldn't take in the morning.
  it("gives a late message its rows, where it would be one that counts them", () => {
    const night = mergeHeld([group({ title: "Backup finished" }), group(movie(1))], 3);
    const late = mergeLate([group(night), group({ title: "Disk replaced" })], () => "7:05 AM");
    expect(late.title).toBe("6 updates that couldn't be sent earlier");
    expect(late.sheet).toMatchObject({ event: "Sent late", level: "info" });
    expect(late.sheet?.facts).toEqual([
      { label: "Notification · in quiet hours", value: "Backup finished" },
      { label: "Radarr · Grabbed · in quiet hours", value: "Movie 1 (2026)" },
      { label: "Notification · 7:05 AM", value: "Disk replaced" },
      { label: "Not listed", value: "3 more" },
    ]);
    // And in the one line each has where a channel's Full report is off.
    expect(late.body?.split("\n")).toEqual([
      "Backup finished · in quiet hours",
      "Radarr grabbed: Movie 1 (2026) · in quiet hours",
      "Disk replaced · 7:05 AM",
      "and 3 more",
    ]);
  });

  it("counts what's past its rows the same in the line, the row and what a later one adds", () => {
    const many = (n: number) => mergeLate(Array.from({ length: n }, (_, i) => group({ title: `Backup ${i}` })), () => "7:05 AM");
    const over = many(25);
    expect(over.sheet?.facts.at(-1)).toEqual({ label: "Not listed", value: "1 more" });
    expect(over.body?.split("\n").at(-1)).toBe("and 1 more");
    expect(over.held?.more).toBe(1);
    expect(many(24).sheet?.facts).toHaveLength(24);
    expect(many(24).body).not.toContain("more");
  });
});
