import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import dns from "node:dns";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import net, { type AddressInfo } from "node:net";
import { asResponse, decodePage, fetchFollowing, fetchPage, fetchPicture, isHomeAddress, isPublicAddress, NotGiven, onTheirNetwork, RedirectRefused, Refused, trustedHop } from "./outside-fetch";
import { outsideWorld } from "./testing/outside";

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

describe("isHomeAddress", () => {
  it("knows a home's addresses, and Tailscale's, from the internet's and from no one's", () => {
    for (const a of ["10.1.2.3", "127.0.0.1", "172.31.0.9", "192.168.1.5", "100.101.102.103", "::1", "fd00::1", "::ffff:192.168.1.5", "::ffff:c0a8:105"]) expect(isHomeAddress(a), a).toBe(true);
    for (const a of ["8.8.8.8", "172.32.0.1", "0.0.0.0", "169.254.169.254", "192.0.2.1", "198.18.0.7", "224.0.0.1", "255.255.255.255", "::", "2606:4700:4700::1111", "2001:db8::1", "2002:c0a8:101::1", "64:ff9b:1::1", "64:ff9b::808:808", "nas.lan", ""]) expect(isHomeAddress(a), a).toBe(false);
  });
});

describe("onTheirNetwork", () => {
  it("knows an address and a name only a LAN has, and leaves any other name to the server it reaches", () => {
    expect(onTheirNetwork("192.168.1.5")).toBe(true);
    expect(onTheirNetwork("[fd00::1]")).toBe(true);
    expect(onTheirNetwork("nas.lan")).toBe(true);
    expect(onTheirNetwork("localhost")).toBe(true);
    expect(onTheirNetwork("8.8.8.8")).toBe(false);
    expect(onTheirNetwork("198.18.0.7")).toBe(false);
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

  // A proxy's answer in place of any name there is, and a cloud host's own.
  it("isn't when it's reached at an address that's no one's network", async () => {
    for (const address of ["198.18.0.7", "169.254.169.254", "64:ff9b:1::1", "2002:c0a8:101::1"]) {
      answers = ["127.0.0.1", address];
      otherSeen.length = 0;
      expect(await refusal(fetchFollowing(from(`proxied-${net.isIP(address)}-${address.length}`), {}, 3_000)), address).toBeInstanceOf(RedirectRefused);
      expect(otherSeen).toHaveLength(0);
    }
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

// The two modes for what outside text names (#1434), on an internet of the
// test's own (lib/testing/outside.ts).
describe("a picture or a page from an address outside text chose", () => {
  const PUBLIC = "93.184.216.34";
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const LIMITS = { maxBytes: 1_000, timeoutMs: 1_000, redirects: 3 };
  const page = (html: string | Buffer, type = "text/html; charset=utf-8", more: http.OutgoingHttpHeaders = {}) =>
    (_req: http.IncomingMessage, res: http.ServerResponse) => void res.writeHead(200, { "content-type": type, ...more }).end(html);
  const to = (location: string, status = 302) => (_req: http.IncomingMessage, res: http.ServerResponse) => void res.writeHead(status, { location }).end();

  let world: Awaited<ReturnType<typeof outsideWorld>>;
  let dripped = 0;
  let open = 0;
  // A body that never ends, a little at a time or as fast as it's taken.
  const endless = (type: string, everyMs: number, bytes: number) => (_req: http.IncomingMessage, res: http.ServerResponse) => {
    open++;
    res.writeHead(200, { "content-type": type });
    const timer = setInterval(() => {
      dripped += bytes;
      res.write(Buffer.alloc(bytes, 0x61));
    }, everyMs);
    res.on("close", () => {
      open--;
      clearInterval(timer);
    });
  };
  beforeAll(async () => {
    world = await outsideWorld({
      "news.example": { at: PUBLIC, answer: page("<p>Hello</p>") },
      "short.example": { at: PUBLIC, answer: to("https://news.example/story?id=1", 301) },
      "loop.example": { at: PUBLIC, answer: to("/again") },
      "far.example": { at: PUBLIC, answer: (_req, res) => void setTimeout(() => res.writeHead(302, { location: "/on" }).end(), 150) },
      "two-hops.example": { at: PUBLIC, answer: to("http://short.example/") },
      // Where one that could be told to might send the server.
      "to-metadata.example": { at: PUBLIC, answer: to("http://169.254.169.254/latest/meta-data/") },
      "to-loopback.example": { at: PUBLIC, answer: to("http://127.0.0.1/") },
      "to-loopback6.example": { at: PUBLIC, answer: to("http://[::1]/") },
      "to-decimal.example": { at: PUBLIC, answer: to("http://2130706433/") },
      "to-mapped.example": { at: PUBLIC, answer: to("http://[::ffff:192.168.1.1]/") },
      "to-nas.example": { at: PUBLIC, answer: to("http://nas.example/") },
      "to-port.example": { at: PUBLIC, answer: to("http://news.example:8080/") },
      "to-file.example": { at: PUBLIC, answer: to("file:///etc/passwd") },
      "to-sign-in.example": { at: PUBLIC, answer: to("https://admin:admin@news.example/") },
      "to-nowhere.example": { at: PUBLIC, answer: to("http://[bad") },
      "nas.example": { at: "192.168.1.10", answer: page("the NAS") },
      "both.example": { at: [PUBLIC, "10.0.0.5"], answer: page("either") },
      "walled.example": { at: PUBLIC, answer: (_req, res) => void res.writeHead(402, { "content-type": "text/html" }).end("Subscribe") },
      "odd.example": { at: PUBLIC, answer: (_req, res) => void res.writeHead(999).end() },
      "empty.example": { at: PUBLIC, answer: (_req, res) => void res.writeHead(204).end() },
      "pdf.example": { at: PUBLIC, answer: page("%PDF", "application/pdf") },
      "xml.example": { at: PUBLIC, answer: page("<x/>", "application/xhtml+xml") },
      "bare.example": { at: PUBLIC, answer: (_req, res) => void res.writeHead(200).end("<p>?</p>") },
      "zipped.example": { at: PUBLIC, answer: page("not really", "text/html", { "content-encoding": "gzip" }) },
      "says-large.example": { at: PUBLIC, answer: (_req, res) => void res.writeHead(200, { "content-type": "text/html", "content-length": "1001" }).write("a") },
      "large.example": { at: PUBLIC, answer: endless("text/html", 1, 400) },
      "slow.example": { at: PUBLIC, answer: endless("text/html", 50, 1) },
      "silent.example": { at: PUBLIC, answer: () => undefined },
      "cut.example": { at: PUBLIC, answer: (_req, res) => {
        res.writeHead(200, { "content-type": "text/html", "content-length": "500" }).write("<p>Half a st");
        setTimeout(() => res.destroy(), 20);
      } },
      "pictures.example": { at: PUBLIC, answer: (req, res) => {
        if (req.url === "/a.png") return void res.writeHead(200, { "content-type": "text/plain" }).end(PNG);
        if (req.url === "/fits.png") return void res.writeHead(200).end(Buffer.concat([PNG, Buffer.alloc(1_000 - PNG.length)]));
        if (req.url === "/over.png") return void res.writeHead(200).end(Buffer.concat([PNG, Buffer.alloc(1_001 - PNG.length)]));
        if (req.url === "/lies.png") return void res.writeHead(200, { "content-type": "image/png" }).end("<svg onload=alert(1)>");
        res.writeHead(200, { "content-type": "image/svg+xml" }).end("<svg xmlns='http://www.w3.org/2000/svg'/>");
      } },
    });
  });
  afterAll(() => world.close());
  const get = (address: string) => fetchPage(address, LIMITS);
  const asked = async (run: Promise<unknown>) => {
    world.asked.length = world.connected.length = 0;
    const err = await refusal(run);
    return { err, hosts: world.asked.map((a) => a.host), connected: [...world.connected] };
  };

  it("has a page, and the address it was at in the end", async () => {
    expect(await get("https://news.example/")).toEqual({ html: "<p>Hello</p>", url: "https://news.example/" });
    world.connected.length = 0;
    expect(await get("http://two-hops.example/")).toEqual({ html: "<p>Hello</p>", url: "https://news.example/story?id=1" });
    expect(world.connected).toEqual([PUBLIC, PUBLIC, PUBLIC]);
  });

  it("says who's asking, and sends nothing of anyone's", async () => {
    world.asked.length = 0;
    await get("http://two-hops.example/");
    for (const { headers } of world.asked) {
      expect(headers["user-agent"]).toBe("CtrlCenter");
      expect(headers["accept-encoding"]).toBe("identity");
      expect(Object.keys(headers).sort()).toEqual(["accept", "accept-encoding", "connection", "host", "user-agent"]);
    }
  });

  it("never asks an address that isn't public, by a name or as it's written", async () => {
    for (const address of [
      "http://nas.example/",
      // One public address among several says nothing of which is used.
      "http://both.example/",
      "http://127.0.0.1/",
      "http://127.1/",
      "http://0x7f.0.0.1/",
      "http://017700000001/",
      "http://2130706433/",
      "http://0/",
      "http://10.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.100.100.200/",
      "http://[::1]/",
      "http://[::]/",
      "http://[fd00::1]/",
      "http://[fe80::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:0:127.0.0.1]/",
      "http://[64:ff9b::192.168.1.1]/",
      "http://[2002:c0a8:101::1]/",
      "http://[2001:0:c0a8:101::1]/",
      "http://\uff11\uff12\uff17.0.0.1/",
    ]) {
      const { err, connected } = await asked(get(address));
      expect(err, address).toBeInstanceOf(Refused);
      expect(connected, address).toEqual([]);
    }
  });

  it("asks nothing by another scheme, on another port or with a sign-in", async () => {
    for (const address of ["file:///etc/passwd", "ftp://news.example/", "data:text/html,hi", "javascript:1", "http://news.example:8080/", "http://news.example:22/", "https://user:pw@news.example/", "https://user@news.example/"]) {
      const { err, connected } = await asked(get(address));
      expect(err, address).toBeInstanceOf(Refused);
      expect(connected, address).toEqual([]);
    }
  });

  it("checks each redirect as it did the first address", async () => {
    for (const from of ["to-metadata", "to-loopback", "to-loopback6", "to-decimal", "to-mapped", "to-nas", "to-port", "to-file", "to-sign-in"]) {
      const { err, hosts, connected } = await asked(get(`http://${from}.example/`));
      expect(err, from).toBeInstanceOf(Refused);
      expect(hosts, from).toEqual([`${from}.example`]);
      expect(connected, from).toEqual([PUBLIC]);
    }
    expect(await refusal(get("http://to-nowhere.example/"))).toBeInstanceOf(Error);
  });

  it("stops after a few redirects", async () => {
    const { err, hosts } = await asked(get("http://loop.example/"));
    expect(err).toBeInstanceOf(Refused);
    expect(hosts).toHaveLength(1 + LIMITS.redirects);
  });

  it("takes a page of HTML, and nothing else", async () => {
    for (const name of ["pdf", "xml", "bare", "zipped"]) expect(await refusal(get(`http://${name}.example/`)), name).toBeInstanceOf(Refused);
    for (const [name, status] of [["walled", 402], ["empty", 204], ["nobody-answers", null], ["odd", null]] as const) {
      const err = await refusal(get(`http://${name}.example/`));
      expect(err, name).toBeInstanceOf(Error);
      if (status) expect((err as NotGiven).status, name).toBe(status);
    }
  });

  it("stops at its size, whether or not the server says it", async () => {
    for (const name of ["says-large", "large"]) {
      dripped = 0;
      const err = await refusal(get(`http://${name}.example/`));
      expect(err, name).toBeInstanceOf(Refused);
      expect((err as Error).message, name).toBe("too large");
      expect(dripped, name).toBeLessThan(100_000);
    }
    await vi.waitFor(() => expect(open).toBe(0));
  });

  it("stops when its time is up, however the server spends it, and hangs up", async () => {
    for (const name of ["slow", "silent"]) {
      const from = Date.now();
      const err = await refusal(fetchPage(`http://${name}.example/`, { ...LIMITS, timeoutMs: 300 }));
      expect((err as Error).name, name).toBe("AbortError");
      expect(Date.now() - from, name).toBeLessThan(900);
    }
    await vi.waitFor(() => expect(open).toBe(0));
  });

  it("has one time for all of it, redirects included", async () => {
    const { err, hosts } = await asked(fetchPage("http://far.example/", { ...LIMITS, timeoutMs: 400, redirects: 50 }));
    expect((err as Error).name).toBe("AbortError");
    expect(hosts.length).toBeLessThan(5);
  });

  it("doesn't take half a page for one", async () => {
    expect(await refusal(get("http://cut.example/"))).toBeInstanceOf(Error);
  });

  it("has a picture by its own bytes, whatever the server calls it", async () => {
    const picture = (path: string) => fetchPicture(`https://pictures.example${path}`, LIMITS);
    expect(await picture("/a.png")).toEqual({ type: "image/png", bytes: new Uint8Array(PNG) });
    expect((await picture("/fits.png")).bytes).toHaveLength(1_000);
    for (const path of ["/over.png", "/lies.png", "/a.svg"]) expect(await refusal(picture(path)), path).toBeInstanceOf(Refused);
    expect(await refusal(fetchPicture("http://nas.example/a.png", LIMITS))).toBeInstanceOf(Refused);
  });
});

describe("isPublicAddress", () => {
  it("takes nothing outside the internet's own range of IPv6", () => {
    for (const a of ["2606:4700:4700::1111", "2a00:1450:4001:829::200e", "64:ff9b::808:808"]) expect(isPublicAddress(a), a).toBe(true);
    for (const a of ["4000::1", "5f00::1", "::ffff:0:a00:1", "2001:0:c0a8:101::1", "3fff::1", "fec0::1", "ff02::1", "100::1"]) expect(isPublicAddress(a), a).toBe(false);
  });
});

describe("decodePage", () => {
  const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9]); // "café" in Latin-1
  const said = (start: string, rest: Buffer) => Buffer.concat([Buffer.from(start), rest]);
  it("reads a page in the character set its bytes, its header or its own words name", () => {
    expect(decodePage(Buffer.from("caf\u00e9"), "text/html; charset=UTF-8")).toBe("caf\u00e9");
    expect(decodePage(latin, 'text/html; charset="iso-8859-1"')).toBe("caf\u00e9");
    expect(decodePage(said('<meta charset="windows-1252">', latin), "text/html")).toContain("caf\u00e9");
    expect(decodePage(said('<meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS">', Buffer.from([0x93, 0xfa])), "text/html")).toContain("\u65e5");
    expect(decodePage(Buffer.from([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00]), "text/html; charset=utf-8")).toBe("hi");
    // The header's before the page's own.
    expect(decodePage(said("<meta charset=utf-8>", latin), "text/html; charset=latin1")).toContain("caf\u00e9");
  });

  it("goes on to the next when one isn't a character set, and to a browser's guess at the end", () => {
    expect(decodePage(latin, "text/html; charset=nonsense")).toBe("caf\u00e9");
    expect(decodePage(Buffer.from("caf\u00e9"), "text/html")).toBe("caf\u00e9");
    expect(decodePage(said("<meta charset=utf-16>", Buffer.from("caf\u00e9")), "text/html")).toContain("caf\u00e9");
    expect(decodePage(new Uint8Array(), "text/html")).toBe("");
  });

  it("looks for a page's own words in no time, whatever its first bytes are", () => {
    const from = Date.now();
    decodePage(Buffer.from("<meta ".repeat(200_000)), "text/html");
    expect(Date.now() - from).toBeLessThan(500);
  });
});
