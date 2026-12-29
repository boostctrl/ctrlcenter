import { afterAll, beforeAll, describe, expect, it } from "vitest";
import dns from "node:dns";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import net, { type AddressInfo } from "node:net";
import { asResponse, fetchFollowing, onTheirNetwork, RedirectRefused, trustedHop } from "./outside-fetch";

// Two servers on this machine. The first is the admin's own address (a feed
// or a calendar). The second stands for another host: on their network when
// the admin's address is too, and somewhere a feed on the internet mustn't
// send the server when it isn't (the tests say which, with
// `ownOnTheirNetwork`, as nothing here is on the internet).
let own: http.Server;
let other: http.Server;
let base: string;
let port: number;
let otherPort: number;
const seen: { path: string; auth?: string }[] = [];
const otherSeen: { path: string; auth?: string }[] = [];

beforeAll(async () => {
  own = http.createServer((req, res) => {
    const path = req.url ?? "/";
    seen.push({ path, auth: req.headers.authorization });
    if (path === "/feed.xml") return res.writeHead(200, { "content-type": "application/rss+xml" }).end("<rss></rss>");
    if (path === "/moved") return res.writeHead(301, { location: "/feed.xml" }).end();
    if (path === "/to-other-port") return res.writeHead(302, { location: `http://127.0.0.1:${otherPort}/feed.xml` }).end();
    if (path === "/to-other-host") return res.writeHead(302, { location: `http://localhost:${otherPort}/feed.xml` }).end();
    if (path === "/to-private-ip") return res.writeHead(302, { location: "http://192.168.1.1/" }).end();
    if (path === "/to-file") return res.writeHead(302, { location: "file:///etc/passwd" }).end();
    if (path === "/to-sign-in") return res.writeHead(302, { location: `http://someone:secret@127.0.0.1:${port}/feed.xml` }).end();
    if (path === "/loop") return res.writeHead(302, { location: "/loop" }).end();
    if (path === "/not-modified") return res.writeHead(304).end();
    if (path === "/slow") return void setTimeout(() => res.writeHead(200).end("late"), 2_000);
    if (path === "/odd-status") return res.writeHead(999).end("?");
    res.writeHead(404).end();
  });
  other = http.createServer((req, res) => {
    otherSeen.push({ path: req.url ?? "/", auth: req.headers.authorization });
    res.writeHead(200).end("<rss></rss>");
  });
  await new Promise<void>((resolve) => own.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
  port = (own.address() as AddressInfo).port;
  otherPort = (other.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => own.close(() => resolve()));
  await new Promise<void>((resolve) => other.close(() => resolve()));
});

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e
  );

describe("fetchFollowing", () => {
  it("fetches the admin's own address as it always was", async () => {
    const res = await fetchFollowing(`${base}/feed.xml`, {}, 3_000);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<rss></rss>");
  });

  it("follows a redirect on the admin's own host, any port, wherever that host is", async () => {
    for (const ownOnTheirNetwork of [true, false]) {
      otherSeen.length = 0;
      expect((await fetchFollowing(`${base}/moved`, {}, 3_000, { ownOnTheirNetwork })).status).toBe(200);
      expect((await fetchFollowing(`${base}/to-other-port`, {}, 3_000, { ownOnTheirNetwork })).status).toBe(200);
      expect(otherSeen).toHaveLength(1);
    }
  });

  it("follows one to another host when the admin's address is on their network", async () => {
    otherSeen.length = 0;
    const res = await fetchFollowing(`${base}/to-other-host`, {}, 3_000);
    expect(res.status).toBe(200);
    expect(otherSeen).toHaveLength(1);
  });

  it("won't let an address on the internet send the server to another host on the network", async () => {
    otherSeen.length = 0;
    for (const path of ["/to-other-host", "/to-private-ip"]) {
      const err = await refusal(fetchFollowing(`${base}${path}`, {}, 3_000, { ownOnTheirNetwork: false }));
      expect(err).toBeInstanceOf(RedirectRefused);
    }
    expect(otherSeen).toHaveLength(0);
  });

  it("won't follow one to another scheme, one with a sign-in in it, or round and round", async () => {
    await expect(fetchFollowing(`${base}/to-file`, {}, 3_000)).rejects.toThrow(/http/);
    await expect(fetchFollowing(`${base}/to-sign-in`, {}, 3_000)).rejects.toThrow(/sign-in/);
    await expect(fetchFollowing(`${base}/loop`, {}, 3_000)).rejects.toThrow(/too many/);
    expect(await refusal(fetchFollowing(`${base}/loop`, {}, 3_000))).toBeInstanceOf(RedirectRefused);
  });

  it("sends a calendar's sign-in to the admin's own origin and no further", async () => {
    seen.length = 0;
    otherSeen.length = 0;
    await fetchFollowing(`${base}/moved`, { headers: { Authorization: "Basic abc" } }, 3_000);
    expect(seen.map((s) => s.auth)).toEqual(["Basic abc", "Basic abc"]);
    await fetchFollowing(`${base}/to-other-host`, { headers: { Authorization: "Basic abc" } }, 3_000);
    expect(otherSeen.map((s) => s.auth)).toEqual([undefined]);
  });

  it("passes a 304 back as it is, for the feed's cache", async () => {
    const res = await fetchFollowing(`${base}/not-modified`, { headers: { "If-None-Match": '"x"' } }, 3_000);
    expect(res.status).toBe(304);
  });

  it("times out as an AbortError, which the callers say as Timed out", async () => {
    const err = await refusal(fetchFollowing(`${base}/slow`, {}, 200));
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).name).toBe("AbortError");
  });
});

describe("asResponse", () => {
  const answer = (path: string) =>
    new Promise<http.IncomingMessage>((resolve, reject) => http.get(`${base}${path}`, resolve).on("error", reject));

  it("passes an answer on as a Response, its body as it came", async () => {
    const res = asResponse(await answer("/feed.xml"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/rss+xml");
    expect(await res.text()).toBe("<rss></rss>");
  });

  it("throws, rather than crash the server, on a status a Response can't have", async () => {
    const msg = await answer("/odd-status");
    expect(() => asResponse(msg)).toThrow(/HTTP 999/);
    msg.destroy();
  });
});

describe("trustedHop", () => {
  const own = new URL("http://feeds.example.com/feed.xml");

  it("trusts the admin's own host on any scheme or port", () => {
    expect(trustedHop(new URL("https://feeds.example.com/feed.xml"), own, false)).toBe(true);
    expect(trustedHop(new URL("http://feeds.example.com:8080/feed.xml"), own, false)).toBe(true);
  });

  it("trusts another host only when the admin's address is on their network", () => {
    expect(trustedHop(new URL("http://router.lan/"), own, false)).toBe(false);
    expect(trustedHop(new URL("https://elsewhere.example.com/feed"), own, false)).toBe(false);
    expect(trustedHop(new URL("http://router.lan/"), new URL("http://nas.lan/feed"), true)).toBe(true);
  });
});

describe("onTheirNetwork", () => {
  it("knows an address and a name only a LAN has, and leaves any other name to the server it reaches", () => {
    expect(onTheirNetwork("192.168.1.5")).toBe(true);
    expect(onTheirNetwork("[fd00::1]")).toBe(true);
    expect(onTheirNetwork("nas.lan")).toBe(true);
    expect(onTheirNetwork("localhost")).toBe(true);
    expect(onTheirNetwork("8.8.8.8")).toBe(false);
    expect(onTheirNetwork("feeds.example.com")).toBeNull();
  });
});

// A name of the admin's that could be anywhere, answered here by the test:
// each lookup takes the next of `answers`, and the last one stays. Each test
// has a name of its own, as fetch keeps a connection open to one it's used.
describe("a name that says nothing of where it is", () => {
  const real = dns.lookup;
  let answers: string[] = [];
  beforeAll(() => {
    dns.lookup = ((host: string, options: dns.LookupOptions, callback: (e: Error | null, a: unknown, family?: number) => void) => {
      if (!host.endsWith(".feeds.example.com")) return real(host, options, callback as never);
      const address = answers.length > 1 ? answers.shift()! : answers[0];
      const family = net.isIP(address);
      process.nextTick(() => (options.all ? callback(null, [{ address, family }]) : callback(null, address, family)));
    }) as typeof dns.lookup;
    syncBuiltinESMExports();
  });
  afterAll(() => {
    dns.lookup = real;
    syncBuiltinESMExports();
  });
  const from = (name: string) => `http://${name}.feeds.example.com:${port}/to-other-host`;

  it("is on their network when the server that redirects is", async () => {
    answers = ["127.0.0.1"];
    otherSeen.length = 0;
    expect((await fetchFollowing(from("home"), {}, 3_000)).status).toBe(200);
    expect(otherSeen).toHaveLength(1);
  });

  it("isn't when it's reached at a public address", async () => {
    answers = ["127.0.0.1", "93.184.216.34"];
    otherSeen.length = 0;
    expect(await refusal(fetchFollowing(from("outside"), {}, 3_000))).toBeInstanceOf(RedirectRefused);
    expect(otherSeen).toHaveLength(0);
  });

  it("goes by the redirect of the server on their network, not of one the name reached before", async () => {
    // The same port at ::1, where nothing redirects, or at 127.0.0.2 on a
    // machine without IPv6, as a cloud session's is.
    const device = http.createServer((_req, res) => void res.writeHead(200).end("a device"));
    const listens = (at: string) =>
      new Promise<string>((resolve, reject) => {
        device.once("error", reject);
        device.listen(port, at, () => {
          device.off("error", reject);
          resolve(at);
        });
      });
    const other = await listens("::1").catch(() => listens("127.0.0.2"));
    try {
      answers = ["127.0.0.1", other];
      otherSeen.length = 0;
      expect(await (await fetchFollowing(from("changing"), {}, 3_000)).text()).toBe("a device");
      expect(otherSeen).toHaveLength(0);
    } finally {
      await new Promise<void>((resolve) => device.close(() => resolve()));
    }
  });
});
