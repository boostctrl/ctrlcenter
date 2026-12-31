import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import * as YAML from "js-yaml";
import { renderToStaticMarkup } from "react-dom/server";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The page is drawn here outside Next, which has its address.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));

// The reading page (#841) and the one route it calls: a feed on a board
// that's closed to someone never reaches them, in the page or in a picture,
// and isn't even read for them.
let GET: typeof import("./route").GET;
let ReadingPage: typeof import("@/components/site-pages/ReadingPage").default;
let pictureId: typeof import("@/lib/feed-picture").pictureId;
let readPublicConfig: typeof import("@/lib/api-auth").readPublicConfig;
let admin: string;
let sam: string;
let kim: string;
let server: http.Server;
let base: string;
// Another feed's site, at another port of this machine.
let beside: http.Server;
let besideBase: string;
let configPath: string;
const hits: Record<string, number> = {};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const rss = (title: string, story: string, picture: string) =>
  `<rss><channel><title>${title}</title><item><title>${story}</title><link>https://example.com/${picture}</link>` +
  `<pubDate>${new Date().toUTCString()}</pubDate><description>About ${story}</description>` +
  `<enclosure url="${base}/${picture}.png" type="image/png"/></item></channel></rss>`;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const path = req.url ?? "/";
    hits[path] = (hits[path] ?? 0) + 1;
    if (path === "/public.xml") return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Town news", "Public story", "public"));
    if (path === "/private.xml") return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Lab notes", "Secret plans", "secret"));
    // Two feeds of forty, oldest first, a day apart.
    if (/^\/old-[ab]\.xml$/.test(path))
      return res.writeHead(200, { "content-type": "application/rss+xml" }).end(
        `<rss><channel><title>${path}</title>${Array.from({ length: 40 }, (_, n) => `<item><title>${path} ${n}</title><link>https://example.com${path}/${n}</link><pubDate>${new Date(Date.UTC(2026, 0, 1 + n)).toUTCString()}</pubDate><enclosure url="${base}/old-${n}.png" type="image/png"/></item>`).join("")}</channel></rss>`
      );
    if (path === "/whole.xml") return res.writeHead(200, { "content-type": "application/rss+xml" }).end(rss("Whole", "Whole story", "whole").replace("<description>", `<content:encoded><![CDATA[<p>${"Words enough for a story. ".repeat(20)}</p><img src="${base}/in-text.png" srcset="${base}/in-text-large.png 1400w">]]></content:encoded><description>`));
    if (path === "/in-text-large.png") return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    if (/^\/old-\d+\.png$/.test(path)) return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    if (path === "/public.png" || path === "/secret.png") return res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Its one story shows, as its picture and in its text, what's at the first
  // server's address, and its picture is at an address of its own.
  beside = http.createServer((req, res) => {
    if (req.url === "/own.png") return res.writeHead(200).end(PNG);
    const story = (n: string, image: string, text = "") => `<item><title>${n}</title><link>https://beside.example/${n}</link><pubDate>${new Date().toUTCString()}</pubDate><enclosure url="${image}" type="image/png"/>${text}</item>`;
    const text = `<content:encoded><![CDATA[<p>${"Words enough for a story. ".repeat(20)}</p><img src="${base}/old-2.png">]]></content:encoded>`;
    res.writeHead(200, { "content-type": "application/rss+xml" }).end(`<rss><channel><title>Beside</title>${story("other", `${base}/old-1.png`, text)}${story("own", `${besideBase}/own.png`)}${story("shared", `${base}/public.png`)}</channel></rss>`);
  });
  await new Promise<void>((resolve) => beside.listen(0, "127.0.0.1", resolve));
  besideBase = `http://127.0.0.1:${(beside.address() as AddressInfo).port}`;
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  await fs.writeFile(
    configPath,
    YAML.dump({
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "town" }] } },
        { id: "lab", name: "Lab", visibility: "private", audience: { users: ["sam"] }, layout: { sections: [{ widget: "lab-notes" }] } },
      ],
      widgets: [
        { id: "town", type: "feed", urls: [`${base}/public.xml`] },
        { id: "lab-notes", type: "feed", urls: [`${base}/private.xml`] },
      ],
    }),
    "utf8"
  );
  ({ GET } = await import("./route"));
  ({ default: ReadingPage } = await import("@/components/site-pages/ReadingPage"));
  ({ pictureId } = await import("@/lib/feed-picture"));
  ({ readPublicConfig } = await import("@/lib/api-auth"));
  admin = await adminSession();
  sam = await memberSession("sam");
  kim = await memberSession("kim");
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => beside.close(() => resolve()));
});

const picture = (feed: string, name: string, session?: string) =>
  GET(request(`/api/feed/picture?feed=${encodeURIComponent(feed)}&p=${pictureId(`${base}/${name}.png`)}`, { session }));

// The page as someone signed in with `session` reads it, or a visitor.
async function page(session?: string) {
  const pub = await readPublicConfig(request("/reading", { session }));
  return renderToStaticMarkup(await ReadingPage({ pub, bar: null }));
}

describe("the reading page and its pictures (#841)", () => {
  it("shows a visitor only the feeds on boards open to them, and never reads the others", async () => {
    const html = await page();
    expect(html).toContain("Public story");
    expect(html).toContain(`/api/feed/picture?feed=town&amp;p=${pictureId(`${base}/public.png`)}`);
    for (const secret of ["Secret plans", "Lab notes", "lab-notes", "secret"]) expect(html).not.toContain(secret);
    expect(hits["/private.xml"]).toBeUndefined();
    // Nor through the picture route, by the private feed or by the public one.
    expect((await picture("lab-notes", "secret")).status).toBe(404);
    expect((await picture("town", "secret")).status).toBe(404);
    expect(hits["/private.xml"]).toBeUndefined();
    expect(hits["/secret.png"]).toBeUndefined();
    const ok = await picture("town", "public");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(ok.headers.get("cache-control")).toBe("private, max-age=3600");
  });

  it("gives a member the feeds on boards shared with them, and no one else's", async () => {
    const sams = await page(sam);
    expect(sams).toContain("Secret plans");
    expect(sams).toContain("Public story");
    expect((await picture("lab-notes", "secret", sam)).status).toBe(200);
    const kims = await page(kim);
    expect(kims).not.toContain("Secret plans");
    expect((await picture("lab-notes", "secret", kim)).status).toBe(404);
  });

  it("gives the admin every feed", async () => {
    expect(await page(admin)).toContain("Secret plans");
    expect((await picture("lab-notes", "secret", admin)).status).toBe(200);
  });

  // #1183: pictures are the page's and the card's, whose page may be closed.
  it("gives a picture only to whoever may open the reading page or has its card", async () => {
    const before = await fs.readFile(configPath, "utf8");
    const set = async (permissions: object, pictures = false) => {
      const config = YAML.load(before) as { auth?: object; widgets: object[] };
      await fs.writeFile(configPath, YAML.dump({ ...config, auth: { ...config.auth, permissions }, widgets: config.widgets.map((w) => ({ ...w, pictures })) }), "utf8");
    };
    try {
      await set({ everyone: [], members: ["readingPage"] });
      const [visitor, member] = [await readPublicConfig(request("/")), await readPublicConfig(request("/", { session: sam }))];
      expect([visitor.access.can.has("readingPage"), member.access.can.has("readingPage")]).toEqual([false, true]);
      expect((await picture("town", "public")).status).toBe(404);
      expect((await picture("town", "public", sam)).status).toBe(200);
      expect((await picture("lab-notes", "secret")).status).toBe(404);
      expect((await picture("lab-notes", "secret", sam)).status).toBe(200);
      expect((await picture("lab-notes", "secret", kim)).status).toBe(404);
      // One its card shows too is still theirs with the page closed.
      await set({ everyone: [], members: [] }, true);
      expect((await picture("town", "public")).status).toBe(200);
      expect((await picture("lab-notes", "secret")).status).toBe(404);
    } finally {
      await fs.writeFile(configPath, before, "utf8");
    }
  });

  it("answers a picture it doesn't know, or an address, as missing", async () => {
    expect((await GET(request(`/api/feed/picture?feed=town&p=${encodeURIComponent(`${base}/public.png`)}`))).status).toBe(404);
    expect((await GET(request("/api/feed/picture?feed=town&p=nope"))).status).toBe(404);
    expect((await GET(request("/api/feed/picture"))).status).toBe(404);
  });

  // The review of #1228: a card's few stories, of two feeds listed oldest
  // first, aren't among the thirty the page has of them.
  it("finds a picture on the card's own list that the page's doesn't reach", async () => {
    const raw = await fs.readFile(configPath, "utf8");
    const config = YAML.load(raw) as { widgets: Record<string, unknown>[] };
    config.widgets[0] = { id: "town", type: "feed", urls: [`${base}/old-a.xml`, `${base}/old-b.xml`], count: 2, pictures: true };
    await fs.writeFile(configPath, YAML.dump(config), "utf8");
    const later = new Date(Date.now() + 2000);
    await fs.utimes(configPath, later, later);
    expect((await picture("town", "old-1")).status).toBe(200);
    expect((await picture("town", "old-29")).status).toBe(200);
    await fs.writeFile(configPath, raw, "utf8");
    const back = new Date(Date.now() + 4000);
    await fs.utimes(configPath, back, back);
  });

  // #1432: one in a story's text, by the story's id.
  it("gives a picture in a story's text to whoever may read the story, and only from that story", async () => {
    const before = await fs.readFile(configPath, "utf8");
    const { storyId } = await import("@/lib/story");
    const id = storyId({ url: "https://example.com/whole", title: "", publishedAt: null });
    const inText = (name: string, session?: string, story = id, feed = "lab-notes") => GET(request(`/api/feed/picture?feed=${feed}&story=${encodeURIComponent(story)}&p=${pictureId(`${base}/${name}.png`)}`, { session }));
    let at = Date.now() + 20_000;
    const set = async (more: object, permissions: object = {}) => {
      const config = YAML.load(before) as { auth?: object; widgets: { id: string }[] };
      const widgets = config.widgets.map((w) => (w.id === "lab-notes" ? { ...w, urls: [`${base}/whole.xml`], ...more } : w));
      await fs.writeFile(configPath, YAML.dump({ ...config, auth: { ...config.auth, permissions }, widgets }), "utf8");
      await fs.utimes(configPath, new Date((at += 5_000)), new Date(at));
    };
    try {
      await set({});
      const ok = await inText("in-text-large", sam);
      expect([ok.status, ok.headers.get("content-type")]).toEqual([200, "image/png"]);
      expect((await inText("in-text-large")).status).toBe(404);
      expect((await inText("in-text-large", kim)).status).toBe(404);
      // The size that wasn't picked, a picture of another kind, another
      // story, and no story.
      expect((await inText("in-text", sam)).status).toBe(404);
      expect((await inText("public", sam)).status).toBe(404);
      expect((await inText("in-text-large", sam, "A".repeat(22))).status).toBe(404);
      expect((await inText("in-text-large", sam, "")).status).toBe(404);
      expect((await inText("in-text-large", sam, id, "town")).status).toBe(404);
      expect(hits["/in-text.png"]).toBeUndefined();
      // Off Reading's pictures, though the card itself shows its own.
      await set({ reading: "noPictures", pictures: true });
      expect((await inText("in-text-large", sam)).status).toBe(404);
      expect((await picture("lab-notes", "whole", sam)).status).toBe(502);
      await set({ reading: "hidden" });
      expect((await inText("in-text-large", sam)).status).toBe(404);
      await set({ pictures: true }, { everyone: [], members: [] });
      expect((await inText("in-text-large", sam)).status).toBe(404);
    } finally {
      await fs.writeFile(configPath, before, "utf8");
      await fs.utimes(configPath, new Date((at += 5_000)), new Date(at));
    }
  });

  it("holds each story's pictures to its own feed's address, whatever else is on the card", async () => {
    const before = await fs.readFile(configPath, "utf8");
    const { storyId } = await import("@/lib/story");
    const config = YAML.load(before) as { widgets: Record<string, unknown>[] };
    config.widgets[0].urls = [`${base}/public.xml`, `${besideBase}/feed.xml`];
    await fs.writeFile(configPath, YAML.dump(config), "utf8");
    await fs.utimes(configPath, new Date(Date.now() + 40_000), new Date(Date.now() + 40_000));
    const asked = { ...hits };
    try {
      const at = (address: string, story = "") => GET(request(`/api/feed/picture?feed=town${story}&p=${pictureId(address)}`));
      expect((await at(`${besideBase}/own.png`)).status).toBe(200);
      expect((await at(`${base}/old-1.png`)).status).toBe(502);
      const other = `&story=${storyId({ url: "https://beside.example/other", title: "", publishedAt: null })}`;
      expect((await at(`${base}/old-2.png`, other)).status).toBe(502);
      expect([hits["/old-1.png"], hits["/old-2.png"]]).toEqual([asked["/old-1.png"], asked["/old-2.png"]]);
      // One the feed at that address names too is that feed's own.
      expect((await at(`${base}/public.png`)).status).toBe(200);
    } finally {
      await fs.writeFile(configPath, before, "utf8");
      await fs.utimes(configPath, new Date(Date.now() + 50_000), new Date(Date.now() + 50_000));
    }
  });

  // Last, as it changes the file: a card kept off Reading's pictures, and
  // one kept off Reading.
  it("leaves out a card kept off Reading, and the pictures of one kept off them (#1147)", async () => {
    const config = YAML.load(await fs.readFile(configPath, "utf8")) as { widgets: Record<string, unknown>[] };
    config.widgets[0].reading = "noPictures";
    config.widgets[1].reading = "hidden";
    await fs.writeFile(configPath, YAML.dump(config), "utf8");
    const later = new Date(Date.now() + 60_000);
    await fs.utimes(configPath, later, later);
    const html = await page(admin);
    expect(html).toContain("Public story");
    expect(html).not.toContain("/api/feed/picture");
    expect(html).not.toContain("Secret plans");
    const seen = hits["/public.png"] ?? 0;
    expect((await picture("town", "public", admin)).status).toBe(404);
    expect((await picture("lab-notes", "secret", admin)).status).toBe(404);
    expect(hits["/public.png"] ?? 0).toBe(seen);

    // A card that shows them itself (#1228) has them whatever the page does,
    // for those who can see the card, and the page still doesn't.
    config.widgets[0].pictures = true;
    config.widgets[1].pictures = true;
    await fs.writeFile(configPath, YAML.dump(config), "utf8");
    const again = new Date(Date.now() + 70_000);
    await fs.utimes(configPath, again, again);
    expect((await picture("town", "public")).status).toBe(200);
    expect((await picture("lab-notes", "secret", sam)).status).toBe(200);
    expect((await picture("lab-notes", "secret")).status).toBe(404);
    expect((await picture("lab-notes", "secret", kim)).status).toBe(404);
    expect(await page(admin)).not.toContain("/api/feed/picture");
  });
});
