import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import {
  KEEP_MS,
  MAX_EVENTS,
  signInAddresses,
  listSecurityEvents,
  recordSecurityEvent,
  securityLogPersisted, eventAccount } from "./security-events";

let dir: string;
let lastDir: string | undefined;
beforeEach(() => {
  lastDir = dir;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctrl-audit-"));
  vi.stubEnv("CONFIG_PATH", path.join(dir, "config.yaml"));
});
afterEach(async () => {
  // A test that overran its 5 s budget leaves its recordSecurityEvent chain
  // running after Vitest has moved on, and storePath() resolves CONFIG_PATH
  // lazily, so a straggler would land in the next test's log or (in the gap
  // between tests) beside the shared file-scratch config. Wait for every
  // store's load and write chain to settle while the stub still points at
  // this test's dir, then remove the dir.
  for (let i = 0; i < 10; i++) {
    const pending = [...stores().values()].flatMap((s) => [s.loaded, s.writes]);
    await Promise.all(pending);
    // A recordSecurityEvent suspended at its first await resumes on the next
    // microtask and extends the write chain; settle once and compare.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const after = [...stores().values()].flatMap((s) => [s.loaded, s.writes]);
    if (pending.length === after.length && pending.every((p, j) => p === after[j])) break;
  }
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const here = { ip: "203.0.113.9", userAgent: "Mozilla/5.0 (test)" };
const there = { ip: "198.51.100.4", userAgent: "curl" };

type StoreShape = { loaded: Promise<void> | null; writes: Promise<void> };
function stores(): Map<string, StoreShape> {
  return (globalThis as Record<string, unknown>).__ctrlcenterSecurityEvents as Map<string, StoreShape>;
}
function forgetStore() {
  stores().delete(path.join(dir, "security-events.jsonl"));
}

describe("security events (#368)", () => {
  it("records events and lists them newest first", async () => {
    const t = Date.now();
    await recordSecurityEvent("signin.ok", here, undefined, t);
    await recordSecurityEvent("password.changed", here, undefined, t + MIN);
    await recordSecurityEvent("action", here, "qbittorrent delete", t + 2 * MIN);
    const events = await listSecurityEvents(50, t + 3 * MIN);
    expect(events.map((e) => e.kind)).toEqual(["action", "password.changed", "signin.ok"]);
    expect(events[0]).toMatchObject({ detail: "qbittorrent delete", ip: here.ip, userAgent: here.userAgent });
  });

  it("folds repeated failures from one address into one entry with a count", async () => {
    const t = Date.now();
    for (let i = 0; i < 4; i++) await recordSecurityEvent("signin.fail", here, undefined, t + i * 1000);
    // Another address, and the same address after the window, start new entries.
    await recordSecurityEvent("signin.fail", there, undefined, t + 5000);
    await recordSecurityEvent("signin.fail", here, undefined, t + 10 * MIN);
    const events = await listSecurityEvents(50, t + 10 * MIN);
    expect(events.map((e) => [e.ip, e.count ?? 1])).toEqual([
      [here.ip, 1],
      [there.ip, 1],
      [here.ip, 4],
    ]);
  });

  it("folds failures from one IPv6 /64 as one source (#392)", async () => {
    const t = Date.now();
    for (let i = 1; i <= 3; i++) {
      await recordSecurityEvent("signin.fail", { ip: `2001:db8:1:2::${i}`, userAgent: "curl" }, undefined, t + i * 1000);
    }
    await recordSecurityEvent("signin.fail", { ip: "2001:db8:1:3::1", userAgent: "curl" }, undefined, t + 5000);
    const events = await listSecurityEvents(50, t + 6000);
    expect(events.map((e) => [e.ip, e.count ?? 1])).toEqual([
      ["2001:db8:1:3::1", 1],
      ["2001:db8:1:2::1", 3],
    ]);
    expect(events[1].addresses).toBeUndefined();
  });

  it("folds a flood of failures from many addresses into one line that counts them (#392)", async () => {
    const t = Date.now();
    // Twenty entries from twenty addresses stand on their own...
    for (let i = 0; i < 20; i++) {
      await recordSecurityEvent("signin.fail", { ip: `203.0.113.${i + 1}`, userAgent: "curl" }, undefined, t + i * 1000);
    }
    expect(await listSecurityEvents(50, t + 20_000)).toHaveLength(20);
    // ...and from then on the run folds into the last one, whatever the address.
    for (let i = 20; i < 40; i++) {
      await recordSecurityEvent("signin.fail", { ip: `198.51.100.${i}`, userAgent: "curl" }, undefined, t + i * 1000);
    }
    const events = await listSecurityEvents(50, t + 40_000);
    expect(events).toHaveLength(20);
    expect(events[0]).toMatchObject({ ip: "203.0.113.20", count: 21, addresses: 21 });
    // Once the window has passed, a failure starts a fresh entry.
    const later = t + 40_000 + 6 * MIN;
    await recordSecurityEvent("signin.fail", { ip: "198.51.100.99", userAgent: "curl" }, undefined, later);
    expect(await listSecurityEvents(50, later)).toHaveLength(21);
  });

  it("flags a sign-in from an address not seen in 30 days", async () => {
    const t = Date.now();
    expect((await recordSecurityEvent("signin.ok", here, undefined, t)).newAddress).toBe(true);
    expect((await recordSecurityEvent("signin.ok", here, undefined, t + DAY)).newAddress).toBe(false);
    expect((await recordSecurityEvent("signin.ok", there, undefined, t + DAY)).newAddress).toBe(true);
    expect((await recordSecurityEvent("signin.ok", here, undefined, t + 32 * DAY)).newAddress).toBe(true);
  });

  it("never calls a sign-in with no address new (#1069)", async () => {
    const t = Date.now();
    const nowhere = { ip: null, userAgent: "Firefox on Linux", account: "nowhere" };
    expect((await recordSecurityEvent("signin.ok", nowhere, undefined, t)).newAddress).toBe(false);
    expect((await recordSecurityEvent("signin.ok", nowhere, undefined, t + DAY)).newAddress).toBe(false);
    // One with an address afterwards is new: an unknown one matched nothing.
    const known = { ...nowhere, ip: "192.0.2.77" };
    expect((await recordSecurityEvent("signin.ok", known, undefined, t + 2 * DAY)).newAddress).toBe(true);
  });

  it("says what the sign-ins say of their addresses (#1069)", async () => {
    const t = Date.now();
    expect(await signInAddresses(t)).toEqual({ lastKnown: null, lastUnknownAt: null });
    await recordSecurityEvent("signin.ok", { ip: null, userAgent: "curl" }, undefined, t);
    expect(await signInAddresses(t)).toEqual({ lastKnown: false, lastUnknownAt: t });
    // A failure after it changes nothing; a sign-in with an address makes
    // it the latest, and the one without stays in view.
    await recordSecurityEvent("signin.fail", { ip: "192.0.2.5", userAgent: "curl" }, undefined, t + MIN);
    expect(await signInAddresses(t + MIN)).toEqual({ lastKnown: false, lastUnknownAt: t });
    await recordSecurityEvent("signin.ok", { ip: "192.0.2.5", userAgent: "curl" }, undefined, t + 2 * MIN);
    expect(await signInAddresses(t + 2 * MIN)).toEqual({ lastKnown: true, lastUnknownAt: t });
    // Until 30 days after it.
    expect(await signInAddresses(t + 31 * DAY)).toEqual({ lastKnown: null, lastUnknownAt: null });
  });

  it("counts Cloudflare's servers as one address, and an IPv6 /64 as one (#675)", async () => {
    const t = Date.now();
    const cloudflare = (ip: string) => ({ ip, userAgent: "Safari on iOS" });
    expect((await recordSecurityEvent("signin.ok", cloudflare("172.70.4.5"), undefined, t)).newAddress).toBe(true);
    // Another of its servers passed the next one on: nothing new about it.
    expect((await recordSecurityEvent("signin.ok", cloudflare("162.158.90.12"), undefined, t + MIN)).newAddress).toBe(false);
    expect((await recordSecurityEvent("signin.ok", cloudflare("2a06:98c0:3600::103"), undefined, t + 2 * MIN)).newAddress).toBe(false);
    // A privacy address rotating inside one /64.
    expect((await recordSecurityEvent("signin.ok", cloudflare("2001:db8:1:2::a"), undefined, t + 3 * MIN)).newAddress).toBe(true);
    expect((await recordSecurityEvent("signin.ok", cloudflare("2001:db8:1:2::b"), undefined, t + 4 * MIN)).newAddress).toBe(false);
  });

  it("persists across a restart, with the file private", async () => {
    const t = Date.now();
    await recordSecurityEvent("totp.enabled", here, undefined, t);
    const file = path.join(dir, "security-events.jsonl");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf8").trim().split("\n")).toHaveLength(1);
    forgetStore();
    expect((await listSecurityEvents(50, t)).map((e) => e.kind)).toEqual(["totp.enabled"]);
    expect(await securityLogPersisted()).toBe(true);
  });

  // Both cap paths are tested from a seeded file: recording MAX_EVENTS entries
  // one at a time rewrites the whole log each time, which took this file past its
  // five second budget under load (#908).
  function seedLog(count: number, t: number) {
    const seeded = Array.from({ length: count }, (_, i) =>
      JSON.stringify({ at: t + i, kind: "action", ip: here.ip, userAgent: here.userAgent, detail: String(i) })
    );
    fs.writeFileSync(path.join(dir, "security-events.jsonl"), seeded.join("\n") + "\n", "utf8");
  }

  // What the file holds, read back as a restart would (#931).
  const inFile = () =>
    fs
      .readFileSync(path.join(dir, "security-events.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { kind: string; detail?: string });

  it("caps the log when a record goes in", async () => {
    const t = Date.now();
    seedLog(MAX_EVENTS, t);
    await recordSecurityEvent("signout", here, "newest", t + MAX_EVENTS);
    const listed = await listSecurityEvents(MAX_EVENTS + 10, t + MAX_EVENTS);
    expect(listed).toHaveLength(MAX_EVENTS);
    expect(listed[0].detail).toBe("newest");
    expect(listed.some((e) => e.detail === "0")).toBe(false);
    const file = inFile();
    expect(file).toHaveLength(MAX_EVENTS);
    expect(file.at(-1)?.detail).toBe("newest");
    expect(file.some((e) => e.detail === "0")).toBe(false);
  });

  it("caps what it loads, and drops entries older than the retention", async () => {
    const t = Date.now();
    seedLog(MAX_EVENTS + 5, t);
    const listed = await listSecurityEvents(MAX_EVENTS + 10, t + MAX_EVENTS);
    expect(listed).toHaveLength(MAX_EVENTS);
    // The newest survive the cap, the oldest do not.
    expect(listed[0].detail).toBe(String(MAX_EVENTS + 4));
    expect(listed[listed.length - 1].detail).toBe(String(5));
    await recordSecurityEvent("signout", here, undefined, t + KEEP_MS + DAY);
    const later = await listSecurityEvents(50, t + KEEP_MS + DAY);
    expect(later.map((e) => e.kind)).toEqual(["signout"]);
    // Gone from the file at that write, not at the next restart (#931).
    expect(inFile().map((e) => e.kind)).toEqual(["signout"]);
    forgetStore();
    expect((await listSecurityEvents(50, t + KEEP_MS + DAY)).map((e) => e.kind)).toEqual(["signout"]);
  });

  // #931: a long-running install that logs little kept every entry in the
  // file until a restart, however old.
  it("drops an entry past the retention from the file at the next write", async () => {
    const t = Date.now();
    await recordSecurityEvent("signin.ok", there, undefined, t);
    await recordSecurityEvent("signout", there, undefined, t + DAY);
    await recordSecurityEvent("signin.fail", here, undefined, t + KEEP_MS + 2 * DAY);
    expect(inFile().map((e) => e.kind)).toEqual(["signin.fail"]);
    // A fold rewrites the file too, and trims it the same way.
    await recordSecurityEvent("signin.ok", here, undefined, t + KEEP_MS + 3 * DAY);
    await recordSecurityEvent("signin.fail", here, undefined, t + 2 * KEEP_MS + 3 * DAY);
    await recordSecurityEvent("signin.fail", here, undefined, t + 2 * KEEP_MS + 3 * DAY + 1);
    expect(inFile().map((e) => e.kind)).toEqual(["signin.fail"]);
  });

  it("skips a torn line and keeps the rest", async () => {
    const t = Date.now();
    fs.writeFileSync(
      path.join(dir, "security-events.jsonl"),
      JSON.stringify({ at: t, kind: "signin.ok", ip: "1.2.3.4", userAgent: "x" }) + "\n{torn",
      "utf8"
    );
    expect((await listSecurityEvents(50, t)).map((e) => e.ip)).toEqual(["1.2.3.4"]);
  });

  it("keeps working in memory when the volume can't hold the file", async () => {
    vi.stubEnv("CONFIG_PATH", "/dev/null/config.yaml");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await recordSecurityEvent("signin.ok", here);
    expect((await listSecurityEvents()).length).toBeGreaterThanOrEqual(1);
    expect(await securityLogPersisted()).toBe(false);
    warn.mockRestore();
  });
});

describe("the account on an entry (#423)", () => {
  it("records the account named, and judges a new address per account", async () => {
    const t = Date.now();
    const meta = { ip: "203.0.113.77", userAgent: "Firefox" };
    const admin = await recordSecurityEvent("signin.ok", { ...meta, account: "admin" }, undefined, t);
    expect(admin.account).toBe("admin");
    expect(admin.newAddress).toBe(true);
    // Sam from the same address: new to Sam, known to the admin.
    const sam = await recordSecurityEvent("signin.ok", { ...meta, account: "sam" }, undefined, t + 1_000);
    expect(sam.newAddress).toBe(true);
    const again = await recordSecurityEvent("signin.ok", { ...meta, account: "admin" }, undefined, t + 2_000);
    expect(again.newAddress).toBe(false);
    // An entry without an account is the founding admin's.
    const old = await recordSecurityEvent("signin.ok", meta, undefined, t + 3_000);
    expect(old.account).toBeUndefined();
    expect(old.newAddress).toBe(false);
    expect(eventAccount(old)).toBe("admin");
    const failed = await recordSecurityEvent("signin.fail", { ...meta, account: "root" }, undefined, t + 4_000);
    expect(failed.account).toBe("root");
  });

  it("keeps failures for different accounts from one address apart (#456)", async () => {
    const t = Date.now();
    await recordSecurityEvent("signin.fail", { ...here, account: "alice" }, undefined, t);
    await recordSecurityEvent("signin.fail", { ...here, account: "bob" }, undefined, t + 1_000);
    await recordSecurityEvent("signin.fail", { ...here, account: "bob" }, undefined, t + 2_000);
    const events = await listSecurityEvents(50, t + 3_000);
    expect(events.map((e) => [e.account, e.count ?? 1])).toEqual([
      ["bob", 2],
      ["alice", 1],
    ]);
    expect(events.some((e) => e.manyAccounts)).toBe(false);
  });

  it("still folds a flood across accounts, and says it covers several (#392, #456)", async () => {
    const t = Date.now();
    for (let i = 0; i < 20; i++) {
      await recordSecurityEvent("signin.fail", { ip: `203.0.113.${i + 1}`, userAgent: "curl", account: `user${i}` }, undefined, t + i * 1000);
    }
    for (let i = 20; i < 30; i++) {
      await recordSecurityEvent("signin.fail", { ip: `198.51.100.${i}`, userAgent: "curl", account: `user${i}` }, undefined, t + i * 1000);
    }
    const events = await listSecurityEvents(50, t + 30_000);
    expect(events).toHaveLength(20);
    expect(events[0]).toMatchObject({ account: "user19", count: 11, manyAccounts: true });
  });
});

// A test that overran its budget keeps running after Vitest has moved on;
// the afterEach above must contain the stragglers and remove the temp dir.
describe("test isolation (#930)", () => {
  it("starts a record it never awaits, like a test that overran its budget", () => {
    // Fire without awaiting: the chain is still mid-flight when the test
    // returns and only the afterEach can drain it.
    void recordSecurityEvent("signin.ok", here);
  });

  it("drains the previous test's stragglers into its own log and removes its dir", async () => {
    const t = Date.now();
    await recordSecurityEvent("signout", here, undefined, t);
    // The previous test's temp dir is gone — the straggler's signin.ok died
    // with it instead of leaking into this test's log or the shared scratch.
    expect(lastDir).toBeTruthy();
    expect(fs.existsSync(lastDir as string)).toBe(false);
    const own = fs.readFileSync(path.join(dir, "security-events.jsonl"), "utf8");
    expect(own).toContain("signout");
    expect(own).not.toContain("signin.ok");
  });
});
