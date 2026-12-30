import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the log says of a server that stops answering (#1497).
const URL_AT = "http://192.168.1.20:8989/api/v3/health?apikey=secret";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let lines: string[];
let readFailed: typeof import("./failure-log").readFailed;
let readAnswered: typeof import("./failure-log").readAnswered;

const refused = () => Object.assign(new Error("fetch failed"), { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
const off = (e: unknown = refused()) => readFailed("service", URL_AT, e);
const on = () => readAnswered("service", URL_AT);
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
// Read every half minute, as an integration is, for this long.
const every = (ms: number, read: () => void) => {
  for (let t = 0; t < ms; t += MINUTE / 2) {
    read();
    pass(MINUTE / 2);
  }
};

async function load(level?: string) {
  vi.resetModules();
  delete (globalThis as Record<string, unknown>).__ctrlcenterFailureLog;
  if (level) vi.stubEnv("LOG_LEVEL", level);
  ({ readFailed, readAnswered } = await import("./failure-log"));
}

beforeEach(async () => {
  lines = [];
  for (const how of ["log", "warn"] as const) vi.spyOn(console, how).mockImplementation((line: string) => void lines.push(line.replace(/^\S+ /, "").replace("ctrlcenter: ", "")));
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-30T00:00:00Z") });
  await load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a server that stops answering", () => {
  it("is said to when it starts, once an hour with how often since, and when it's back", () => {
    on();
    every(2 * HOUR + 12 * MINUTE, off);
    on();
    expect(lines).toEqual([
      "WARN  service fetch error host=192.168.1.20:8989 reason=Connection refused",
      "WARN  service still failing host=192.168.1.20:8989 reason=Connection refused failures=120 for=1h",
      "WARN  service still failing host=192.168.1.20:8989 reason=Connection refused failures=120 for=2h",
    ]);
    // Once it's been answering for a while, by when it first did.
    pass(MINUTE);
    on();
    pass(MINUTE);
    on();
    on();
    expect(lines.slice(3)).toEqual(["INFO  service answers again host=192.168.1.20:8989 after=2h 12m"]);
  });

  it("leaves some 25 lines in a day, and nothing of its address but the host", () => {
    every(24 * HOUR, off);
    every(5 * MINUTE, on);
    expect(lines).toHaveLength(25);
    expect(lines.join("\n")).not.toContain("secret");
  });

  it("is said for a new reason at once, but not for each of many", () => {
    off();
    pass(1000);
    off(new Error("timeout"));
    off();
    off(new Error("timeout"));
    expect(lines.map((l) => l.replace(/.*reason=/, ""))).toEqual(["Connection refused", "timeout"]);
    // Errors with words of their own.
    for (let i = 0; i < 50; i++) off(new Error(`at byte ${i}`));
    expect(lines).toHaveLength(5);
  });

  it("isn't back while only some of its reads are answered, and is said once an hour then too", () => {
    every(3 * HOUR, () => {
      on();
      off(new Error("timeout"));
    });
    expect(lines.map((l) => l.split(" host=")[0])).toEqual(["WARN  service fetch error", "WARN  service still failing", "WARN  service still failing"]);
  });

  it("that fails now and then is said once an hour at most", () => {
    // One failure in ten minutes, for six hours.
    for (let i = 0; i < 36; i++) {
      off(new Error("timeout"));
      every(10 * MINUTE, on);
    }
    expect(lines.filter((l) => l.includes("fetch error"))).toHaveLength(6);
    expect(lines).toHaveLength(12);
  });

  it("is said again when it goes off soon after it was back", () => {
    off();
    every(5 * MINUTE, on);
    lines.length = 0;
    every(3 * MINUTE, off);
    expect(lines).toEqual(["WARN  service fetch error host=192.168.1.20:8989 reason=Connection refused"]);
  });

  it("starts afresh when nothing asked for it in hours", () => {
    off();
    pass(5 * HOUR);
    off();
    expect(lines.map((l) => l.split(" host=")[0])).toEqual(["WARN  service fetch error", "WARN  service fetch error"]);
  });

  it("is told from another on the same host, and by what was read", () => {
    readFailed("feed", "https://example.com/a.xml", refused(), "https://example.com/a.xml");
    readFailed("feed", "https://example.com/b.xml", refused(), "https://example.com/b.xml");
    readFailed("calendar", "https://example.com/a.xml", refused(), "https://example.com/a.xml");
    expect(lines).toHaveLength(3);
    expect(lines.join("\n")).not.toContain(".xml");
  });

  it("is forgotten past 500 of them, the one that failed longest ago first", () => {
    const at = (i: number) => readFailed("feed", `https://f${i}.example/`, refused());
    for (let i = 0; i < 500; i++) at(i);
    at(0); // failed again, so the last to go
    at(500);
    lines.length = 0;
    at(0);
    expect(lines).toEqual([]);
    at(1);
    expect(lines).toHaveLength(1);
  });

  it("has a line for every failure at LOG_LEVEL=debug", async () => {
    await load("debug");
    every(HOUR, off);
    expect(lines).toHaveLength(120);
    expect(lines[1]).toBe("DEBUG service fetch error host=192.168.1.20:8989 reason=Connection refused");
  });
});
