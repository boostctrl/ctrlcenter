import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { feedOrigins, feedPicture, forgetFeedPictures, isPublicAddress, MAX_PICTURE_BYTES, pictureId, pictureReach, pictureType } from "./feed-picture";
import { pickSize } from "./article";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let server: http.Server;
let base: string;
let port: number;
let hits = 0;
// How many are being answered, and the most there were.
let now = 0;
let most = 0;
// Pictures that don't come until they're let go.
const held: (() => void)[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits++;
    const path = req.url ?? "/";
    if (path === "/a.png") return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    if (path === "/lies.png") return res.writeHead(200, { "content-type": "image/png" }).end("<svg onload=alert(1)>");
    if (path === "/a.svg") return res.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg"/>');
    if (path === "/huge.png") return res.writeHead(200, { "content-type": "image/png" }).end(Buffer.concat([PNG, Buffer.alloc(MAX_PICTURE_BYTES)]));
    if (path === "/to-same") return res.writeHead(302, { location: "/a.png" }).end();
    // Away to a name for this same machine: not the feed's host, and not public.
    if (path === "/to-localhost") return res.writeHead(302, { location: `http://localhost:${port}/a.png` }).end();
    if (path.startsWith("/slow/")) {
      most = Math.max(most, ++now);
      return void setTimeout(() => (now--, path.endsWith("bad") ? res.writeHead(500).end() : res.writeHead(200).end(PNG)), 30);
    }
    if (path.startsWith("/held/")) return void held.push(() => res.writeHead(200).end(PNG));
    if (path === "/loop") return res.writeHead(302, { location: "/loop" }).end();
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  forgetFeedPictures();
  hits = 0;
});

// The widget's own feed address: on this machine, which the admin chose.
const FEED = () => [`${base}/feed.xml`];

describe("feedPicture (#841)", () => {
  it("passes on a picture from the feed's own address, by its own bytes' type", async () => {
    const got = await feedPicture(`${base}/a.png`, FEED());
    expect(got?.type).toBe("image/png");
    expect(Buffer.from(got!.bytes).equals(PNG)).toBe(true);
  });

  it("keeps a picture for the next visit, and one that failed for a while", async () => {
    await feedPicture(`${base}/a.png`, FEED());
    await feedPicture(`${base}/a.png`, FEED());
    expect(hits).toBe(1);
    expect(await feedPicture(`${base}/nope.png`, FEED())).toBeNull();
    expect(await feedPicture(`${base}/nope.png`, FEED())).toBeNull();
    expect(hits).toBe(2);
  });

  it("refuses a private address that isn't the feed's own address", async () => {
    expect(await feedPicture(`${base}/a.png`, ["https://news.example/feed.xml"])).toBeNull();
    expect(await feedPicture(`http://localhost:${port}/a.png`, FEED())).toBeNull();
    expect(await feedPicture(`http://[::1]:${port}/a.png`, FEED())).toBeNull();
    expect(hits).toBe(0);
  });

  it("keeps what it fetched, or couldn't, apart for widgets that trust different hosts", async () => {
    expect(await feedPicture(`${base}/a.png`, FEED())).not.toBeNull();
    expect(await feedPicture(`${base}/a.png`, ["https://news.example/feed.xml"])).toBeNull();
    forgetFeedPictures();
    expect(await feedPicture(`${base}/a.png`, ["https://news.example/feed.xml"])).toBeNull();
    expect(await feedPicture(`${base}/a.png`, FEED())).not.toBeNull();
  });

  it("follows a redirect only where it could go to begin with", async () => {
    expect((await feedPicture(`${base}/to-same`, FEED()))?.type).toBe("image/png");
    expect(await feedPicture(`${base}/to-localhost`, FEED())).toBeNull();
    expect(await feedPicture(`${base}/loop`, FEED())).toBeNull();
  });

  it("passes on a raster picture alone, never an SVG or what only says it's a picture", async () => {
    expect(await feedPicture(`${base}/a.svg`, FEED())).toBeNull();
    expect(await feedPicture(`${base}/lies.png`, FEED())).toBeNull();
  });

  it("stops at the size cap", async () => {
    expect(await feedPicture(`${base}/huge.png`, FEED())).toBeNull();
  });

  it("fetches a few at a time, and every one in the end (#1432)", async () => {
    const got = await Promise.all(Array.from({ length: 40 }, (_, n) => feedPicture(`${base}/slow/${n}${n % 3 ? "" : "bad"}`, FEED(), `card-${n % 4}`)));
    expect(got.filter((p) => p === null)).toHaveLength(14);
    expect(hits).toBe(40);
    expect(most).toBe(8);
    expect(await feedPicture(`${base}/a.png`, FEED())).not.toBeNull();
  });

  it("still fetches another card's while one waits for a hundred", async () => {
    const all = Array.from({ length: 100 }, (_, n) => feedPicture(`${base}/held/${n}`, FEED(), "slow"));
    await expect.poll(() => held.length).toBe(4);
    expect(await Promise.all(Array.from({ length: 12 }, (_, n) => feedPicture(`${base}/slow/${n}`, FEED(), "other")))).not.toContain(null);
    // No more of the first's were asked for meanwhile.
    expect(held).toHaveLength(4);
    for (let n = 0; n < 100; n++) {
      await expect.poll(() => held.length).toBeGreaterThan(n);
      held[n]();
    }
    expect(await Promise.all(all)).not.toContain(null);
  }, 15_000);

  it("trusts the feed's own address, not every port on its host", async () => {
    // Another port on the feed's machine: not the feed's address.
    expect(await feedPicture(`http://127.0.0.1:${port === 9 ? 10 : 9}/a.png`, FEED())).toBeNull();
    expect(hits).toBe(0);
  });

  it("refuses an address that isn't http(s) or carries a sign-in", async () => {
    expect(await feedPicture("file:///etc/passwd", FEED())).toBeNull();
    expect(await feedPicture(`http://user:pw@127.0.0.1:${port}/a.png`, FEED())).toBeNull();
    expect(hits).toBe(0);
  });
});

describe("pickSize", () => {
  const pick = (srcset: string) => pickSize(srcset, "https://news.example/story");
  it("has the narrowest picture that's sharp in a column of text, else the widest", () => {
    expect(pick("/a-300.jpg 300w, /a-2000.jpg 2000w, /a-1280.jpg 1280w, /a-640.jpg 640w")).toBe("https://news.example/a-1280.jpg");
    expect(pick("a-300.jpg 300w,a-640.jpg 640w")).toBe("https://news.example/a-640.jpg");
    expect(pick("/a.jpg, /a2.jpg 2x, /a3.jpg 3x, /a1.jpg 1.5x")).toBe("https://news.example/a2.jpg");
    expect(pick("/a.jpg")).toBe("https://news.example/a.jpg");
  });
  it("reads an address with commas in it, and leaves out what can't be used", () => {
    expect(pick("https://i.example/w_300,c_fill/a.jpg 300w, https://i.example/w_900,c_fill/a.jpg 900w")).toBe("https://i.example/w_900,c_fill/a.jpg");
    expect(pick("data:image/png;base64,AAAA 2000w, /a.jpg 300w")).toBe("https://news.example/a.jpg");
    expect(pick("javascript:alert(1) 2000w, https://u:p@i.example/a.jpg 1000w, /a.jpg nonsense, ,,, ")).toBe("");
    expect(pickSize(undefined, "")).toBe("");
  });
});

describe("pictureReach", () => {
  const reach = (picture: string, feed: string) => pictureReach(new URL(picture), feedOrigins([feed]));
  it("lets a picture at the feed's own address be anywhere when that's held to its name", () => {
    const anywhere = { anyPort: true, anyAddress: true };
    expect(reach("http://192.168.1.5:8080/i/a.png", "http://192.168.1.5:8080/rss")).toEqual(anywhere);
    expect(reach("http://nas.lan/i/a.png", "http://NAS.lan/rss")).toEqual(anywhere);
    expect(reach("http://localhost:3000/a.png", "http://localhost:3000/feed")).toEqual(anywhere);
    expect(reach("https://rss.example.com/proxy/a.png", "https://rss.example.com/feed")).toEqual(anywhere);
    expect(reach("https://rss.example.com:443/a.png", "https://rss.example.com/feed")).toEqual(anywhere);
  });

  it("holds plain http by a public-looking name to public addresses, so its owner can't point it at the LAN", () => {
    expect(reach("http://blog.example/a.png", "http://blog.example/feed")).toEqual({ anyPort: true, anyAddress: false });
  });

  it("trusts nothing else on the feed's host: another port, or another scheme", () => {
    const nothing = { anyPort: false, anyAddress: false };
    expect(reach("http://192.168.1.5:5000/api/door/latest.jpg", "http://192.168.1.5:8080/rss")).toEqual(nothing);
    expect(reach("http://rss.example.com/a.png", "https://rss.example.com/feed")).toEqual(nothing);
    expect(reach("https://cdn.example/a.png", "https://rss.example.com/feed")).toEqual(nothing);
  });

  it("reads the feed's addresses as origins, skipping what isn't one", () => {
    expect(feedOrigins([" https://A.example/x ", "https://a.example:443/y", "ftp://b/", "nope"])).toEqual(["https://a.example"]);
  });
});

describe("isPublicAddress", () => {
  it("tells the public internet from the LAN, loopback and the reserved ranges", () => {
    for (const a of ["1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "64:ff9b::808:808"]) expect(isPublicAddress(a), a).toBe(true);
    for (const a of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.5",
      "192.168.1.10",
      "169.254.169.254",
      "100.100.1.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "::",
      "fd12::1",
      "fe80::1",
      "::ffff:192.168.1.1",
      "::ffff:7f00:1",
      "64:ff9b::a00:1",
      "::7f00:1",
      "::10.0.0.1",
      "64:ff9b:1::c0a8:101",
      "2002:c0a8:101::1",
      "not an address",
    ])
      expect(isPublicAddress(a), a).toBe(false);
  });
});

describe("pictureType and pictureId", () => {
  it("knows a picture by its first bytes", () => {
    expect(pictureType(PNG)).toBe("image/png");
    expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(pictureType(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(pictureType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(pictureType(new TextEncoder().encode("\0\0\0\x1cftypavif"))).toBe("image/avif");
    expect(pictureType(new TextEncoder().encode("<svg"))).toBeNull();
  });

  it("names a picture without saying where it's from", () => {
    const id = pictureId("https://img.example/a.png");
    expect(id).toMatch(/^[\w-]{22}$/);
    expect(id).not.toContain("img");
    expect(pictureId("https://img.example/a.png")).toBe(id);
  });
});
