import { describe, it, expect, vi, afterEach } from "vitest";
import net from "node:net";
import tls from "node:tls";
import { EventEmitter } from "node:events";
import dnsPromises from "node:dns/promises";
import { checkApp, checkSignature, pingReason } from "./status-check";

// Whether this host can bind IPv6 loopback at all. Some containers and CI
// sandboxes can't (listen → EAFNOSUPPORT), and the IPv6-literal test below
// should skip there rather than hang until its timeout (#249).
const hasIPv6Loopback = await new Promise<boolean>((resolve) => {
  const probe = net.createServer();
  probe.once("error", () => resolve(false));
  probe.listen(0, "::1", () => probe.close(() => resolve(true)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

// A real Response so the body-capped read path (headers + stream) is exercised.
function mockFetch(status: number, body = "") {
  return vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(body, { status }));
}

// Stub node:dns/promises Resolver so `new dns.Resolver()` yields an object whose
// setServers/resolve4 the test controls — DNS tests never touch the network.
function mockResolver(resolve4: ReturnType<typeof vi.fn>, resolve6: ReturnType<typeof vi.fn> = vi.fn()) {
  const setServers = vi.fn();
  // A plain function (not an arrow) so `new dns.Resolver()` can construct it.
  vi.spyOn(dnsPromises, "Resolver").mockImplementation(function () {
    return { setServers, resolve4, resolve6 } as unknown as InstanceType<
      typeof dnsPromises.Resolver
    >;
  });
  return { setServers, resolve4, resolve6 };
}

// A rejected resolve4 carrying a c-ares-style error code.
function dnsError(code: string) {
  return Object.assign(new Error(code), { code });
}

const base = { expectStatus: "", keyword: "" } as const;

describe("checkApp · http", () => {
  it("is up on a reachable host", async () => {
    mockFetch(200);
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(true);
    expect(r.status).toBe(200);
  });

  it("honours expectStatus", async () => {
    mockFetch(404);
    const r = await checkApp({
      ...base,
      url: "https://x.example",
      checkType: "http",
      expectStatus: "200-299",
    });
    expect(r.up).toBe(false);
    expect(r.status).toBe(404);
  });

  // #667: up as chosen, but amber, with words the status page can show.
  it("warns when any response passes on a proxy's 502 or 504", async () => {
    mockFetch(502);
    expect(await checkApp({ ...base, url: "https://x.example", checkType: "http" })).toMatchObject({
      up: true,
      status: 502,
      warning: "Its proxy answered HTTP 502: the app behind it isn't responding",
    });
    mockFetch(504);
    expect((await checkApp({ ...base, url: "https://x.example", checkType: "http" })).warning).toMatch(/HTTP 504/);
    mockFetch(503);
    expect((await checkApp({ ...base, url: "https://x.example", checkType: "http" })).warning).toBeUndefined();
    mockFetch(502);
    expect(await checkApp({ ...base, url: "https://x.example", checkType: "http", expectStatus: "200-399" })).toMatchObject({
      up: false,
      status: 502,
    });
  });

  it("is down on a network error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("boom"));
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(false);
    expect(r.status).toBeNull();
  });

  it("does not fall back to GET when HEAD already answers", async () => {
    const spy = mockFetch(200);
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(true);
    expect(r.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("falls back to GET when HEAD's status fails expectStatus", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const r = await checkApp({
      ...base,
      url: "https://x.example",
      checkType: "http",
      expectStatus: "200-299",
    });
    expect(r.up).toBe(true);
    expect(r.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][1]?.method).toBe("GET");
  });

  it("falls back to GET when HEAD throws (dropped connection)", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(true);
    expect(r.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][1]?.method).toBe("GET");
  });

  it("reports the GET status when HEAD is 405", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(true);
    expect(r.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("is down when both HEAD and the GET fallback fail", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockRejectedValueOnce(new Error("ECONNRESET"));
    const r = await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(r.up).toBe(false);
    expect(r.status).toBeNull();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("checkApp · keyword", () => {
  it("is up when the body contains the keyword", async () => {
    mockFetch(200, "<title>Grafana</title>");
    const r = await checkApp({
      ...base,
      url: "https://x.example",
      checkType: "keyword",
      keyword: "grafana",
    });
    expect(r.up).toBe(true);
  });

  it("is down when the keyword is missing", async () => {
    mockFetch(200, "<title>nope</title>");
    const r = await checkApp({
      ...base,
      url: "https://x.example",
      checkType: "keyword",
      keyword: "grafana",
    });
    expect(r.up).toBe(false);
    // #1071: it says why, where it read "HTTP 200" alone.
    expect(r.reason).toBe("Keyword not found");
  });

  it("gives no reason when the code was one it didn't expect: the code says it", async () => {
    mockFetch(503, "<title>nope</title>");
    const r = await checkApp({ ...base, expectStatus: "200-299", url: "https://x.example", checkType: "keyword", keyword: "grafana" });
    expect(r).toMatchObject({ up: false, status: 503 });
    expect(r.reason).toBeUndefined();
  });

  it("is down when the body exceeds the size cap", async () => {
    // Stream 3 × 1 MB chunks with no content-length so the 2 MB cap trips while
    // reading — a miss even though the keyword is in the first chunk.
    const megabyte = 1024 * 1024;
    const first = new TextEncoder().encode(
      "grafana".padEnd(megabyte, "a")
    );
    const filler = new Uint8Array(megabyte).fill(97);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(first);
        c.enqueue(filler);
        c.enqueue(filler);
        c.close();
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(stream, { status: 200 })
    );
    const r = await checkApp({
      ...base,
      url: "https://x.example",
      checkType: "keyword",
      keyword: "grafana",
    });
    expect(r.up).toBe(false);
    expect(r.status).toBe(200);
    expect(r.reason).toBe("The page is too large to search");
  });
});

describe("checkApp · tcp", () => {
  it("is up when the port is open", async () => {
    const server = net.createServer();
    await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
    const port = (server.address() as net.AddressInfo).port;
    try {
      const r = await checkApp({
        ...base,
        url: "http://127.0.0.1",
        checkType: "tcp",
        port,
      });
      expect(r.up).toBe(true);
    } finally {
      server.close();
    }
  });

  it("is down when the port is closed", async () => {
    const r = await checkApp({
      ...base,
      url: "http://127.0.0.1",
      checkType: "tcp",
      port: 1,
    });
    expect(r.up).toBe(false);
  });

  it.skipIf(!hasIPv6Loopback)("connects when the URL host is a bracketed IPv6 literal", async () => {
    // Regression test for #136: hostFromUrl must strip the brackets URL.hostname
    // leaves on IPv6 literals, or net.Socket#connect treats "[::1]" as a literal
    // (invalid) hostname and the connect fails even though the port is open.
    const server = net.createServer();
    await new Promise<void>((res, rej) => {
      server.once("error", rej);
      server.listen(0, "::1", res);
    });
    const port = (server.address() as net.AddressInfo).port;
    try {
      const r = await checkApp({
        ...base,
        url: "http://[::1]",
        checkType: "tcp",
        port,
      });
      expect(r.up).toBe(true);
    } finally {
      server.close();
    }
  });
});

describe("checkApp · dns", () => {
  it("is up when the server answers the probe query", async () => {
    const { setServers } = mockResolver(vi.fn().mockResolvedValue(["93.184.216.34"]));
    const r = await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" });
    expect(r.up).toBe(true);
    // IP-literal host is used verbatim on port 53.
    expect(setServers).toHaveBeenCalledWith(["1.2.3.4"]);
  });

  it("does not resolve an IP-literal host", async () => {
    const lookup = vi.spyOn(dnsPromises, "lookup");
    mockResolver(vi.fn().mockResolvedValue(["93.184.216.34"]));
    const r = await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" });
    expect(r.up).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("resolves a hostname server before querying it", async () => {
    vi.spyOn(dnsPromises, "lookup").mockResolvedValue({
      address: "10.0.0.53",
      family: 4,
    });
    const { setServers } = mockResolver(vi.fn().mockResolvedValue(["93.184.216.34"]));
    const r = await checkApp({ ...base, url: "http://pihole.lan", checkType: "dns" });
    expect(r.up).toBe(true);
    expect(setServers).toHaveBeenCalledWith(["10.0.0.53"]);
  });

  it("uses app.port for the resolver, ignoring the URL's port", async () => {
    const { setServers } = mockResolver(vi.fn().mockResolvedValue(["93.184.216.34"]));
    const r = await checkApp({
      ...base,
      url: "http://1.2.3.4:8080",
      checkType: "dns",
      port: 5335,
    });
    expect(r.up).toBe(true);
    expect(setServers).toHaveBeenCalledWith(["1.2.3.4:5335"]);
  });

  it("brackets an IPv6 server on a non-standard port", async () => {
    const { setServers } = mockResolver(vi.fn().mockResolvedValue(["93.184.216.34"]));
    const r = await checkApp({
      ...base,
      url: "http://[::1]",
      checkType: "dns",
      port: 5353,
    });
    expect(r.up).toBe(true);
    expect(setServers).toHaveBeenCalledWith(["[::1]:5353"]);
  });

  it("is up when the server responds NXDOMAIN (ENOTFOUND)", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ENOTFOUND")));
    const r = await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" });
    expect(r.up).toBe(true);
  });

  it("is up when the server refuses recursion (EREFUSED)", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("EREFUSED")));
    const r = await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" });
    expect(r.up).toBe(true);
  });

  it("is down when the query times out (ETIMEOUT)", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ETIMEOUT")));
    const r = await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" });
    expect(r.up).toBe(false);
  });

  it("is down when the server hostname can't be resolved", async () => {
    vi.spyOn(dnsPromises, "lookup").mockRejectedValue(dnsError("ENOTFOUND"));
    const resolver = vi.spyOn(dnsPromises, "Resolver");
    const r = await checkApp({ ...base, url: "http://pihole.lan", checkType: "dns" });
    expect(r.up).toBe(false);
    expect(resolver).not.toHaveBeenCalled();
  });
});

describe("checkApp · dns with a name to look up (#780)", () => {
  const named = { ...base, url: "http://1.2.3.4", checkType: "dns" as const, dnsName: "home.lan" };

  it("asks for the app's name, not the probe", async () => {
    const { resolve4 } = mockResolver(vi.fn().mockResolvedValue(["192.168.1.10"]));
    const r = await checkApp(named);
    expect(r.up).toBe(true);
    expect(resolve4).toHaveBeenCalledWith("home.lan");
  });

  it("is down, saying so, when the server says the name doesn't exist", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ENOTFOUND")));
    const r = await checkApp(named);
    expect(r).toMatchObject({ up: false, reason: "The name doesn't resolve there" });
  });

  it("is down when the server refuses to look it up", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("EREFUSED")));
    expect(await checkApp(named)).toMatchObject({ up: false, reason: "The server refused the lookup" });
  });

  it("takes an IPv6 address when there's no IPv4 one", async () => {
    const { resolve6 } = mockResolver(vi.fn().mockRejectedValue(dnsError("ENODATA")), vi.fn().mockResolvedValue(["fd00::10"]));
    const r = await checkApp(named);
    expect(r.up).toBe(true);
    expect(resolve6).toHaveBeenCalledWith("home.lan");
  });

  it("is down when the name has no address of either kind", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ENODATA")), vi.fn().mockRejectedValue(dnsError("ENODATA")));
    expect(await checkApp(named)).toMatchObject({ up: false, reason: "The name has no address there" });
  });

  it("is down with the usual reason when the server doesn't answer", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ETIMEOUT")));
    expect(await checkApp(named)).toMatchObject({ up: false, reason: "DNS server didn't answer" });
  });

  it("says a hand-edited name isn't one, without asking", async () => {
    const resolver = vi.spyOn(dnsPromises, "Resolver");
    const r = await checkApp({ ...named, dnsName: "not a name" });
    expect(r).toMatchObject({ up: false, reason: "Not a name to look up" });
    expect(resolver).not.toHaveBeenCalled();
  });

  it("asks for the probe when the name is blank, as before", async () => {
    const { resolve4 } = mockResolver(vi.fn().mockRejectedValue(dnsError("ENOTFOUND")));
    const r = await checkApp({ ...named, dnsName: "  " });
    expect(r.up).toBe(true);
    expect(resolve4).toHaveBeenCalledWith("example.com");
  });

  it("is part of what a stored result was checked with, only when set", () => {
    const app = { url: "http://1.2.3.4", expectStatus: "", checkType: "dns" as const, keyword: "" };
    expect(checkSignature({ ...app, dnsName: "" })).toBe(checkSignature(app));
    expect(checkSignature({ ...app, dnsName: "home.lan" })).not.toBe(checkSignature(app));
  });
});

describe("checkApp · an address of its own (#1406)", () => {
  const app = { ...base, url: "https://photos.example.com", checkUrl: "http://192.168.1.20:2283/api/ping", checkType: "http" as const };

  it("asks there, and not where the app opens", async () => {
    mockFetch(200);
    expect((await checkApp(app)).up).toBe(true);
    expect(vi.mocked(fetch).mock.calls.map(([to]) => to)).toEqual([app.checkUrl]);
  });

  it("asks where the app opens without one, or for a push check", async () => {
    mockFetch(200);
    await checkApp({ ...app, checkUrl: " " });
    expect(vi.mocked(fetch).mock.calls.map(([to]) => to)).toEqual([app.url]);
    expect(checkSignature({ ...app, checkUrl: "" })).toBe(checkSignature({ ...base, url: app.url, checkType: "http" }));
  });

  it("takes one written without its scheme", async () => {
    mockFetch(200);
    await checkApp({ ...app, checkUrl: "192.168.1.20:2283" });
    expect(vi.mocked(fetch).mock.calls.map(([to]) => to)).toEqual(["http://192.168.1.20:2283"]);
  });

  it("says one written by hand isn't an address, rather than ask the app's", async () => {
    mockFetch(200);
    expect(await checkApp({ ...app, checkUrl: "ftp://nas" })).toMatchObject({ up: false, reason: "Its address to check isn't one" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is what the check depends on, wherever the app opens", () => {
    expect(checkSignature(app)).not.toBe(checkSignature({ ...app, checkUrl: "" }));
    expect(checkSignature({ ...app, url: "https://pictures.example.com" })).toBe(checkSignature(app));
  });
});

describe("checkApp · per-app timeout and retries (#292)", () => {
  it("retries a failed check and reports the first success", async () => {
    vi.useFakeTimers();
    try {
      // The first attempt fails outright (HEAD, then its GET fallback); the
      // retry's HEAD answers.
      const spy = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValueOnce(new Error("blip"))
        .mockRejectedValueOnce(new Error("blip"))
        .mockResolvedValue(new Response("", { status: 200 }));
      const pending = checkApp({ ...base, url: "https://x.example", checkType: "http", retries: 2 });
      await vi.runAllTimersAsync();
      expect((await pending).up).toBe(true);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops after its retries and reports the last failure", async () => {
    vi.useFakeTimers();
    try {
      const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
      const pending = checkApp({ ...base, url: "https://x.example", checkType: "http", retries: 2 });
      await vi.runAllTimersAsync();
      expect((await pending).up).toBe(false);
      // Each attempt is a HEAD plus its GET fallback; three attempts.
      expect(spy).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't retry without retries set", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    await checkApp({ ...base, url: "https://x.example", checkType: "http" });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("gives up at the app's own timeout", async () => {
    // A server that accepts and never answers.
    const server = net.createServer(() => {});
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as net.AddressInfo;
    try {
      const started = Date.now();
      const r = await checkApp({
        ...base,
        url: `http://127.0.0.1:${port}/`,
        checkType: "http",
        timeout: 1,
      });
      expect(r.up).toBe(false);
      expect(Date.now() - started).toBeLessThan(3000);
    } finally {
      server.close();
    }
  });
});

describe("checkApp · json (#294)", () => {
  const json = (jsonQuery: string, expectStatus = "") => ({
    ...base,
    expectStatus,
    url: "https://api.example/health",
    checkType: "json" as const,
    jsonQuery,
  });

  it("is up when the query holds", async () => {
    mockFetch(200, JSON.stringify({ status: "ok", queue: 3 }));
    expect((await checkApp(json('$.status == "ok"'))).up).toBe(true);
  });

  it("is down when the query fails", async () => {
    mockFetch(200, JSON.stringify({ queue: 90 }));
    const r = await checkApp(json("$.queue < 50"));
    expect(r.up).toBe(false);
    expect(r.status).toBe(200);
    // #1071: and says so, where it read "HTTP 200" alone.
    expect(r.reason).toBe("The JSON query didn't match");
  });

  it("is down when the body isn't JSON or the query doesn't parse", async () => {
    mockFetch(200, "<html>oops</html>");
    expect(await checkApp(json("$.status"))).toMatchObject({ up: false, reason: "The answer isn't JSON" });
    mockFetch(200, "{}");
    expect(await checkApp(json("status"))).toMatchObject({ up: false, reason: "The JSON query isn't valid" });
  });

  it("honours expectStatus", async () => {
    mockFetch(503, JSON.stringify({ status: "ok" }));
    const r = await checkApp(json('$.status == "ok"', "200-299"));
    expect(r.up).toBe(false);
    // The code it didn't expect is the reason.
    expect(r.reason).toBeUndefined();
  });
});

describe("checkApp · push (#294)", () => {
  const push = (interval?: number) => ({
    ...base,
    id: "job",
    url: "https://job.test",
    checkType: "push" as const,
    interval,
  });

  it("is up while the last ping is within the interval plus a minute", async () => {
    const { recordPush, resetPushState } = await import("./push");
    resetPushState(0);
    recordPush("job", Date.now() - 5 * 60_000);
    expect((await checkApp(push(), { intervalMinutes: 5 })).up).toBe(true);
    recordPush("job", Date.now() - 7 * 60_000);
    // Down, and why (#873).
    expect(await checkApp(push(), { intervalMinutes: 5 })).toMatchObject({ up: false, reason: "Ping overdue" });
    // The app's own interval wins.
    expect((await checkApp(push(10), { intervalMinutes: 5 })).up).toBe(true);
  });

  it("gives a fresh process one grace window before the first ping, for an app with history", async () => {
    const { resetPushState } = await import("./push");
    const { recordResults } = await import("./status-history");
    recordResults([{ id: "job", up: true, status: null, ms: 0, untimed: true }], Date.now() - 60 * 60_000);
    resetPushState(Date.now());
    expect(await checkApp(push(), { intervalMinutes: 5 })).toMatchObject({ up: true, untimed: true });
    // Its grace over with no ping since the restart, it says none came.
    resetPushState(Date.now() - 7 * 60_000);
    expect(await checkApp(push(), { intervalMinutes: 5 })).toMatchObject({ up: false, reason: "No ping yet" });
  });

  it("is down while its job's last call said it had failed", async () => {
    const { recordPush, resetPushState } = await import("./push");
    resetPushState(0);
    recordPush("job", Date.now(), true);
    expect(await checkApp(push(1440), { intervalMinutes: 5 })).toMatchObject({ up: false, reason: "Its job said it failed" });
    recordPush("job");
    expect((await checkApp(push(1440), { intervalMinutes: 5 })).up).toBe(true);
  });

  // #775's try-out: a restart, or a longer interval, turned it green.
  it("stays down after a restart until it's pinged, for an app that was down", async () => {
    const { recordPush, resetPushState } = await import("./push");
    const { recordResults } = await import("./status-history");
    const ago = (min: number) => Date.now() - min * 60_000;
    recordResults([{ id: "was-down", up: true, status: null, ms: 0, untimed: true }], ago(90));
    recordResults([{ id: "was-down", up: false, status: null, ms: 0, untimed: true, reason: "Ping overdue" }], ago(60));
    resetPushState(Date.now());
    const job = { ...push(1440), id: "was-down" };
    expect(await checkApp(job, { intervalMinutes: 5 })).toMatchObject({ up: false, reason: "Ping overdue" });
    recordPush("was-down");
    expect(await checkApp(job, { intervalMinutes: 5 })).toMatchObject({ up: true });
  });

  it("stays down when one never pinged is given longer, before a restart and after", async () => {
    const { recordPush, resetPushState } = await import("./push");
    const { recordResults } = await import("./status-history");
    const job = (interval?: number) => ({ ...push(interval), id: "never" });
    const ago = (min: number) => Date.now() - min * 60_000;
    resetPushState(ago(24 * 60));
    recordResults([{ id: "never", up: false, status: null, ms: 0, untimed: true, reason: "No ping yet" }], ago(60));
    for (const restarted of [false, true]) {
      if (restarted) resetPushState();
      const r = await checkApp(job(1440), { intervalMinutes: 5 });
      expect(r).toMatchObject({ up: false, reason: "No ping yet" });
      expect(r.pending).toBeUndefined();
    }
    recordPush("never");
    expect(await checkApp(job(1440), { intervalMinutes: 5 })).toMatchObject({ up: true });
  });

  // A review of the fix: each of these came back as up, or as waiting.
  it("stays down after a restart when its job had said it failed, or it went down in maintenance, or a day ago", async () => {
    const { resetPushState } = await import("./push");
    const { recordResults } = await import("./status-history");
    const ago = (min: number) => Date.now() - min * 60_000;
    const read = (id: string, up: boolean, at: number, held = false) =>
      recordResults([{ id, up, status: null, ms: 0, untimed: true, ...(up ? {} : { reason: "Its job said it failed" }) }], at, new Set(held ? [id] : []));
    read("said-so", false, ago(120));
    read("in-maintenance", true, ago(90));
    read("in-maintenance", false, ago(30), true);
    // Its readings are past keeping: only the hours' tallies are left.
    read("a-day-ago", true, ago(26 * 60));
    read("a-day-ago", false, ago(24 * 60));
    const { appData } = await import("./status-history/store");
    appData("a-day-ago").readings.length = 0;
    resetPushState();
    const check = (id: string) => checkApp({ ...push(10080), id }, { intervalMinutes: 5 });
    expect(await check("said-so")).toMatchObject({ up: false, reason: "Its job said it failed" });
    // Maintenance opens no outage, so nothing kept why.
    expect(await check("in-maintenance")).toMatchObject({ up: false, reason: "No ping yet" });
    expect(await check("a-day-ago")).toMatchObject({ up: false, reason: "Its job said it failed" });
    for (const id of ["said-so", "in-maintenance", "a-day-ago"]) expect((await check(id)).pending).toBeUndefined();
  });

  it("waits for its first ping when it was checked another way before, up or down", async () => {
    const { resetPushState } = await import("./push");
    const { noteChecks, recordResults } = await import("./status-history");
    const { checkQuestion } = await import("./status");
    const ago = (min: number) => Date.now() - min * 60_000;
    for (const [id, up] of [["was-http", true], ["was-http-down", false]] as const) {
      const app = { ...push(1440), id };
      noteChecks([{ id, question: checkQuestion({ url: "https://job.test", checkType: "http" }) }], ago(60));
      recordResults([{ id, up, status: null, ms: 5, reason: up ? undefined : "Timed out" }], ago(60));
      resetPushState(ago(180));
      // Before the poller's next round has noted the change, and after.
      expect(await checkApp(app, { intervalMinutes: 5 })).toMatchObject({ up: false, pending: true });
      noteChecks([{ id, question: checkQuestion(app) }], Date.now());
      expect(await checkApp(app, { intervalMinutes: 5 })).toMatchObject({ up: false, pending: true });
      // Down for want of a ping, it stays that way, whatever was open before.
      recordResults([{ id, up: false, status: null, ms: 0, untimed: true, reason: "No ping yet" }], Date.now());
      resetPushState();
      expect(await checkApp(app, { intervalMinutes: 5 })).toMatchObject({ up: false, reason: "No ping yet" });
    }
  });

  // #766: a push app just added read Up at 0 ms when the server had started
  // within its interval, and Down at once when it hadn't.
  it("waits for a new app's first ping, then counts it down a whole interval on, an hour at least", async () => {
    const { recordPush, resetPushState } = await import("./push");
    resetPushState(Date.now() - 24 * 60 * 60_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const fresh = { ...push(), id: "new-job" };
      expect(await checkApp(fresh, { intervalMinutes: 5 })).toMatchObject({ up: false, pending: true, untimed: true });
      vi.setSystemTime(Date.now() + 59 * 60_000);
      expect((await checkApp(fresh, { intervalMinutes: 5 })).pending).toBe(true);
      expect((await checkApp({ ...fresh, interval: 120 }, { intervalMinutes: 5 })).pending).toBe(true);
      vi.setSystemTime(Date.now() + 2 * 60_000);
      const late = await checkApp(fresh, { intervalMinutes: 5 });
      // Down, saying nothing has pinged it (#873).
      expect(late).toMatchObject({ up: false, reason: "No ping yet" });
      expect(late.pending).toBeUndefined();
      // Its first ping, and it's up.
      recordPush("new-job", Date.now());
      expect(await checkApp(fresh, { intervalMinutes: 5 })).toMatchObject({ up: true });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("checkApp · TLS certificate (#294)", () => {
  const DAY = 86_400_000;
  // A fake TLS socket whose peer certificate expires `days` from now (or a
  // handshake that fails, for null).
  function fakeCert(days: number | null) {
    return vi.spyOn(tls, "connect").mockImplementation((() => {
      const socket = Object.assign(new EventEmitter(), {
        setTimeout: () => socket,
        destroy: () => {},
        getPeerCertificate: () => ({
          // A second short of the mark: toUTCString drops the milliseconds, so
          // an expiry set exactly N days out read as N-1 days left unless the
          // clock sat on a whole second, when it read N (a CI flake). A fixed
          // second early makes the floor N-1 every time.
          valid_to: new Date(Date.now() + (days ?? 0) * DAY - 1000).toUTCString(),
        }),
      });
      queueMicrotask(() =>
        days === null ? socket.emit("error", new Error("handshake")) : socket.emit("secureConnect")
      );
      return socket;
    }) as unknown as typeof tls.connect);
  }
  const tlsApp = (certWarnDays?: number) => ({
    ...base,
    url: "https://nas.example",
    checkType: "tls" as const,
    certWarnDays,
  });

  it("is up and quiet with plenty of time left", async () => {
    fakeCert(60);
    const r = await checkApp(tlsApp());
    expect(r).toMatchObject({ up: true });
    expect(r.warning).toBeUndefined();
  });

  it("warns inside the window (14 days by default, or the app's own)", async () => {
    fakeCert(6.5);
    expect((await checkApp(tlsApp())).warning).toBe("Certificate expires in 6 days");
    fakeCert(20);
    expect((await checkApp(tlsApp(30))).warning).toBe("Certificate expires in 19 days");
  });

  it("is down once expired, or when no certificate could be read", async () => {
    fakeCert(-1);
    expect(await checkApp(tlsApp())).toMatchObject({ up: false, warning: "Certificate expired" });
    fakeCert(null);
    expect((await checkApp(tlsApp())).up).toBe(false);
  });

  it("adds the watch to an https HTTP check when certWarnDays is set", async () => {
    mockFetch(200);
    fakeCert(3);
    const r = await checkApp({ ...base, url: "https://nas.example", checkType: "http", certWarnDays: 7 });
    expect(r).toMatchObject({ up: true, status: 200, warning: "Certificate expires in 2 days" });
  });

  it("leaves an HTTP check alone without certWarnDays", async () => {
    mockFetch(200);
    const spy = fakeCert(3);
    const r = await checkApp({ ...base, url: "https://nas.example", checkType: "http" });
    expect(r.warning).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });
});

// #666: a check that gets no answer says why, in words from the fixed list.
describe("checkApp · why it got no answer (#666)", () => {
  const failed = (code: string) =>
    Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(`${code} 10.0.0.9`), { code }) });

  it("names an HTTP check's failure from fetch's cause", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(failed("ENOTFOUND"));
    expect(await checkApp({ ...base, url: "https://plex.lan", checkType: "http" })).toMatchObject({
      up: false,
      status: null,
      reason: "Name not found",
    });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(failed("DEPTH_ZERO_SELF_SIGNED_CERT"));
    expect((await checkApp({ ...base, url: "https://nas.lan", checkType: "json", jsonQuery: "$.ok" })).reason).toBe(
      "Certificate not trusted"
    );
  });

  it("says how long a timed-out check waited", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("This operation was aborted", "AbortError"));
    expect((await checkApp({ ...base, url: "https://x.example", checkType: "http", timeout: 3 })).reason).toBe("Timed out after 3s");
  });

  it("names a refused port", async () => {
    const server = net.createServer();
    await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
    const port = (server.address() as net.AddressInfo).port;
    await new Promise<void>((res) => server.close(() => res()));
    expect(await checkApp({ ...base, url: "http://127.0.0.1", checkType: "tcp", port })).toMatchObject({
      up: false,
      reason: "Connection refused",
    });
  });

  it("names a DNS server that didn't answer", async () => {
    mockResolver(vi.fn().mockRejectedValue(dnsError("ETIMEOUT")));
    expect((await checkApp({ ...base, url: "http://1.2.3.4", checkType: "dns" })).reason).toBe("DNS server didn't answer");
  });

  it("gives none for a check that got an answer, or an error it doesn't know", async () => {
    mockFetch(503);
    expect((await checkApp({ ...base, url: "https://x.example", checkType: "http", expectStatus: "200-399" })).reason).toBeUndefined();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("something internal at /srv/app"));
    expect((await checkApp({ ...base, url: "https://x.example", checkType: "http" })).reason).toBeUndefined();
  });
});

// #781: a failed ping says why.
describe("a failed ping's reason", () => {
  it("names a container that can't ping, a name that doesn't resolve, and no reply", () => {
    expect(pingReason({ code: 2 }, "ping: socket: Operation not permitted", 5)).toBe("Ping isn't allowed here");
    expect(pingReason({ code: "ENOENT" }, "", 5)).toBe("No ping command here");
    expect(pingReason({ code: 2 }, "ping: nas.lan: Name or service not known", 5)).toBe("Name not found");
    expect(pingReason({ code: 2 }, "ping: bad address 'nas.lan'", 5)).toBe("Name not found");
    expect(pingReason({ code: 1 }, "", 5)).toBe("No reply in 5s");
  });
});
