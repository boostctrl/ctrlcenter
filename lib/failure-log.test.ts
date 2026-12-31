import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What the log says of a server that stops answering (#1497).
const URL_AT = "http://192.168.1.20:8989/api/v3/health?apikey=secret";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let lines: string[];
let readFailed: typeof import("./failure-log").readFailed;
let readAnswered: typeof import("./failure-log").readAnswered;
let wholeReading: typeof import("./failure-log").wholeReading;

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
  delete (globalThis as Record<string, unknown>).__ctrlcenterFailurePlaces;
  ({ readFailed, readAnswered, wholeReading } = await import("./failure-log"));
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

// Its page said "HTTP 500" for an hour, and the log nothing (#1497).
describe("a server that answers with an error", () => {
  // A reading of `whose`: its requests are answered, or not, and it comes to
  // something, or to an error in its page's words.
  const reading = (error: string | null, { url = URL_AT, whose = { integration: "sonarr" } as Parameters<typeof wholeReading>[1], dead = false } = {}) =>
    wholeReading(url, whose, async () => {
      if (dead) readFailed("service", url, refused());
      else readAnswered("service", url);
      if (error) throw new Error(error);
    }).catch(() => undefined);
  const readings = async (n: number, apart: number, error: string | null, how = {}) => {
    for (let i = 0; i < n; i++) {
      await reading(error, how);
      pass(apart);
    }
  };

  it.each([
    ["each half minute", MINUTE / 2, 120],
    ["every five minutes", 5 * MINUTE, 12],
  ])("is said to when it starts, once an hour, and when it's over, read %s", async (_, apart, inAnHour) => {
    await readings(2 * inAnHour, apart, "HTTP 500");
    await readings(5 * MINUTE / apart + 1, apart, null);
    expect(lines).toEqual([
      "WARN  service fetch error host=192.168.1.20:8989 integration=sonarr reason=HTTP 500",
      `WARN  service still failing host=192.168.1.20:8989 integration=sonarr reason=HTTP 500 failures=${inAnHour} for=1h`,
      "INFO  service answers again host=192.168.1.20:8989 integration=sonarr after=2h",
    ]);
    expect(lines.join("\n")).not.toContain("secret");
  });

  it("isn't said twice when nothing answers at all, and says when it answers with an error instead", async () => {
    await readings(6, MINUTE / 2, "Connection refused", { dead: true });
    expect(lines).toEqual(["WARN  service fetch error host=192.168.1.20:8989 reason=Connection refused"]);
    await readings(6, MINUTE / 2, "Sign-in refused");
    await readings(6, MINUTE / 2, null);
    expect(lines.slice(1)).toEqual([
      "WARN  service fetch error host=192.168.1.20:8989 integration=sonarr reason=Sign-in refused",
      "INFO  service answers again host=192.168.1.20:8989 integration=sonarr after=6m",
    ]);
    // Nor when it's off again, and back.
    lines.length = 0;
    await readings(6, MINUTE / 2, "HTTP 500");
    await readings(6, MINUTE / 2, "Connection refused", { dead: true });
    await readings(6, MINUTE / 2, null);
    expect(lines).toEqual([
      "WARN  service fetch error host=192.168.1.20:8989 integration=sonarr reason=HTTP 500",
      "WARN  service fetch error host=192.168.1.20:8989 reason=Connection refused",
      "INFO  service answers again host=192.168.1.20:8989 after=6m",
    ]);
  });

  it("says no more of an address than its host, and nothing it signs in with", async () => {
    const said = async (error: string) => {
      lines.length = 0;
      await load();
      await wholeReading(URL_AT, { integration: "nas" }, () => Promise.reject(new Error(error)), ["truenas_admin", "", "1-key"]).catch(() => undefined);
      return lines[0].replace(/.*reason=/, "");
    };
    expect(await said("This address sends CtrlCenter on to http://me:pw@tower.lan/login/a1b2c3?t=9, not to Unraid's API")).toBe("This address sends CtrlCenter on to http://tower.lan, not to Unraid's API");
    expect(await said("This address has a page's path after it (/a1b2c3/0): use Home Assistant's address alone, such as http://ha.lan:8123")).toBe(
      "This address has a page's path after it: use Home Assistant's address alone, such as http://ha.lan:8123"
    );
    expect(await said("Invalid API key, or it isn't truenas_admin's")).toBe("Invalid API key, or it isn't …'s");
    expect(await said("Unraid said: no such key 1-key")).toBe("Unraid said: no such key …");
  });

  // Behind one proxy, each at its own path.
  it("is told from the others at its address, and isn't over because one of them is read", async () => {
    for (let i = 0; i < 10; i++) {
      await reading("HTTP 502");
      await reading("HTTP 502", { whose: { widget: "nas" } });
      pass(5 * MINUTE);
      await reading(null, { whose: { integration: "radarr" } });
      pass(1000);
    }
    expect(lines).toEqual([
      "WARN  service fetch error host=192.168.1.20:8989 integration=sonarr reason=HTTP 502",
      "WARN  service fetch error host=192.168.1.20:8989 widget=nas reason=HTTP 502",
    ]);
  });

  it.each([
    ["off", { dead: true }],
    ["answering with an error", {}],
  ])("is over at its new address, where the old one was %s", async (_, how) => {
    await readings(121, MINUTE / 2, "Connection refused", how);
    lines.length = 0;
    await readings(6, MINUTE / 2, null, { url: "http://nas.lan:8989/?apikey=secret" });
    expect(lines).toEqual(["INFO  service answers again host=nas.lan:8989 integration=sonarr after=1h 1m"]);
    // Nothing's left of the old one, for whatever's read there next.
    readFailed("service", URL_AT, refused());
    expect(lines).toHaveLength(2);
  });
});
