import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type LiteConfig, fillBody, forgetLiteSessions, formatLiteValue, getLiteSnapshot, isOlder, mapLiteSnapshot, probeLite, requestUrl, setLiteSignOutGrace } from "./lite";
import { insecureHttpsRequest } from "./http";
import { LITE_CATALOG } from "./catalog";
import { liteDefinitionSchema, type LiteDefinition, type LiteDefinitionInput } from "./catalog/schema";
import { parseLitePath, readPath, reduceValues, parseTest, passes } from "./lite-path";

// The self-signed path's request, stood in for (the rest of ./http is real).
vi.mock("./http", async (original) => ({ ...(await original<typeof import("./http")>()), insecureHttpsRequest: vi.fn() }));

// The integration definitions' engine (#755): each auth style sends its
// credentials as the definition says, and only to the saved service.

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
let answer: (call: Call) => Response | Promise<Response>;
let calls: Call[];

beforeEach(() => {
  calls = [];
  forgetLiteSessions();
  // Ended sessions are signed out at once here, not after the grace.
  setLiteSignOutGrace(0);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const call = {
      url: String(url),
      method: init.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: typeof init.body === "string" ? init.body : undefined,
    };
    calls.push(call);
    return answer(call);
  });
});
afterEach(() => vi.unstubAllGlobals());

const cfg = { url: "http://svc.lan:8080", username: "u", password: "p", apiKey: "k3y", allowInsecureTls: false };
const ok = (body: unknown, headers: Record<string, string> = {}) => Response.json(body, { headers });

const def = (over: Partial<LiteDefinitionInput>): LiteDefinition =>
  liteDefinitionSchema.parse({
    id: "test",
    label: "Test",
    tagline: "A test",
    icon: "test",
    group: "Network",
    intro: "x",
    placeholder: "http://x",
    credentials: "apiKey",
    images: ["test"],
    liveMs: 30_000,
    requests: { main: { path: "/api/stats" } },
    probe: { from: "main", expect: "$.n", version: "$.v" },
    fields: [{ label: "N", from: "main", path: "$.n" }],
    ...over,
  });

// Run a made-up definition through the engine by standing it in for one in
// the catalogue.
async function run(d: LiteDefinition, c: LiteConfig = cfg) {
  const saved = LITE_CATALOG.immich;
  LITE_CATALOG.immich = d;
  try {
    return await getLiteSnapshot("immich", c);
  } finally {
    LITE_CATALOG.immich = saved;
  }
}

describe("auth styles", () => {
  it("none sends nothing", async () => {
    answer = () => ok({ n: 1 });
    await run(def({ credentials: "none", auth: { type: "none" } }));
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(calls[0].url).toBe("http://svc.lan:8080/api/stats");
  });

  it("header sends the key in the named header", async () => {
    answer = () => ok({ n: 1 });
    await run(def({ auth: { type: "header", name: "X-Api-Key" } }));
    expect(calls[0].headers["x-api-key"]).toBe("k3y");
  });

  it("query sends the key as a parameter", async () => {
    answer = () => ok({ n: 1 });
    await run(def({ auth: { type: "query", name: "apikey" } }));
    expect(new URL(calls[0].url).searchParams.get("apikey")).toBe("k3y");
  });

  it("bearer sends Authorization: Bearer", async () => {
    answer = () => ok({ n: 1 });
    await run(def({ auth: { type: "bearer" } }));
    expect(calls[0].headers.authorization).toBe("Bearer k3y");
  });

  it("basic sends the login, and nothing without a username", async () => {
    answer = () => ok({ n: 1 });
    const d = def({ credentials: "userPass", auth: { type: "basic" } });
    await run(d);
    expect(calls[0].headers.authorization).toBe(`Basic ${Buffer.from("u:p").toString("base64")}`);
    await run(d, { ...cfg, username: "" });
    expect(calls[1].headers.authorization).toBeUndefined();
  });

  it("session signs in once, sends the token, and signs in again when refused", async () => {
    let sid = "one";
    answer = (call) => {
      if (call.url.endsWith("/api/auth")) return ok({ session: { valid: true, sid } });
      return call.headers["x-ftl-sid"] === sid ? ok({ n: 1 }) : new Response("", { status: 401 });
    };
    const d = def({
      auth: {
        type: "session",
        login: { path: "/api/auth", body: { password: "{apiKey}" }, token: { path: "$.session.sid", header: "X-FTL-SID" } },
      },
    });
    await run(d);
    await run(d);
    expect(calls.filter((c) => c.url.endsWith("/api/auth"))).toHaveLength(1);
    expect(JSON.parse(calls[0].body!)).toEqual({ password: "k3y" });
    sid = "two"; // the session expired
    const snap = await run(d);
    expect(snap.fields[0].value).toBe("1");
    expect(calls.filter((c) => c.url.endsWith("/api/auth"))).toHaveLength(2);
  });

  it("session keeps a cookie when no token is named, and checks the reply says yes", async () => {
    answer = (call) => {
      const body = call.body ? JSON.parse(call.body) : {};
      if (body.method === "auth.login") return ok({ result: body.params[0] === "k3y" }, { "set-cookie": "_session_id=abc; Path=/json" });
      return call.headers.cookie === "_session_id=abc" ? ok({ n: 2 }) : new Response("", { status: 403 });
    };
    const d = def({
      auth: { type: "session", login: { path: "/json", body: { method: "auth.login", params: ["{apiKey}"] }, ok: { path: "$.result", test: "== true" } } },
      requests: { main: { path: "/json", method: "POST", body: { method: "web.update_ui" } } },
    });
    expect((await run(d)).fields[0].value).toBe("2");
    forgetLiteSessions();
    await expect(run(d, { ...cfg, apiKey: "wrong" })).rejects.toThrow("Sign-in refused");
  });

  it("answers a 409 that names a session header, once", async () => {
    answer = (call) =>
      call.headers["x-transmission-session-id"] === "s1"
        ? ok({ n: 3 })
        : new Response("", { status: 409, headers: { "X-Transmission-Session-Id": "s1" } });
    const d = def({ credentials: "userPass", auth: { type: "basic" }, csrfHeader: "X-Transmission-Session-Id" });
    expect((await run(d)).fields[0].value).toBe("3");
    expect(calls).toHaveLength(2);
  });

  // Transmission 4.1 says it speaks JSON-RPC 2.0 on its 409; an older one
  // doesn't, and gets the body it takes.
  it("sends the newer body when the challenge's version header says so, and the older one otherwise", async () => {
    const d = def({
      credentials: "userPass",
      auth: { type: "basic" },
      csrfHeader: "X-Transmission-Session-Id",
      newerFrom: { header: "X-Transmission-Rpc-Version", major: 6 },
      requests: { main: { path: "/rpc", method: "POST", body: { jsonrpc: "2.0", method: "session_stats", id: 1 }, olderBody: { method: "session-stats" } } },
      fields: [{ label: "N", from: "main", path: ["$.result.n", "$.arguments.n"] }],
      probe: { from: "main", expect: ["$.result", "$.arguments"] },
    });
    const server = (version: string | null) => (call: { headers: Record<string, string>; body?: string }) => {
      if (call.headers["x-transmission-session-id"] !== "s1") {
        return new Response("", { status: 409, headers: { "X-Transmission-Session-Id": "s1", ...(version ? { "X-Transmission-Rpc-Version": version } : {}) } });
      }
      const body = JSON.parse(call.body ?? "{}");
      return body.jsonrpc === "2.0" ? ok({ jsonrpc: "2.0", id: body.id, result: { n: 6 } }) : ok({ result: "success", arguments: { n: 4 } });
    };
    answer = server("6.0.1");
    expect((await run(d)).fields[0].value).toBe("6");
    forgetLiteSessions();
    answer = server(null);
    expect((await run(d)).fields[0].value).toBe("4");
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ method: "session-stats" });
  });

  it("reads a version header's major number", () => {
    expect(isOlder({ major: 6 }, "6.0.1")).toBe(false);
    expect(isOlder({ major: 6 }, "7.2.0")).toBe(false);
    expect(isOlder({ major: 6 }, "5.4.0")).toBe(true);
    expect(isOlder({ major: 6 }, null)).toBe(true);
    expect(isOlder({ major: 6 }, "abc")).toBe(true);
  });

  it("refuses a redirect to another host, so the key stays with the service", async () => {
    answer = (call) => (call.url.startsWith("http://svc.lan") ? new Response(null, { status: 302, headers: { location: "http://elsewhere.example/x" } }) : ok({ n: 1 }));
    await expect(run(def({ auth: { type: "header", name: "X-Api-Key" } }))).rejects.toThrow("Redirected to another host");
    expect(calls.every((c) => c.url.startsWith("http://svc.lan"))).toBe(true);
  });

  it("says a refused key in plain words", async () => {
    answer = () => new Response("", { status: 401 });
    await expect(run(def({ auth: { type: "header", name: "X-Api-Key" } }))).rejects.toThrow("Sign-in refused — check the API key");
  });
});

describe("requests", () => {
  it("joins paths to the saved address, or to its origin with the page's name", () => {
    expect(requestUrl("http://k.lan:3001/status/home/", "/api/status-page/heartbeat/{slug}", true, { slugAfter: "status" })).toBe(
      "http://k.lan:3001/api/status-page/heartbeat/home"
    );
    expect(requestUrl("http://h.lan/pihole/", "/api/stats", false)).toBe("http://h.lan/pihole/api/stats");
    expect(() => requestUrl("ftp://h", "/x", false)).toThrow("Set a valid http(s) URL");
  });

  it("leaves an optional request's fields empty when it fails, and fails on a required one", async () => {
    answer = (call) => (call.url.endsWith("/opt") ? new Response("", { status: 500 }) : ok({ n: 1 }));
    const d = def({
      requests: { main: { path: "/api/stats" }, extra: { path: "/opt", optional: true } },
      fields: [
        { label: "N", from: "main", path: "$.n" },
        { label: "E", from: "extra", path: "$.e" },
      ],
    });
    expect((await run(d)).fields.map((f) => f.value)).toEqual(["1", null]);
    answer = () => new Response("", { status: 500 });
    await expect(run(d)).rejects.toThrow("HTTP 500");
  });

  it("probes with a fresh sign-in, names the version, and asks whether it's the right service", async () => {
    const saved = LITE_CATALOG.immich;
    LITE_CATALOG.immich = def({ label: "Immich" });
    try {
      answer = () => ok({ n: 1, v: "1.2.3" });
      expect(await probeLite("immich", cfg)).toEqual({ ok: true, detail: "Immich 1.2.3" });
      answer = () => ok({ other: true });
      expect(await probeLite("immich", cfg)).toEqual({ ok: false, error: "Is the URL an Immich?" });
    } finally {
      LITE_CATALOG.immich = saved;
    }
  });
});

describe("reading values", () => {
  const data = {
    items: [
      { status: "up", cpu: 10 },
      { status: "down", cpu: 50 },
      { status: "up", cpu: "30" },
    ],
    beats: { "1": [{ s: 1 }, { s: 0 }], "2": [{ s: 1 }] },
  };
  const read = (p: string, reduce?: "count" | "sum" | "max" | "min" | "first", where?: string) => {
    const steps = parseLitePath(p);
    if ("error" in steps) throw new Error(steps.error);
    const w = where ? parseTest(where) : null;
    return reduceValues(readPath(data, steps), reduce, w && !("error" in w) ? w : null);
  };

  it("counts, adds, and takes the largest", () => {
    expect(read("$.items[*].status", "count", '== "up"')).toBe(2);
    expect(read("$.items[*].cpu", "max")).toBe(50);
    expect(read("$.items[*].cpu", "sum")).toBe(90);
    expect(read("$.beats.*[-1].s", "count", "== 0")).toBe(1);
    expect(read("$.beats.*[-1].s", "count", "== 1")).toBe(1);
    expect(read("$.beats.*", "count")).toBe(2);
    expect(read("$.items[1].status")).toBe("down");
    expect(read("$.missing")).toBeUndefined();
    expect(read("$.missing[*]", "count")).toBe(0);
  });

  it("formats numbers for a tile", () => {
    expect(formatLiteValue(15.43, "percent", 1)).toBe("15.4%");
    expect(formatLiteValue(48211, "compact")).toBe("48k");
    expect(formatLiteValue(9876, "compact")).toBe("9876");
    expect(formatLiteValue(1284903, "compact")).toBe("1.3M");
    expect(formatLiteValue(912_400_000, "bits")).toBe("912 Mbps");
    expect(formatLiteValue(1234, "number")).toBe("1,234");
    expect(formatLiteValue("Bob", "number")).toBeNull();
    expect(formatLiteValue(38, "celsius")).toBe("38 °C");
  });

  it("turns the rules that trip into what the tile says", () => {
    const d = def({
      fields: [{ label: "Blocked", from: "main", path: "$.p", format: "percent" }],
      health: [
        { from: "main", path: "$.items[*].status", reduce: "count", where: '== "down"', test: "> 0", says: "{n} {system is|systems are} down" },
        { from: "main", path: "$.blocking", test: '== "disabled"', says: "Blocking is off" },
      ],
    });
    const snap = mapLiteSnapshot(d, { main: { ...data, p: 25, blocking: "enabled" } });
    expect(snap.trouble).toEqual([{ rule: 0, text: "1 system is down" }]);
    expect(snap.share).toBe(0.25);
  });
});

// Review fixes on #755.
describe("sign-in bodies", () => {
  it("fill credentials in one pass, as typed", () => {
    const filled = fillBody({ a: "{username}:{password}", b: ["{apiKey}"] }, { ...cfg, username: "u{password}", password: "pa$$w{apiKey}$&", apiKey: "$1" });
    expect(filled).toEqual({ a: "u{password}:pa$$w{apiKey}$&", b: ["$1"] });
  });
});

describe("sessions", () => {
  const session = (over: Record<string, unknown> = {}) =>
    def({
      auth: {
        type: "session",
        login: { path: "/login", body: { p: "{apiKey}" }, token: { path: "$.sid", header: "X-Sid" }, ...over },
      },
    });

  it("sign in again when a 2xx reply says the session is over", async () => {
    let sid = 0;
    answer = (call) => {
      if (call.url.endsWith("/login")) return ok({ sid: `s${++sid}` });
      return call.headers["x-sid"] === "s2" ? ok({ n: 5 }) : ok({ error: { code: 1 } });
    };
    const d = session({ expired: { path: "$.error.code", test: "== 1" } });
    expect((await run(d)).fields[0].value).toBe("5");
  });

  it("are replaced past their age, the old one ended", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let sid = 0;
      answer = (call) =>
        call.url.endsWith("/login") && call.method === "POST"
          ? ok({ sid: `s${++sid}` })
          : call.method === "DELETE"
            ? new Response(null, { status: 204 })
            : ok({ n: 1 });
      const d = session({ maxAgeMinutes: 5, logout: { path: "/login", method: "DELETE" } });
      await run(d);
      await run(d);
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
      vi.setSystemTime(Date.now() + 6 * 60_000);
      await run(d);
      await new Promise((r) => setImmediate(r));
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
      expect(calls.find((c) => c.method === "DELETE")?.headers["x-sid"]).toBe("s1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("share one sign-in between requests that start together", async () => {
    answer = (call) => (call.url.endsWith("/login") ? ok({ sid: "s" }) : ok({ n: 1 }));
    const d = session();
    await Promise.all([run(d), run(d), run(d)]);
    expect(calls.filter((c) => c.url.endsWith("/login"))).toHaveLength(1);
  });

  it("Test connection ends the session it opened", async () => {
    answer = (call) =>
      call.url.endsWith("/login") && call.method === "POST"
        ? ok({ sid: "probe" })
        : call.method === "DELETE"
          ? new Response(null, { status: 204 })
          : ok({ n: 1 });
    const saved = LITE_CATALOG.immich;
    LITE_CATALOG.immich = session({ logout: { path: "/login", method: "DELETE" } });
    try {
      expect(await probeLite("immich", cfg)).toMatchObject({ ok: true });
    } finally {
      LITE_CATALOG.immich = saved;
    }
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", headers: { "x-sid": "probe" } });
  });

  it("take the statuses a definition says mean a wrong password as refused", async () => {
    answer = () => new Response("{}", { status: 400 });
    await expect(run(session({ refused: [400] }))).rejects.toThrow("Sign-in refused — check the API key");
  });
});

// The second review of #755: one session per service at a time, each ended
// once, and what requests learn kept.
describe("one session per service", () => {
  const logins = () => calls.filter((c) => c.url.endsWith("/login") && c.method === "POST").length;
  const ended = () => calls.filter((c) => c.method === "DELETE").map((c) => c.headers["x-sid"]);
  const twoRequests = (over: Record<string, unknown> = {}) =>
    def({
      auth: {
        type: "session",
        login: { path: "/login", body: { p: "{apiKey}" }, token: { path: "$.sid", header: "X-Sid" }, logout: { path: "/login", method: "DELETE" }, ...over },
      },
      requests: { a: { path: "/a" }, b: { path: "/b" } },
      probe: { from: "a", expect: "$.n" },
      fields: [
        { label: "A", from: "a", path: "$.n" },
        { label: "B", from: "b", path: "$.n" },
      ],
    });

  it("uses a renewal that finished before a later refusal, rather than signing in again", async () => {
    let sid = 0;
    const live = () => `s${sid}`;
    answer = async (call) => {
      if (call.method === "DELETE") return new Response(null, { status: 204 });
      if (call.url.endsWith("/login")) return ok({ sid: `s${++sid}` });
      // /b answers after /a's renewal is done.
      if (call.url.endsWith("/b")) await new Promise((r) => setTimeout(r, 20));
      return call.headers["x-sid"] === live() && sid > 1 ? ok({ n: 1 }) : new Response("", { status: 401 });
    };
    const snap = await run(twoRequests());
    expect(snap.fields.map((f) => f.value)).toEqual(["1", "1"]);
    expect(logins()).toBe(2);
    expect(ended()).toEqual(["s1"]);
  });

  it("keeps the API path each request found, whichever request answered last", async () => {
    answer = (call) => (call.url.includes("/api/5/") ? new Response("", { status: 404 }) : ok({ n: 1 }));
    const d = def({
      credentials: "none",
      probe: { from: "a", expect: "$.n" },
      requests: {
        a: { path: "/api/5/a", alternates: ["/api/4/a"] },
        b: { path: "/api/5/b", alternates: ["/api/4/b"] },
        c: { path: "/api/5/c", alternates: ["/api/4/c"] },
      },
      fields: [
        { label: "A", from: "a", path: "$.n" },
        { label: "B", from: "b", path: "$.n" },
        { label: "C", from: "c", path: "$.n" },
      ],
    });
    await run(d);
    calls = [];
    await run(d);
    expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual(["/api/4/a", "/api/4/b", "/api/4/c"]);
  });

  it("keeps the old session when a renewal fails, and ends it when one succeeds", async () => {
    // s1 is refused, the renewal after it can't sign in, and the next one
    // gets s2.
    let attempts = 0;
    let sid = 0;
    answer = (call) => {
      if (call.method === "DELETE") return new Response(null, { status: 204 });
      if (call.url.endsWith("/login")) return ++attempts === 2 ? new Response("", { status: 500 }) : ok({ sid: `s${++sid}` });
      return call.headers["x-sid"] === "s2" ? ok({ n: 1 }) : new Response("", { status: 401 });
    };
    const d = session({ logout: { path: "/login", method: "DELETE" } });
    await expect(run(d)).rejects.toThrow("Sign-in failed: HTTP 500");
    expect(ended()).toEqual([]);
    expect((await run(d)).fields[0].value).toBe("1");
    expect(ended()).toEqual(["s1"]);
  });

  it("ends the session of credentials since edited", async () => {
    answer = (call) =>
      call.method === "DELETE" ? new Response(null, { status: 204 }) : call.url.endsWith("/login") ? ok({ sid: `for-${JSON.parse(call.body!).p}` }) : ok({ n: 1 });
    const d = session({ logout: { path: "/login", method: "DELETE" } });
    await run(d, { ...cfg, apiKey: "old" });
    await run(d, { ...cfg, apiKey: "new" });
    expect(ended()).toEqual(["for-old"]);
  });

  // #855: two Beszel users at one address signed each other out.
  it("keeps a session for each integration at the same address", async () => {
    answer = (call) =>
      call.method === "DELETE" ? new Response(null, { status: 204 }) : call.url.endsWith("/login") ? ok({ sid: `for-${JSON.parse(call.body!).p}` }) : ok({ n: 1 });
    const d = session({ logout: { path: "/login", method: "DELETE" } });
    for (let i = 0; i < 2; i++) {
      await run(d, { ...cfg, id: "beszel", apiKey: "ann" });
      await run(d, { ...cfg, id: "beszel-2", apiKey: "bob" });
    }
    expect(logins()).toBe(2);
    expect(ended()).toEqual([]);
  });

  it("ends the oldest session when there are too many to keep", async () => {
    answer = (call) =>
      call.method === "DELETE" ? new Response(null, { status: 204 }) : call.url.endsWith("/login") ? ok({ sid: new URL(call.url).hostname }) : ok({ n: 1 });
    const d = session({ logout: { path: "/login", method: "DELETE" } });
    for (let i = 0; i <= 100; i++) await run(d, { ...cfg, url: `http://h${i}.lan` });
    expect(ended()).toEqual(["h0.lan"]);
  });

  function session(over: Record<string, unknown> = {}) {
    return def({
      auth: { type: "session", login: { path: "/login", body: { p: "{apiKey}" }, token: { path: "$.sid", header: "X-Sid" }, ...over } },
    });
  }
});

describe("a health rule's reply that doesn't hold what it reads", () => {
  it("is unread, while a count of nothing is 0", () => {
    const d = def({
      health: [
        { from: "main", path: "$.result.connected", test: "== false", says: "Not connected" },
        { from: "main", path: "$.result.items[*]", reduce: "count", test: "> 0", says: "{n} items" },
      ],
    });
    const snap = mapLiteSnapshot(d, { main: { result: null, error: { code: 2 } } });
    expect(snap.unread).toEqual([0]);
    expect(snap.trouble).toEqual([]);
  });
});

describe("Uptime Kuma's addresses", () => {
  const kuma = { slugAfter: "status", slugMissing: "Use a status page's address, …/status/<name>" };
  it("keeps a proxy's subpath, and takes a stray % as typed", () => {
    expect(requestUrl("https://proxy.lan/kuma/status/home", "/api/status-page/heartbeat/{slug}", true, kuma)).toBe(
      "https://proxy.lan/kuma/api/status-page/heartbeat/home"
    );
    expect(requestUrl("http://k.lan/status/50%", "/api/status-page/heartbeat/{slug}", true, kuma)).toBe("http://k.lan/api/status-page/heartbeat/50%25");
  });
});

describe("a self-signed https service", () => {
  it("reads the 409's session header there too", async () => {
    let n = 0;
    vi.mocked(insecureHttpsRequest).mockImplementation(async (_url, init) => {
      n++;
      const pass = init?.headers?.["X-Transmission-Session-Id"] === "s1";
      return {
        status: pass ? 200 : 409,
        ok: pass,
        setCookie: [],
        header: (name: string) => (name.toLowerCase() === "x-transmission-session-id" ? "s1" : null),
        text: pass ? '{"n": 4}' : "",
      };
    });
    const d = def({ credentials: "userPass", auth: { type: "basic" }, csrfHeader: "X-Transmission-Session-Id" });
    expect((await run(d, { ...cfg, url: "https://t.lan", allowInsecureTls: true })).fields[0].value).toBe("4");
    expect(n).toBe(2);
  });
});

describe("older versions and page addresses", () => {
  it("try an alternate path on a 404, and keep the one that answers", async () => {
    answer = (call) => (call.url.endsWith("/api/5/x") ? new Response("", { status: 404 }) : ok({ data: [{ p: 3 }] }));
    const d = def({
      credentials: "none",
      requests: { main: { path: "/api/5/x", alternates: ["/api/4/x"] } },
      fields: [{ label: "P", from: "main", path: ["$.nope[*].p", "$.data[*].p"], reduce: "max" }],
    });
    expect((await run(d)).fields[0].value).toBe("3");
    await run(d);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/api/5/x", "/api/4/x", "/api/4/x"]);
  });

  it("refuse an address that names no page, in the definition's words", () => {
    const kuma = { slugAfter: "status", slugMissing: "Use a status page's address, …/status/<name>" };
    expect(() => requestUrl("http://k.lan:3001", "/api/status-page/heartbeat/{slug}", true, kuma)).toThrow("Use a status page's address");
    expect(requestUrl("http://k.lan:3001/status/home", "/api/status-page/heartbeat/{slug}", true, kuma)).toBe(
      "http://k.lan:3001/api/status-page/heartbeat/home"
    );
  });
});

describe("tests on values", () => {
  it("read flags by bits, and a path inside each value", () => {
    const mask = parseTest("& 3");
    const kept = parseTest(".archived != true");
    if ("error" in mask || "error" in kept) throw new Error("parse");
    expect([0, 1, 2, 8, 9].filter((v) => passes(mask, v))).toEqual([1, 2, 9]);
    expect([{ archived: true }, { archived: false }, {}].filter((v) => passes(kept, v))).toHaveLength(2);
  });

  // #854: a failed drive that was pulled and archived kept Scrutiny red.
  it("count a value only when it passes every test", () => {
    const drive = (device_status: number, archived: boolean) => ({ device: { device_status, archived }, smart: { temp: 30 } });
    const summary = { data: { summary: { a: drive(1, true), b: drive(0, false), c: drive(2, false) } } };
    const scrutiny = LITE_CATALOG.scrutiny;
    const snap = mapLiteSnapshot(scrutiny, { summary });
    expect(snap.fields.slice(0, 2).map((f) => f.value)).toEqual(["1", "2"]);
    expect(snap.trouble).toHaveLength(1);
    const healthy = { data: { summary: { a: drive(1, true), b: drive(0, false) } } };
    expect(mapLiteSnapshot(scrutiny, { summary: healthy }).trouble).toEqual([]);
  });

  it("leave a rule whose request didn't answer unread", () => {
    const d = def({
      requests: { main: { path: "/a" }, extra: { path: "/b", optional: true } },
      health: [
        { from: "main", path: "$.n", test: "> 0", says: "Main" },
        { from: "extra", path: "$.e", test: "> 0", says: "Extra" },
      ],
    });
    const snap = mapLiteSnapshot(d, { main: { n: 1 }, extra: undefined });
    expect(snap.trouble).toEqual([{ rule: 0, text: "Main" }]);
    expect(snap.unread).toEqual([1]);
  });
});
