import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type LiteConfig,
  addWhich,
  fillBody,
  forgetLiteCounters,
  forgetLiteSessions,
  getLiteSnapshot,
  isOlder,
  liteRateBook,
  mapLitePage,
  mapLiteSnapshot,
  probeLite,
  readMeasure,
  requestUrl,
  setLiteRateMinGap,
  setLiteRateWarmup,
  setLiteSignOutGrace,
} from "./lite";
import { formatLiteValue } from "./lite-format";
import { parsePrometheus } from "./prometheus";
import { insecureHttpsRequest } from "./http";
import { log } from "../log";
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

  // #1419: Navidrome's, whose API would take them in the address too.
  it("form sends the login in each request's body, and never in its address", async () => {
    answer = () => ok({ n: 1 });
    const d = def({ credentials: "userPass", auth: { type: "form", fields: { u: "{username}", p: "{password}", f: "json" } }, requests: { main: { path: "/rest", method: "POST" } } });
    await run(d, { ...cfg, password: "a&b=c {username}" });
    expect(calls).toMatchObject([{ url: "http://svc.lan:8080/rest", method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } }]);
    expect([...new URLSearchParams(calls[0].body!)]).toEqual([["u", "u"], ["p", "a&b=c {username}"], ["f", "json"]]);
    // Its own words for a wrong one come with a 200.
    answer = () => ok({ error: { code: 40, message: "u and p are wrong" } });
    await expect(run({ ...d, refused: { path: "$.error.code", test: "in [10, 40]" } })).rejects.toThrow("Sign-in refused — check the username and password");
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

  // #1419: FreshRSS's sign-in.
  it("session signs in with a web form, and reads a reply of lines", async () => {
    answer = (call) => (call.url.endsWith("/login") ? new Response("SID=a/1\nLSID=null\nAuth=a/1=\n") : call.headers.authorization === "Login auth=a/1=" ? ok({ n: 1 }) : new Response("", { status: 401 }));
    const d = def({
      credentials: "userPass",
      auth: {
        type: "session",
        login: {
          path: "/login",
          form: true,
          body: { Email: "{username}", Passwd: "{password}" },
          lines: true,
          token: { path: "$.Auth", header: "Authorization", prefix: "Login auth=" },
          off: { status: 503, says: "Its API is off" },
        },
      },
    });
    expect((await run(d, { ...cfg, password: "a&b=c é" })).fields[0].value).toBe("1");
    expect(calls[0].headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect([...new URLSearchParams(calls[0].body!)]).toEqual([["Email", "u"], ["Passwd", "a&b=c é"]]);
    forgetLiteSessions();
    answer = () => new Response("Service Unavailable!", { status: 503 });
    await expect(run(d)).rejects.toThrow("Its API is off");
    answer = () => new Response("Unauthorized!", { status: 401 });
    await expect(run(d)).rejects.toThrow("check the username and password");
    // One that has a password of its own for this (FreshRSS's), by its name.
    await expect(run({ ...d, passwordLabel: "API password" })).rejects.toThrow("Sign-in refused — check the username and API password");
    await expect(run({ ...d, passwordLabel: "API password" }, { ...cfg, username: "", password: "" })).rejects.toThrow("It asks for a sign-in: add its username and API password");
    // Another app's sign-in page, answered to anything.
    answer = () => new Response("<!doctype html>\n<title>Sign in</title>");
    await expect(run(d)).rejects.toThrow("Is the URL a Test?");
  });

  // What a form holds is in no address, no error and no line of the log,
  // whatever comes back: refused, broken, not the service, or nothing at all.
  it.each([
    ["a sign-in's form", { type: "session", login: { path: "/rest", form: true, body: { Email: "{username}", Passwd: "{password}" }, lines: true, token: { path: "$.Auth", header: "Authorization" } } }],
    ["each request's form", { type: "form", fields: { Email: "{username}", Passwd: "{password}" } }],
  ] as const)("keeps what %s holds out of errors and the log", async (_, auth) => {
    const logged: string[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) vi.spyOn(log, level).mockImplementation((...said) => void logged.push(JSON.stringify(said)));
    const shown: string[] = [];
    const d = def({ credentials: "userPass", auth, requests: { main: { path: "/rest", method: "POST" } } });
    const mine = { ...cfg, username: "someone", password: "s3cret & more" };
    const form = "Email=someone&Passwd=s3cret+%26+more";
    const answers = [
      () => new Response(form, { status: 401 }),
      () => new Response(form, { status: 500 }),
      () => new Response(form),
      () => Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") })),
    ];
    for (answer of answers) {
      const error = await run(d, mine).then(() => null, (e: unknown) => e as Error);
      expect(error).toBeInstanceOf(Error);
      shown.push(error!.message);
    }
    expect(calls.map((c) => c.body)).toEqual(answers.map(() => form));
    expect(calls.every((c) => c.url === "http://svc.lan:8080/rest")).toBe(true);
    expect(logged.join()).toContain("svc.lan");
    expect([...shown, ...logged].join("\n")).not.toMatch(/s3cret|someone/);
    vi.restoreAllMocks();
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
    // Left blank, it asks for one rather than to check it (#1116's try-out).
    await expect(run(def({ auth: { type: "header", name: "X-Api-Key" } }), { ...cfg, apiKey: "" })).rejects.toThrow("It asks for an API key: add one");
    const basic = def({ credentials: "userPass", auth: { type: "basic" } });
    await expect(run(basic)).rejects.toThrow("Sign-in refused — check the username and password");
    await expect(run(basic, { ...cfg, username: "", password: "" })).rejects.toThrow("It asks for a sign-in: add its username and password");
  });

  // Technitium answers a wrong token with 200 and "invalid-token" (#1131).
  it("takes a 2xx that the definition says is a refusal as one, whatever the style", async () => {
    const d = def({ auth: { type: "query", name: "token" }, refused: { path: "$.status", test: '== "invalid-token"' } });
    answer = (call) => ok(call.url.includes("token=k3y") ? { status: "ok", n: 4 } : { status: "invalid-token" });
    expect((await run(d)).fields[0].value).toBe("4");
    await expect(run(d, { ...cfg, apiKey: "wrong" })).rejects.toThrow("Sign-in refused — check the API key");
    // Without the rule, the same reply isn't the service's answer.
    await expect(run(def({ auth: { type: "query", name: "token" } }), { ...cfg, apiKey: "wrong" })).rejects.toThrow("Is the URL a Test?");
  });
});

describe("Test connection, with what's behind the service out", () => {
  it("says that PeaNUT answers and its UPS server doesn't", async () => {
    const cfg = { type: "peanut", url: "http://peanut.lan:8080", username: "admin", password: "pw", apiKey: "", insecureTls: false } as unknown as LiteConfig;
    answer = (call) => (call.url.endsWith("/info") ? ok({ name: "peanut", version: "6.5.0" }) : new Response(null, { status: 500 }));
    expect(await probeLite("peanut", cfg)).toEqual({ ok: false, error: expect.stringMatching(/^PeaNUT answers, but can't reach your UPS server: /) });
    answer = () => new Response(null, { status: 500 });
    expect(await probeLite("peanut", cfg)).toEqual({ ok: false, error: "HTTP 500" });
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

  // #1081: what's new in a Lidarr since a week ago.
  it("asks for what's new since a week ago", () => {
    vi.useFakeTimers({ now: new Date("2027-01-08T12:30:00Z") });
    try {
      expect(requestUrl("http://l.lan", "/api/v1/history/since?date={weekAgo}", false)).toBe("http://l.lan/api/v1/history/since?date=2027-01-01T12%3A30%3A00.000Z");
    } finally {
      vi.useRealTimers();
    }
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

  // #1503: PeaNUT with Network UPS Tools out, as 6.5.0 answered then.
  it("tells what's behind a service being out from the service itself", async () => {
    const d = def({
      requests: { main: { path: "/api/list", out: "It answers, but can't reach its server" }, info: { path: "/api/info", optional: true } },
      probe: { from: "main", expect: "$[0].n", version: "$.v", versionFrom: "info" },
      fields: [{ label: "N", from: "main", path: "$[*].n", reduce: "max" }],
      health: [
        { from: "main", path: "$[*]", reduce: "count", where: ".n > 5", test: "> 0", says: "{n} are high" },
        { from: "main.out", path: "$", test: "> 0", says: "It can't reach its server" },
      ],
    });
    const list = { ok: () => ok([{ n: 9 }]), out: () => new Response(null, { status: 500 }), late: () => Promise.reject(new DOMException("aborted", "AbortError")), refused: () => new Response("", { status: 401 }), gone: () => new Response("", { status: 404 }) };
    const with_ = (how: keyof typeof list, info: () => Response = () => ok({ v: "6.5.0" })) => (answer = (call) => (call.url.endsWith("/info") ? info() : list[how]()) as Response);

    with_("ok");
    expect((await run(d)).trouble.map((t) => t.rule)).toEqual([0]);
    for (const how of ["out", "late"] as const) {
      with_(how);
      // By an address, so that no name is looked up after the wait.
      const read = await run(d, { ...cfg, url: "http://127.0.0.1:8080" });
      expect([read.fields[0].value, read.trouble.map((t) => t.text), read.version], how).toEqual([null, ["It can't reach its server"], "6.5.0"]);
      // Whether some are high isn't known now, so it isn't over.
      expect(read.unread, how).toEqual([0]);
    }
    // The service itself: out too, or turning it away.
    with_("out", () => new Response("", { status: 502 }));
    await expect(run(d)).rejects.toThrow("HTTP 500");
    with_("refused");
    await expect(run(d)).rejects.toThrow("Sign-in refused");
    with_("gone");
    await expect(run(d)).rejects.toThrow("HTTP 404");
    expect(liteDefinitionSchema.safeParse({ ...d, probe: { from: "main", expect: "$[0].n" } }).success).toBe(false);
  });

  // #1131's try-out: JSON from something else at the address read as
  // connected, with its fields empty or made up.
  it("fails a reading whose answer isn't the service's, as Test connection would", async () => {
    const d = def({
      label: "Immich",
      requests: { main: { path: "/api/stats" }, who: { path: "/api/who" } },
      probe: { from: "who", expect: "$.v" },
    });
    answer = (call) => (call.url.endsWith("/who") ? ok({ v: "1" }) : ok({ n: 4 }));
    expect((await run(d)).fields[0].value).toBe("4");
    expect(calls.filter((c) => c.url.endsWith("/api/who"))).toHaveLength(1);
    answer = () => ok({ status: false, error: "API Key Incorrect" });
    await expect(run(d)).rejects.toThrow("Is the URL an Immich?");
  });

  // #1482: Gatus lists no endpoints until its first check is done, or with
  // suites alone, and read as something else.
  it("takes an empty list for a Gatus with nothing to show, and nothing else for one", async () => {
    answer = () => ok([]);
    expect(await probeLite("gatus", cfg)).toEqual({ ok: true, detail: "Gatus" });
    const empty = await getLiteSnapshot("gatus", cfg);
    expect(empty.fields.map((f) => f.value)).toEqual(["0", "0"]);
    // It says nothing of one that was failing: that's neither over nor new.
    expect([empty.trouble, empty.unread]).toEqual([[], [0]]);
    for (const other of [{}, [{ id: 1 }], null]) {
      answer = () => ok(other);
      expect(await probeLite("gatus", cfg)).toEqual({ ok: false, error: "Is the URL a Gatus?" });
    }
  });

  // #1368: Tdarr gives its status to anyone, so a wrong key passed.
  it("probes what wants the key too, where the service answers the rest to anyone", async () => {
    const saved = LITE_CATALOG.immich;
    LITE_CATALOG.immich = def({
      label: "Immich",
      requests: { main: { path: "/api/stats" }, who: { path: "/api/who" } },
      probe: { from: "who", expect: "$.v", version: "$.v", signedIn: "main" },
    });
    try {
      answer = (call) => (call.url.endsWith("/who") ? ok({ v: "1.2.3" }) : new Response("", { status: 401 }));
      expect((await probeLite("immich", cfg)).ok).toBe(false);
      answer = (call) => ok(call.url.endsWith("/who") ? { v: "1.2.3" } : { n: 1 });
      expect(await probeLite("immich", cfg)).toEqual({ ok: true, detail: "Immich 1.2.3" });
    } finally {
      LITE_CATALOG.immich = saved;
    }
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
    expect(formatLiteValue(9876, "compact")).toBe("9,876");
    expect(formatLiteValue(1284903, "compact")).toBe("1.3M");
    // Five characters at most, for the badge.
    expect(formatLiteValue(987_654_321, "compact")).toBe("988M");
    expect(formatLiteValue(99_940_000, "compact")).toBe("99.9M");
    expect(formatLiteValue(999_600_000, "compact")).toBe("1.0B");
    expect(formatLiteValue(123_456_789_012, "compact")).toBe("123B");
    expect(formatLiteValue(912_400_000, "bits")).toBe("912 Mbps");
    expect(formatLiteValue(1234, "number")).toBe("1,234");
    expect(formatLiteValue("Bob", "number")).toBeNull();
    expect(formatLiteValue(38, "celsius")).toBe("38 °C");
  });

  it("says how long ago a moment was, which has no number (#1166)", () => {
    const now = Date.UTC(2026, 11, 30, 12);
    const gotify = (messages: unknown[]) => mapLiteSnapshot(LITE_CATALOG.gotify, { newest: { messages }, applications: [{}, {}], clients: [{}] }, undefined, now).fields;
    expect(gotify([{ date: "2026-12-30T08:40:00Z", title: "Backup" }])).toEqual([
      { label: "Last message", value: "3h ago", number: null, since: true },
      { label: "Applications", value: "2", number: 2 },
      { label: "Clients", value: "1", number: 1 },
    ]);
    expect(gotify([])[0]).toEqual({ label: "Last message", value: null, number: null, since: true, note: "No messages yet" });
    // It isn't a number to add up or divide.
    expect(liteDefinitionSchema.safeParse({ ...LITE_CATALOG.gotify, fields: [{ label: "Last message", from: "newest", path: "$.messages[0].date", format: "since", scale: 2 }] }).success).toBe(false);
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
    // A counting rule says how many, so an alert can say when it grows (#1163).
    expect(snap.trouble).toEqual([{ rule: 0, text: "1 system is down", level: 1 }]);
    expect(mapLiteSnapshot(d, { main: { ...data, p: 25, blocking: "disabled" } }).trouble).toEqual([
      { rule: 0, text: "1 system is down", level: 1 },
      { rule: 1, text: "Blocking is off" },
    ]);
    expect(snap.share).toBe(0.25);
  });
});

// #1442: what a page has room for, and its card hasn't.
describe("what its page alone is given", () => {
  const thing = def({
    requests: { main: { path: "/main" }, which: { path: "/which" } },
    fields: [{ label: "Failing", from: "main", path: "$.failing" }],
    health: [
      { from: "main", path: "$.down[*]", reduce: "count", test: "> 0", says: "{n} down", names: "{name}" },
      { from: "main", path: "$.failing", test: "> 0", says: "{n} failing", which: { from: "which", path: "$[*]", where: ".ok == false", names: ["{name}: {why}", "{name}"] } },
    ],
    noted: [{ from: "main", path: "$.routine", test: "> 0", says: "{n} routine" }],
    listed: {
      title: "Things",
      from: "main",
      path: "$.all[*]",
      names: "{name}",
      is: [
        { where: ".up == true", says: "Up", tone: "up" },
        { where: ".up == false", says: "Down", tone: "down" },
      ],
    },
  });

  it("is everything a rule found, each name whole but for a log's length", () => {
    const names = [...Array.from({ length: 199 }, (_, i) => `n${i}`), "x".repeat(250), "y", "z"];
    const answers = { main: { down: names.map((name) => ({ name })), failing: 0 } };
    const { found } = mapLitePage(thing, answers);
    expect(found[0].names).toHaveLength(200);
    expect(found[0].names[199]).toBe("x".repeat(250));
    expect(found[0].more).toBe(2);
    // Its card and its alerts go by what they always did.
    expect(mapLiteSnapshot(thing, answers).trouble[0]).toMatchObject({ text: "202 down", names: "n0, n1, n2 and 199 more" });
    expect(mapLitePage(thing, { main: { down: [{ name: "w".repeat(999) }] } }).found[0].names[0]).toHaveLength(300);
  });

  it("is what's routine and everything it watches too, how each is", () => {
    const page = mapLitePage(thing, { main: { routine: 2, all: [{ name: "a", up: true }, { name: "b", up: false }, { name: "c" }, { up: true }] } });
    expect(page.noted).toEqual([{ rule: 0, text: "2 routine", names: [], more: 0 }]);
    expect(page.listed).toEqual({
      rows: [
        { name: "b", says: "Down", tone: "down" },
        { name: "a", says: "Up", tone: "up" },
        { name: "c", says: "Not checked yet", tone: "muted" },
        { name: "Without a name", says: "Up", tone: "up" },
      ],
      more: 0,
    });
    expect(mapLitePage(thing, { main: { routine: 0, all: [] } })).toEqual({ found: {}, noted: [] });
    // Where their names come from didn't answer, none of them says anything.
    expect(mapLitePage(thing, { main: { all: [{ up: true }, { up: false }] } }).listed).toBeUndefined();
  });

  // Its API has the reason in the result's own data (RunSpeedtestJob.php).
  it("says why the last speed test failed, and tells it by that it did", () => {
    const answers = { latest: { data: { status: "failed", healthy: null, data: { type: "log", level: "error", message: "Cannot open socket: Timeout occurred in connect." } } } };
    expect(mapLitePage(LITE_CATALOG.speedtest, answers).found[0].names).toEqual(["Cannot open socket: Timeout occurred in connect."]);
    expect(mapLiteSnapshot(LITE_CATALOG.speedtest, answers).trouble).toEqual([expect.objectContaining({ text: "The last speed test failed", known: ["failed"] })]);
  });

  it("names by another request only what a rule it's for found, and nothing where that didn't answer", () => {
    const page = mapLitePage(thing, { main: { failing: 2 } });
    const which = [{ name: "a", ok: false, why: "timed out" }, { name: "b", ok: false }, { name: "c", ok: true }];
    expect(addWhich(thing, page, [1], { which }).found).toEqual({ 1: { names: ["a: timed out", "b"], more: 0 } });
    expect(addWhich(thing, page, [], { which }).found).toEqual({});
    expect(addWhich(thing, page, [1], {}).found).toEqual({});
  });
});

// Review fixes on #755.
// #1160: "20 servers are down behind it", and which ones only in Traefik.
describe("naming what a rule found", () => {
  const rule = (over: Partial<NonNullable<LiteDefinitionInput["health"]>[number]> = {}) =>
    def({ health: [{ from: "main", path: "$[*]", reduce: "count", where: ".up == false", test: "> 0", says: "{n} {thing is|things are} down", names: "{name}", ...over }] });
  const names = (d: LiteDefinition, a: unknown) => mapLiteSnapshot(d, { main: a }).trouble[0]?.names;
  const down = (...list: unknown[]) => list.map((name) => ({ up: false, name }));

  it("gives the first few, and how many more, apart from the count anyone may see", () => {
    expect(mapLiteSnapshot(rule(), { main: [...down("api", "web"), { up: true, name: "db" }] }).trouble).toEqual([
      { rule: 0, text: "2 things are down", names: "api, web", found: ["api", "web"], level: 2 },
    ]);
    expect(names(rule(), down("a", "b", "c"))).toBe("a, b, c");
    expect(names(rule(), down("a", "b", "c", "d", "e", "f"))).toBe("a, b, c and 3 more");
  });

  it("names a name once, counts one it can't name, and says nothing with none", () => {
    expect(names(rule(), down("web", "web", "api"))).toBe("web, api");
    expect(names(rule(), down("a", "a", "b", "c", "d", "d"))).toBe("a, b, c and 2 more");
    expect(names(rule(), down("api", null, "", { nested: 1 }))).toBe("api and 3 more");
    expect(names(rule(), down(null, undefined))).toBeUndefined();
    // Each of them too, for an alert to tell apart, up to fifty.
    const found = (list: unknown[]) => mapLiteSnapshot(rule(), { main: down(...list) }).trouble[0].found;
    expect(found(["web", null, "web"])).toEqual(["web", "", "web"]);
    expect(found([null, undefined])).toBeUndefined();
    expect(found(Array.from({ length: 200 }, (_, i) => `n${i}`))).toHaveLength(200);
    expect(found(Array.from({ length: 201 }, (_, i) => `n${i}`))).toBeUndefined();
    expect(names(rule(), [])).toBeUndefined();
  });

  it("takes the first pattern whose every part is there, on one line of a fair length", () => {
    const d = rule({ names: ["{group.name}/{name}", "{name}", "{id}"] });
    expect(names(d, [{ up: false, name: "api", group: { name: "Lab" } }, { up: false, name: "web" }, { up: false, id: 7 }])).toBe("Lab/api, web, 7");
    expect(names(rule(), down("two\nlines\u0007here", "x".repeat(200)))).toBe(`two lines here, ${"x".repeat(99)}…`);
    // An address keeps where it is, and nothing that could be a key.
    expect(names(rule(), down("https://me:s3cret@shop.example:8443/deals?token=abc#top", "source:http://a.example/feed?key=1"))).toBe("https://shop.example:8443/deals, source:http://a.example/feed");
    expect(names(rule(), down("Can't reach http://b.example/api?apikey=abc for now", "https://c.example/@name/a@b", "Is it up? #1 user@host"))).toBe(
      "Can't reach http://b.example/api for now, https://c.example/@name/a@b, Is it up? #1 user@host"
    );
    // Nor a key in its path, which an address's own words aren't.
    expect(names(rule(), down("Tracker https://t.example/0a1b2c3d4e5f60718293a4b5c6d7e8f9/announce failed", "https://hc.example/ping/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed", "https://shop.example/deals/lego-10497-galaxy-explorer-2022/internationalization"))).toBe(
      "Tracker https://t.example/\u2026/announce failed, https://hc.example/ping/\u2026, https://shop.example/deals/lego-10497-galaxy-explorer-2022/internationalization"
    );
    // A health check's message has commas of its own.
    expect(names(rule(), down("No indexers, nothing found", "No client"))).toBe("No indexers, nothing found; No client");
  });

  it("reads a metric's labels, of the series its test counts", () => {
    const d = def({
      requests: { main: { path: "/metrics", format: "prometheus" } },
      probe: { from: "main", expect: "up" },
      fields: [{ label: "Up", from: "main", metric: "up" }],
      health: [{ from: "main", metric: ["gone", "up"], where: "== 0", reduce: "count", test: "> 0", says: "{n} down", names: ["{service}", "{job}"] }],
    });
    expect(names(d, parsePrometheus('up{service="api@file"} 0\nup{service="web@docker"} 1\nup{job="node"} 0\n'))).toBe("api@file, node");
  });

  // #1442: Glances' disks, of which its figure is the fullest one's.
  it("reads what holds each value that trips a rule that doesn't count", () => {
    const d = rule({ path: ["$.data[*].percent", "$[*].percent"], where: undefined, reduce: "max", test: ">= 95", says: "A disk is nearly full ({n}%)", names: ["{mnt_point}", "{device_name}"] });
    const disks = [{ mnt_point: "/", percent: 41 }, { mnt_point: "/media", percent: 97 }, { device_name: "sdb1", percent: 95 }];
    for (const answer of [disks, { data: disks }]) expect(mapLiteSnapshot(d, { main: answer }).trouble).toMatchObject([{ text: "A disk is nearly full (97%)", found: ["/media", "sdb1"] }]);
    // What says why, beside a value of its own.
    const failed = rule({ path: "$.data.status", where: undefined, reduce: "first", test: '== "failed"', says: "The last test failed", names: "{data.message}" });
    expect(names(failed, { data: { status: "failed", data: { message: "No route to host" } } })).toBe("No route to host");
    expect(names(failed, { data: { status: "completed", data: { message: "No route to host" } } })).toBeUndefined();
  });

  // #1442: Prowlarr's failing indexers say an id, in a list of their own.
  it("takes a name from another answer, by the id a listed thing says", () => {
    const d = def({
      requests: { main: { path: "/failing", named: { at: "$", by: "indexerId", from: "all", path: "$[*]", id: "id", name: "name" } }, all: { path: "/all", optional: true } },
      health: [{ from: "main", path: "$[*]", reduce: "count", test: "> 0", says: "{n} failing", names: "{name}" }],
    });
    const failing = [{ indexerId: 4 }, { indexerId: 9 }];
    expect(mapLiteSnapshot(d, { main: failing, all: [{ id: 4, name: "Books" }] }).trouble[0]).toMatchObject({ names: "Books and 1 more", found: ["Books", ""] });
    expect(mapLiteSnapshot(d, { main: failing }).trouble[0].names).toBeUndefined();
  });

  it("is refused of a rule that adds up, or a pattern without a part", () => {
    expect(() => rule({ path: "$[*].size", reduce: "sum" })).toThrow(/adds nothing up/);
    expect(() => rule({ reduce: "max" })).toThrow(/ends in a name/);
    expect(() => rule({ names: "name" })).toThrow(/a pattern of/);
    expect(() => rule({ names: "{name" })).toThrow(/a pattern of/);
  });
});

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

  // #1136: Emby's sessions, come back as an error's object, read "0
  // streams" beside a green dot.
  it("doesn't count what isn't a list as none, in a field or a rule", () => {
    const d = def({
      fields: [
        { label: "Streams", from: "main", path: "$[*]", reduce: "count" },
        { label: "Alerts", from: "main", path: "$.alerts[*]", reduce: "count" },
      ],
      health: [{ from: "main", path: "$.alerts[*]", reduce: "count", test: "> 0", says: "{n} alerts" }],
    });
    const read = (main: unknown) => {
      const snap = mapLiteSnapshot(d, { main });
      return { fields: snap.fields.map((f) => f.number), unread: snap.unread ?? [] };
    };
    expect(read({ alerts: "Sign in first" })).toEqual({ fields: [null, null], unread: [0] });
    // Nothing there, or null, is an empty list: some services write one so.
    expect(read({ alerts: null })).toEqual({ fields: [null, 0], unread: [] });
    expect(read([])).toEqual({ fields: [0, 0], unread: [] });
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
      probe: { from: "main", expect: "$.data" },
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

  // A stream that had stopped, its last play method still said, was counted
  // as transcoding.
  it("take what isn't there for null, and for nothing else", () => {
    const playing = parseTest(".item != null");
    const other = parseTest(".item != 3");
    if ("error" in playing || "error" in other) throw new Error("parse");
    expect([{ item: {} }, { item: null }, {}].map((v) => passes(playing, v))).toEqual([true, false, false]);
    expect(passes(other, {})).toBe(true);
  });

  // #1081: Lidarr's checks that stop its downloads, by their source.
  it("read one of several values, exactly", () => {
    const source = parseTest('.source in ["IndexerRssCheck", "DownloadClientCheck", 3]');
    if ("error" in source) throw new Error(source.error);
    const kept = ["IndexerRssCheck", "indexerrsscheck", "IndexerCheck", "DownloadClientCheck", 3, "3", null].filter((s) => passes(source, { source: s }));
    expect(kept).toEqual(["IndexerRssCheck", "DownloadClientCheck", 3]);
    expect(passes(source, {})).toBe(false);
    // And none of them (#1442): one that says no source is none of those.
    const other = parseTest('.source not in ["IndexerRssCheck", "DownloadClientCheck"]');
    if ("error" in other) throw new Error(other.error);
    expect(["IndexerRssCheck", "UpdateCheck", undefined].map((s) => passes(other, { source: s }))).toEqual([false, true, true]);
    expect(passes(other, {})).toBe(true);
    for (const wrong of ["in []", "in [", 'in "a"', "in [{}]", "in [null]"]) expect(parseTest(wrong), wrong).toHaveProperty("error");
    expect(() => def({ health: [{ from: "main", path: "$[*]", reduce: "count", where: ".a in b", test: "> 0", says: "x" }] })).toThrow(/a test/);
  });

  // Gatus's latest result, for a rule that names its endpoint (#1160).
  it("read an item of a list inside each value", () => {
    const last = parseTest(".results[-1].success == false");
    if ("error" in last) throw new Error(last.error);
    expect(passes(last, { results: [{ success: true }, { success: false }] })).toBe(true);
    expect(passes(last, { results: [{ success: false }, { success: true }] })).toBe(false);
    expect(passes(last, { results: [] })).toBe(false);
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

  // #1419: a UPS's status, "OB DISCHRG" of "ups.status".
  it("count what has a word among several, by a key with a dot in it", () => {
    const d = def({
      requests: { main: { path: "/a" } },
      health: [{ from: "main", path: "$[*]", reduce: "count", where: '["ups.status"] has "OB"', names: "{ups.name}", test: "> 0", says: "{n} on battery" }],
    });
    const said = (...statuses: unknown[]) => mapLiteSnapshot(d, { main: statuses.map((s, i) => ({ "ups.status": s, "ups.name": `ups${i}` })) }).trouble;
    expect(said("OL CHRG", "OB DISCHRG LB", "LB OB", " OB ")).toMatchObject([{ text: "3 on battery", names: "ups1, ups2, ups3" }]);
    for (const s of ["OBX", "NOB", "ob", "", null, 3, ["OB"]]) expect(said(s), String(s)).toEqual([]);
    for (const wrong of ['has ""', 'has "A B"', "has OB", "has"]) expect(parseTest(wrong), wrong).toHaveProperty("error");
    // A path of parts is still one.
    expect(mapLiteSnapshot(d, { main: [{ "ups.status": "OB", ups: { name: "by its parts" } }] }).trouble[0].names).toBe("by its parts");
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

// A Prometheus /metrics endpoint as a source (#818): metrics picked by
// selectors, counters read as rates, shares of another value.
describe("a /metrics endpoint", () => {
  const metrics = (text: string) => new Response(text, { headers: { "Content-Type": "text/plain; version=0.0.4" } });
  const prom = (over: Partial<LiteDefinitionInput> = {}) =>
    def({
      credentials: "none",
      requests: { m: { path: "/metrics", format: "prometheus" } },
      probe: { from: "m", expect: "app_build_info", version: { metric: "app_build_info", label: "version" } },
      fields: [{ label: "Up", from: "m", metric: "app_up" }],
      ...over,
    });
  const PAGE = `# TYPE app_requests_total counter
app_requests_total{code="200"} 100
app_requests_total{code="500"} 4
app_up{target="a"} 1
app_up{target="b"} 0
app_up{target="c"} 1
app_build_info{version="1.8.2"} 1
`;

  beforeEach(() => {
    forgetLiteCounters();
    setLiteRateMinGap(5_000);
    setLiteRateWarmup(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    setLiteRateMinGap(1_000);
    setLiteRateWarmup(1_500);
  });

  it("asks for the text format, reads its metrics, and names the version from a label", async () => {
    answer = () => metrics(PAGE);
    const snap = await run(prom({ fields: [{ label: "Up", from: "m", metric: "app_up" }, { label: "Down", from: "m", metric: "app_up", where: "== 0", reduce: "count" }] }));
    expect(calls[0].headers.accept).toMatch(/^text\/plain/);
    expect(snap.fields.map((f) => f.value)).toEqual(["2", "1"]);
    const saved = LITE_CATALOG.immich;
    LITE_CATALOG.immich = prom();
    try {
      expect(await probeLite("immich", cfg)).toMatchObject({ ok: true, detail: "Test 1.8.2" });
      answer = () => new Response("<html>a login page</html>", { headers: { "Content-Type": "text/html" } });
      expect(await probeLite("immich", cfg)).toMatchObject({ ok: false, error: "Is the URL a Test? Nothing there reads as metrics." });
    } finally {
      LITE_CATALOG.immich = saved;
    }
  });

  it("adds a reported metric's unmatched series up to 0, and says nothing of one not reported", () => {
    const replies = { m: parsePrometheus(PAGE) };
    expect(readMeasure({ from: "m", metric: 'app_requests_total{code="503"}' }, replies)).toBe(0);
    expect(readMeasure({ from: "m", metric: 'app_requests_total{code="503"}', reduce: "count" }, replies)).toBe(0);
    expect(readMeasure({ from: "m", metric: "app_missing_total" }, replies)).toBeUndefined();
    // Not even as a count: a Caddy that proxies nothing reports no
    // upstreams, and "Upstreams down 0" would say it watches some.
    expect(readMeasure({ from: "m", metric: "app_missing_total", reduce: "count" }, replies)).toBeUndefined();
    expect(readMeasure({ from: "m", metric: "app_up", reduce: "max" }, replies)).toBe(1);
    // The first selector whose metric has matching series, as a path list.
    expect(readMeasure({ from: "m", metric: ["app_old_name", "app_up"] }, replies)).toBe(2);
  });

  it("reads a counter's increase a second, from the second reading on", () => {
    const rated = { from: "m", metric: "app_requests_total", rate: true };
    const at = (t: number, total: number) => readMeasure(rated, { m: parsePrometheus(`app_requests_total ${total}`) }, liteRateBook("svc", t));
    expect(at(0, 100)).toBeUndefined();
    expect(at(10_000, 150)).toBe(5);
    // Too soon after the last: measured from the one before it.
    expect(at(11_000, 152)).toBeCloseTo(52 / 11);
    expect(at(20_000, 170)).toBe(2);
    // The service restarted, and its counters with it.
    expect(at(30_000, 3)).toBeUndefined();
    expect(at(40_000, 23)).toBe(2);
    // Across a gap too long to say what's happening now.
    expect(at(40_000 + 16 * 60_000, 500)).toBeUndefined();
    // Another integration's counters are its own.
    expect(readMeasure(rated, { m: parsePrometheus("app_requests_total 1") }, liteRateBook("other", 0))).toBeUndefined();
  });

  it("divides by another value for a share, and takes its complement", () => {
    const share = { from: "m", metric: 'app_requests_total{code=~"5.."}', rate: true, per: { metric: "app_requests_total", rate: true } };
    const page = (ok: number, failed: number) => ({ m: parsePrometheus(`app_requests_total{code="200"} ${ok}\napp_requests_total{code="500"} ${failed}`) });
    // The first reading takes the divisor's too, so the second has both.
    expect(readMeasure(share, page(100, 0), liteRateBook("s", 0))).toBeUndefined();
    expect(readMeasure(share, page(190, 10), liteRateBook("s", 10_000))).toBe(0.1);
    // Nothing went through: none of it failed.
    expect(readMeasure(share, page(190, 10), liteRateBook("s", 20_000))).toBe(0);
    // Something of nothing has no share.
    const of = { from: "m", metric: "part", per: { metric: "whole" } };
    expect(readMeasure(of, { m: parsePrometheus("part 1\nwhole 0") })).toBeUndefined();
    expect(readMeasure(of, { m: parsePrometheus("part 0\nwhole 0") })).toBe(0);
    const used = { from: "m", metric: "mem_available_bytes", per: { metric: "mem_total_bytes" }, complement: true };
    expect(readMeasure(used, { m: parsePrometheus("mem_available_bytes 25\nmem_total_bytes 100") })).toBe(0.75);
    expect(readMeasure(used, { m: parsePrometheus("mem_available_bytes 25") })).toBeUndefined();
  });

  it("keeps each integration's rates between snapshots, and shows them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const d = prom({ fields: [{ label: "Requests", from: "m", metric: "app_requests_total", rate: true, format: "perSecond" }] });
    let total = 100;
    answer = () => metrics(`app_build_info{version="1"} 1\napp_requests_total ${total}`);
    vi.setSystemTime(0);
    expect((await run(d)).fields[0].value).toBeNull();
    total = 400;
    vi.setSystemTime(60_000);
    expect((await run(d)).fields[0].value).toBe("5.0/s");
    // Another address is another service: it starts afresh.
    vi.setSystemTime(120_000);
    expect((await run(d, { ...cfg, url: "http://other.lan:9100" })).fields[0].value).toBeNull();
  });

  it("reads again moments after a first reading, so a new tile shows its rates at once", async () => {
    setLiteRateMinGap(50);
    setLiteRateWarmup(60);
    const d = prom({ fields: [{ label: "Requests", from: "m", metric: "app_requests_total", rate: true, format: "perSecond" }, { label: "Up", from: "m", metric: "app_up" }] });
    let total = 0;
    answer = () => metrics(`app_build_info{version="1"} 1\napp_up 1\napp_requests_total ${(total += 1000)}`);
    const first = await run(d);
    expect(calls).toHaveLength(2);
    expect(first.fields[0].number).toBeGreaterThan(0);
    // Once it has a rate, one reading a refresh.
    calls = [];
    await new Promise((r) => setTimeout(r, 60));
    expect((await run(d)).fields[0].number).toBeGreaterThan(0);
    expect(calls).toHaveLength(1);
    // A definition without rates never reads twice.
    calls = [];
    await run(prom());
    expect(calls).toHaveLength(1);
  });

  it("keeps the first reading when the second, moments later, fails", async () => {
    setLiteRateMinGap(50);
    setLiteRateWarmup(60);
    const d = prom({ fields: [{ label: "Requests", from: "m", metric: "app_requests_total", rate: true, format: "perSecond" }, { label: "Up", from: "m", metric: "app_up" }] });
    let n = 0;
    answer = () => (++n === 1 ? metrics(`app_build_info{version="1"} 1\napp_up 3\napp_requests_total 10`) : new Response("down", { status: 503 }));
    const snap = await run(d);
    expect(calls).toHaveLength(2);
    expect(snap.fields.map((f) => f.value)).toEqual([null, "3"]);
  });

  it("reads a value's divisor from the request it names", async () => {
    answer = (call) => (call.url.endsWith("/totals") ? metrics("app_total 8") : metrics(`app_build_info{version="1"} 1\napp_part 2`));
    const d = prom({
      requests: { m: { path: "/metrics", format: "prometheus" }, totals: { path: "/totals", format: "prometheus" } },
      fields: [{ label: "Share", from: "m", metric: "app_part", per: { from: "totals", metric: "app_total" }, format: "ratio" }],
    });
    expect((await run(d)).fields[0].value).toBe("25%");
  });

  it("takes a /metrics address pasted whole as the service's, and only for metrics", async () => {
    answer = () => metrics(PAGE);
    await run(prom(), { ...cfg, url: "http://node.lan:9100/metrics/" });
    await run(prom(), { ...cfg, url: "https://proxy.lan/traefik" });
    expect(calls.map((c) => c.url)).toEqual(["http://node.lan:9100/metrics", "https://proxy.lan/traefik/metrics"]);
    calls = [];
    answer = () => ok({ n: 1 });
    await run(def({ credentials: "none" }), { ...cfg, url: "http://svc.lan/api/stats" });
    expect(calls[0].url).toBe("http://svc.lan/api/stats/api/stats");
  });

  it("formats a rate a second", () => {
    expect(formatLiteValue(0.04, "perSecond")).toBe("0.0/s");
    expect(formatLiteValue(4.26, "perSecond")).toBe("4.3/s");
    expect(formatLiteValue(42.6, "perSecond")).toBe("43/s");
    expect(formatLiteValue(999.4, "perSecond")).toBe("999/s");
    // Thousands with a decimal, short enough for a card ("8,660/s" wasn't).
    expect(formatLiteValue(999.6, "perSecond")).toBe("1.0k/s");
    expect(formatLiteValue(8_660, "perSecond")).toBe("8.7k/s");
    expect(formatLiteValue(9_960, "perSecond")).toBe("10k/s");
    expect(formatLiteValue(48_211, "perSecond")).toBe("48k/s");
    expect(formatLiteValue(2_400_000, "perSecond")).toBe("2.4M/s");
  });

  // #1159: "✗ Is the URL a Traefik?" didn't say what it found instead.
  it("says what answered instead of the metrics it looks for", async () => {
    const metrics = (text: string) => () => new Response(text, { headers: { "Content-Type": "text/plain" } });
    answer = metrics("# TYPE node_exporter_build_info gauge\nnode_exporter_build_info{version=\"1.8.2\"} 1\n");
    expect(await probeLite("traefik", cfg)).toEqual({ ok: false, error: "Is the URL a Traefik? It reports a Node exporter's metrics." });
    answer = metrics("go_goroutines 12\n");
    expect(await probeLite("traefik", cfg)).toEqual({ ok: false, error: "Is the URL a Traefik? It reports metrics, but not a Traefik's." });
    answer = () => new Response("<!doctype html><html><body>Sign in</body></html>", { headers: { "Content-Type": "text/html" } });
    expect(await probeLite("caddy", cfg)).toEqual({ ok: false, error: "Is the URL a Caddy? Nothing there reads as metrics." });
  });

  it("names the server an Emby answers for (#1482)", async () => {
    const emby = (ServerName: unknown) => {
      answer = () => Response.json({ Version: "4.10.3.0", Id: "a", ServerName });
      return probeLite("emby", cfg);
    };
    expect(await emby("media-box")).toEqual({ ok: true, detail: "Emby 4.10.3.0 on media-box" });
    // A container's id names none, nor does what isn't a name.
    expect(await emby("58d802ee6407")).toEqual({ ok: true, detail: "Emby 4.10.3.0" });
    expect(await emby({ a: 1 })).toEqual({ ok: true, detail: "Emby 4.10.3.0" });
  });

  // #1160: four exporters could be told apart only by the names they had
  // here, and one in a container gave no root disk and no word on why. The
  // lines are a real 1.13.1's, run each way.
  it("names a node exporter's machine, and says when it can't see its disk", async () => {
    const exporter = (nodename: string, ...disks: string[]) => {
      const text = [
        'node_exporter_build_info{version="1.13.1"} 1',
        `node_uname_info{domainname="(none)",machine="x86_64",nodename="${nodename}",release="6.12.0",sysname="Linux",version="#1 SMP"} 1`,
        ...disks.map((d) => `node_filesystem_size_bytes{${d}} 1.006662414336e+12`),
      ].join("\n");
      answer = () => new Response(text, { headers: { "Content-Type": "text/plain" } });
      return probeLite("nodeexporter", cfg);
    };
    const root = 'device="/dev/sda2",device_error="",fstype="ext4",mountpoint="/"';
    const inContainer = 'device="/dev/sda2",device_error="",fstype="ext4",mountpoint="/etc/hostname"';
    const warning = "It runs in a container and can't see the host's root disk: mount the host's root at /host and start it with --path.rootfs=/host";
    expect(await exporter("nas", root)).toEqual({ ok: true, detail: "Node exporter 1.13.1 on nas" });
    // A container's own id isn't a machine's name.
    expect(await exporter("3f2a91bc04de", inContainer)).toEqual({ ok: true, detail: "Node exporter 1.13.1", warning });
    expect(await exporter("nas", 'device="overlay",fstype="overlay",mountpoint="/"')).toEqual({ ok: true, detail: "Node exporter 1.13.1 on nas", warning });
    // Nor is a disk it doesn't report full.
    const own = `node_filesystem_size_bytes{mountpoint="/etc/hosts"} 100\nnode_filesystem_avail_bytes{mountpoint="/etc/hosts"} 40\n`;
    const read = mapLiteSnapshot(LITE_CATALOG.nodeexporter, { metrics: parsePrometheus(own) });
    expect(read.trouble).toEqual([]);
    expect(read.fields.find((f) => f.label === "Root disk")).toMatchObject({ value: null, note: "Can't see the root disk" });
    // The host's root mounted, without its PIDs: the container's files show
    // beside a root disk that is the host's.
    expect(await exporter("nas", root, inContainer)).toEqual({ ok: true, detail: "Node exporter 1.13.1 on nas" });
  });

  it("says a metrics page that isn't there may be turned off", async () => {
    answer = () => new Response("404 page not found", { status: 404 });
    await expect(run(prom({}))).rejects.toThrow("No metrics at /metrics (HTTP 404): are they turned on, at this address?");
  });

  it("refuses a definition that reads a metric from JSON, or a path from metrics", () => {
    const parse = (over: Partial<LiteDefinitionInput>) => () => prom(over);
    expect(parse({ fields: [{ label: "X", from: "m", path: "$.x" }] })).toThrow(/a path can't read .{1,3}m.{1,3}, which answers in prometheus/);
    expect(parse({ requests: { m: { path: "/metrics", format: "prometheus" }, j: { path: "/api" } }, fields: [{ label: "X", from: "j", metric: "x" }] })).toThrow(/a metric can't read .{1,3}j.{1,3}, which answers in json/);
    expect(parse({ fields: [{ label: "X", from: "m", metric: "x", path: "$.x" }] })).toThrow(/one of the two/);
    expect(parse({ fields: [{ label: "X", from: "m", metric: 'x{code=~"("}' }] })).toThrow(/regular expression/);
    expect(parse({ probe: { from: "m", expect: "$.version" } })).toThrow(/expect doesn't fit/);
    expect(parse({ fields: [{ label: "X", from: "m", metric: "x", per: { from: "nowhere", metric: "y" } }] })).toThrow(/no request named .{1,3}nowhere/);
  });
});
