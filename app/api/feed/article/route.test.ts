import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import type http from "node:http";
import * as YAML from "js-yaml";
import { adminSession, memberSession, request, useScratchConfig } from "@/lib/testing/routes";
import { outsideWorld } from "@/lib/testing/outside";

// Who may have a story's article fetched, and how often (#1437), on an
// internet of the test's own: `world.asked` is every request that left.
let POST: typeof import("./route").POST;
let picture: typeof import("../picture/route").GET;
let pictureId: typeof import("@/lib/feed-picture").pictureId;
let story: typeof import("@/lib/story");
let forget: typeof import("@/lib/article-page").forgetArticlePages;
let articlePage: typeof import("@/lib/article-page").articlePage;
let fetchFeeds: typeof import("@/lib/feed").fetchFeeds;
let readPublicConfig: typeof import("@/lib/api-auth").readPublicConfig;
let world: Awaited<ReturnType<typeof outsideWorld>>;
let admin: string;
let sam: string;
let kim: string;
let configPath: string;
let saved = Date.now();

const WORDS = "The council agreed on Tuesday to keep the footbridge open while the river work goes on, after two hours of talk. ";
const PAGE = `<!doctype html><html lang="en"><head><title>Bridge</title></head><body><nav><a href="/">Home</a></nav><article><h1>Bridge stays open</h1><p>${WORDS.repeat(3)}</p><p><img src="/bridge.png" width="800" height="600"></p><p>${WORDS.repeat(3)}</p></article></body></html>`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const item = (path: string, more = "<description>A summary.</description>") => `<item><title>${path}</title><link>https://news.example/${path}</link>${more}</item>`;
const carries = (html: string) => `<description>A summary.</description><content:encoded><![CDATA[${html}]]></content:encoded>`;
const feed = (items: string) => `<rss><channel><title>The Courier</title>${items}</channel></rss>`;
const FEEDS: Record<string, string> = {
  "https://feeds.example/town.xml": feed([item("bridge"), item("shut"), item("whole", carries(`<p>${WORDS.repeat(8)}</p>`.repeat(5))), "<item><title>No page</title><description>A summary.</description></item>", ...Array.from({ length: 26 }, (_, n) => item(`n${n}`))].join("")),
  "https://feeds.example/more.xml": feed(Array.from({ length: 30 }, (_, n) => item(`m${n}`)).join("")),
  "https://feeds.example/lab.xml": feed(item("secret")),
  // What a feed may have of a story: its start, all of it, words its page
  // hasn't, and the start of one whose site turns this server away.
  "https://feeds.example/starts.xml": feed(
    [item("bridge", carries(`<p>${WORDS.repeat(3)}</p>`)), item("brief", carries(`<p>${WORDS.repeat(4)}</p>`)), item("other", carries(`<p>${"She has written every day since, and says why she won't stop. ".repeat(5)}</p>`)), item("shut", carries(`<p>${WORDS.repeat(3)}</p>`)), item("long", carries(`<p>${WORDS.repeat(4)}</p>`.repeat(6) + '<p><a href="https://news.example/long">Continue reading</a></p>'))].join("")
  ),
  "https://feeds.example/strips.xml": feed(["bridge", "strip"].map((path) => item(path, `<description><![CDATA[<img src="/${path}-small.png">]]></description>`)).join("")),
};
const idOf = (path: string) => story.storyId({ url: `https://news.example/${path}`, title: path, publishedAt: null });

type Set = { town?: object; lab?: object; permissions?: object };
async function write({ town = {}, lab = {}, permissions }: Set = {}) {
  // The accounts are kept as they are.
  const { auth } = (YAML.load(await fs.readFile(configPath, "utf8").catch(() => "{}")) ?? {}) as { auth?: object };
  await fs.writeFile(
    configPath,
    YAML.dump({
      auth: { ...auth, permissions },
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "town" }, { widget: "more" }] } },
        { id: "lab", name: "Lab", visibility: "private", audience: { users: ["sam"] }, layout: { sections: [{ widget: "lab" }] } },
      ],
      widgets: [
        { id: "town", type: "feed", urls: ["https://feeds.example/town.xml"], fullArticles: true, ...town },
        { id: "more", type: "feed", urls: ["https://feeds.example/more.xml"], fullArticles: true },
        { id: "lab", type: "feed", urls: ["https://feeds.example/lab.xml"], fullArticles: true, ...lab },
      ],
    }),
    "utf8",
  );
  await fs.utimes(configPath, new Date((saved += 5_000)), new Date(saved));
}

// Each from an address of its own, so the limit is met only where it's tested.
let from = 0;
const ask = (path: string, { session, feed: card = "town", headers = {}, body }: { session?: string; feed?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
  POST(request("/api/feed/article", { method: "POST", session, headers: { "x-forwarded-for": `198.51.100.${(from = (from + 1) % 250)}`, ...headers }, body: body ?? { feed: card, story: idOf(path) } }));

beforeAll(async () => {
  configPath = await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  vi.stubGlobal("fetch", vi.fn(async (address: string) => (FEEDS[address] ? new Response(FEEDS[address]) : new Response(null, { status: 500 }))));
  const answer = (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (req.url === "/bridge.png") return void res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    if (req.url === "/strip") return void res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Strip</title><img src='/strip.png'>");
    if (req.url?.startsWith("/shut")) return void res.writeHead(403, { "content-type": "text/html" }).end("No");
    if (req.url === "/brief") return void res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Brief</title><article><p>${WORDS.repeat(4)}</p></article>`);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
  };
  world = await outsideWorld({ "news.example": { at: "93.184.216.34", answer } });
  await write();
  ({ POST } = await import("./route"));
  ({ GET: picture } = await import("../picture/route"));
  ({ pictureId } = await import("@/lib/feed-picture"));
  story = await import("@/lib/story");
  ({ articlePage, forgetArticlePages: forget } = await import("@/lib/article-page"));
  ({ fetchFeeds } = await import("@/lib/feed"));
  ({ readPublicConfig } = await import("@/lib/api-auth"));
  admin = await adminSession();
  sam = await memberSession("sam");
  kim = await memberSession("kim");
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await world.close();
});
beforeEach(() => {
  forget();
  world.asked.length = 0;
});

describe("a story's article, for someone who opened it (#1437)", () => {
  it("is fetched for a member and an admin, and not for a visitor unless an admin says so", async () => {
    await write();
    expect((await ask("bridge")).status).toBe(404);
    expect(world.asked).toEqual([]);
    const res = await ask("bridge", { session: kim });
    expect([res.status, res.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    const text = await res.json();
    expect(text).toMatchObject({ lang: "en" });
    expect(JSON.stringify(text)).toContain("keep the footbridge open");
    expect(JSON.stringify(text)).toContain(`/api/feed/picture?feed=town&story=${idOf("bridge")}&p=${pictureId("https://news.example/bridge.png")}`);
    // Where its picture is from stays here.
    expect(JSON.stringify(text)).not.toContain("news.example/bridge.png");
    // An admin's is the same one, and no second visit to the site.
    expect(await (await ask("bridge", { session: admin })).json()).toEqual(text);
    expect(world.asked.map((a) => a.path)).toEqual(["/bridge"]);
    // Kept, and still not a visitor's.
    expect((await ask("bridge")).status).toBe(404);
    await write({ permissions: { everyone: ["readingPage", "fullArticles"] } });
    expect((await ask("bridge")).status).toBe(200);
    await write({ permissions: { members: ["mediaPage"] } });
    expect((await ask("bridge", { session: kim })).status).toBe(404);
    // With no Reading page there's no story to open.
    await write({ permissions: { everyone: [], members: ["fullArticles"] } });
    expect((await ask("bridge", { session: kim })).status).toBe(404);
    expect(world.asked).toHaveLength(1);
  });

  it("is never fetched for a card that isn't set to, isn't theirs, or is kept off Reading", async () => {
    await write({ town: { fullArticles: false } });
    expect((await ask("bridge", { session: admin })).status).toBe(404);
    await write({ town: { fullArticles: undefined } });
    expect((await ask("bridge", { session: admin })).status).toBe(404);
    await write({ town: { reading: "hidden" } });
    expect((await ask("bridge", { session: admin })).status).toBe(404);
    await write();
    expect((await ask("secret", { session: kim, feed: "lab" })).status).toBe(404);
    expect((await ask("secret", { session: kim })).status).toBe(404);
    expect((await ask("bridge", { session: kim, feed: "nobody" })).status).toBe(404);
    expect(world.asked).toEqual([]);
    expect((await ask("secret", { session: sam, feed: "lab" })).status).toBe(200);
  });

  it("is asked for by a story's id, and never by an address", async () => {
    await write();
    const bodies = [null, [], "bridge", { feed: "town" }, { feed: "town", story: "https://news.example/bridge" }, { feed: "town", story: "https://elsewhere.example/" }, { feed: "town", story: "http://192.168.1.1/" }, { feed: "town", story: { url: "https://news.example/bridge" } }, { feed: ["town"], story: idOf("bridge") }, { feed: "town", url: "https://news.example/bridge" }];
    for (const body of bodies) expect((await ask("", { session: admin, body })).status, JSON.stringify(body)).toBe(404);
    // One named too is no help.
    await ask("", { session: admin, body: { feed: "town", story: idOf("bridge"), url: "https://elsewhere.example/" } });
    expect(world.asked.map((a) => `${a.host}${a.path}`)).toEqual(["news.example/bridge"]);
  });

  it("is only for this site's own pages to ask for", async () => {
    await write({ permissions: { everyone: ["readingPage", "fullArticles"] } });
    for (const headers of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "", origin: "https://elsewhere.example" }] as Record<string, string>[]) expect((await ask("bridge", { headers })).status).toBe(403);
    expect(world.asked).toEqual([]);
  });

  it("asks no site for a story whose feed has it whole, or that has no page", async () => {
    await write();
    expect(JSON.stringify(await (await ask("whole", { session: kim })).json())).toContain("footbridge");
    const none = story.storyId({ url: "", title: "No page", publishedAt: null });
    expect(await (await ask("", { session: kim, body: { feed: "town", story: none } })).json()).toEqual({ none: "summaryOnly" });
    expect(world.asked).toEqual([]);
  });

  // A feed's own text that may be only the start of its story.
  it("is asked for when its feed may have only its start, which is shown when the page has no more of it", async () => {
    await write({ town: { urls: ["https://feeds.example/starts.xml"] } });
    const card = (await readPublicConfig(request("/", { session: kim }))).config.widgets.find((w) => w.id === "town") as Parameters<typeof story.readStory>[0];
    // Until then there's what the feed has, for when it can't be had.
    expect(await story.readStory(card, idOf("bridge"), true)).toMatchObject({ story: { text: { none: "canFetch", own: { start: "maybe" } } } });
    expect(await story.readStory(card, idOf("bridge"))).toMatchObject({ story: { text: { start: "maybe" } } });
    const of = async (path: string) => {
      const text = await (await ask(path, { session: kim })).json();
      return { nodes: text.article.nodes.length, start: text.start, said: JSON.stringify(text) };
    };
    // The page has the feed's words and more: a picture and another paragraph.
    expect(await of("bridge")).toMatchObject({ nodes: 3, start: undefined });
    // It has the same and no more, so that was all of it.
    expect(await of("brief")).toMatchObject({ nodes: 1, start: undefined });
    // What it has is something else, or it can't be had.
    const other = await of("other");
    expect(other).toMatchObject({ nodes: 1, start: "maybe" });
    expect(other.said).toContain("since, and says why");
    expect(await of("shut")).toMatchObject({ nodes: 1, start: "maybe" });
    expect(await of("long")).toMatchObject({ start: "surely" });
    expect(world.asked.map((a) => a.path)).toEqual(["/bridge", "/brief", "/other", "/shut", "/long"]);
    // Its page's pictures are had as any fetched article's are.
    expect(await story.storyPicture(card, idOf("bridge"), pictureId("https://news.example/bridge.png"), true)).toEqual({ address: "https://news.example/bridge.png", feeds: [] });
  });

  // A comic (#1430), or an article whose feed has only its picture.
  it("is asked for when its feed has a picture and no words, which is shown when the page has no article", async () => {
    await write({ town: { urls: ["https://feeds.example/strips.xml"] } });
    const card = async () => (await readPublicConfig(request("/", { session: kim }))).config.widgets.find((w) => w.id === "town") as Parameters<typeof story.readStory>[0];
    const picturesOf = async (path: string) => {
      const text = JSON.stringify(await (await ask(path, { session: kim })).json());
      return { said: text.includes("keep the footbridge open"), pictures: ["-small", ""].filter((size) => text.includes(pictureId(`https://news.example/${path}${size}.png`))) };
    };
    expect(await story.readStory(await card(), idOf("strip"), true)).toMatchObject({ story: { text: { none: "canFetch" } } });
    expect(await picturesOf("strip")).toEqual({ said: false, pictures: ["-small"] });
    expect(await picturesOf("strip")).toEqual({ said: false, pictures: ["-small"] });
    expect(await picturesOf("bridge")).toEqual({ said: true, pictures: [""] });
    expect(world.asked.map((a) => a.path)).toEqual(["/strip", "/bridge"]);
    // Each picture is had by who gave it: its feed's, or its page's.
    const from = (path: string, size: string) => card().then((c) => story.storyPicture(c, idOf(path), pictureId(`https://news.example/${path}${size}.png`), true));
    expect(await from("strip", "-small")).toEqual({ address: "https://news.example/strip-small.png", feeds: ["https://feeds.example/strips.xml"] });
    expect(await from("bridge", "")).toEqual({ address: "https://news.example/bridge.png", feeds: [] });
  });

  it("says why there's none, and doesn't ask the site again", async () => {
    await write();
    for (let n = 0; n < 3; n++) expect(await (await ask("shut", { session: kim })).json()).toEqual({ none: "refused" });
    expect(world.asked).toHaveLength(1);
  });

  it("is fetched thirty times in ten minutes for one address, and what's here already costs nothing", async () => {
    await write();
    const headers = { "x-forwarded-for": "203.0.113.9" };
    const again = async (path: string, card = "town") => (await ask(path, { session: kim, feed: card, headers })).status;
    for (let n = 0; n < 26; n++) expect(await again(`n${n}`)).toBe(200);
    for (let n = 0; n < 40; n++) expect(await again("n0")).toBe(200);
    for (let n = 0; n < 5; n++) expect(await again("whole")).toBe(200);
    for (let n = 0; n < 4; n++) expect(await again(`m${n}`, "more")).toBe(200);
    const res = await ask("m4", { session: kim, feed: "more", headers });
    expect(res.status).toBe(429);
    const wait = Number(res.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
    expect(world.asked).toHaveLength(30);
    // One fetched before is still theirs, and another address isn't held up.
    expect(await again("n1")).toBe(200);
    expect((await ask("m4", { session: kim, feed: "more" })).status).toBe(200);
    expect(world.asked).toHaveLength(31);
  }, 60_000);
});

// Two of the site's stories, asked for and refused.
const turnedAway = async () => {
  for (const path of ["shut", "shut/2"]) await articlePage(`https://news.example/${path}`);
};

describe("a site that turns this server away", () => {
  it("is named to an admin, by the feed that has its stories, and to nobody else", async () => {
    await write();
    const { GET: health } = await import("../health/route");
    const of = async (session?: string) => {
      const res = await health(request("/api/feed/health", { session }));
      return res.status === 200 ? (await res.json()).health["https://feeds.example/town.xml"] : res.status;
    };
    await ask("bridge", { session: kim });
    expect(await of(admin)).toMatchObject({ ok: true });
    expect(await of(admin)).not.toHaveProperty("away");
    forget();
    await turnedAway();
    expect(await of(admin)).toMatchObject({ ok: true, away: ["news.example"] });
    expect([await of(kim), await of()]).toEqual([401, 401]);
  });
});

describe("reading a story", () => {
  const read = async (path: string, session?: string) => {
    const pub = await readPublicConfig(request("/reading", { session }));
    const card = story.storyCard(pub, "town")!;
    const got = await story.readStory(card, idOf(path), story.mayFetch(card, pub.access));
    return "story" in got ? got.story.text : got;
  };
  it("fetches nothing itself, and says when someone may have it fetched", async () => {
    await write();
    expect(await read("bridge")).toEqual({ none: "summaryOnly" });
    expect(await read("bridge", kim)).toEqual({ none: "canFetch" });
    expect(world.asked).toEqual([]);
    await ask("bridge", { session: kim });
    expect(await read("bridge", kim)).toHaveProperty("article");
    expect(await read("bridge")).toEqual({ none: "summaryOnly" });
    await ask("shut", { session: kim });
    expect(await read("shut", kim)).toEqual({ none: "refused" });
    // Turned off, what was fetched isn't shown either.
    await write({ town: { fullArticles: false } });
    expect(await read("bridge", kim)).toEqual({ none: "summaryOnly" });
  });

  it("is offered by a list when there's something to read, or to fetch, and asks no site (#1431)", async () => {
    await write();
    const pages = async (session?: string) => {
      const pub = await readPublicConfig(request("/reading", { session }));
      const card = story.storyCard(pub, "town")!;
      const { items } = (await fetchFeeds(["https://feeds.example/town.xml"], 4))!;
      return items.map((i) => story.storyPage(card, i, pub.access));
    };
    const page = (path: string) => `/reading/town/${idOf(path)}`;
    // In the feed's order: bridge, shut, whole, and one with no address.
    expect(await pages()).toEqual([undefined, undefined, page("whole"), undefined]);
    expect(await pages(kim)).toEqual([page("bridge"), page("shut"), page("whole"), undefined]);
    expect(world.asked).toEqual([]);
    // One that couldn't be had leads to its site until it's worth asking again.
    await ask("bridge", { session: kim });
    await ask("shut", { session: kim });
    expect(await pages(kim)).toEqual([page("bridge"), undefined, page("whole"), undefined]);
    // So do the rest of a site that turns this server away.
    forget();
    await turnedAway();
    expect(await pages(kim)).toEqual([undefined, undefined, page("whole"), undefined]);
    world.asked.length = 0;
    expect(await (await ask("bridge", { session: kim })).json()).toEqual({ none: "refused" });
    expect(world.asked).toEqual([]);
    await write({ town: { fullArticles: false } });
    expect(await pages(kim)).toEqual([undefined, undefined, page("whole"), undefined]);
  });

  it("has a fetched article's pictures for whoever may have the article", async () => {
    await write();
    const get = (session?: string) => picture(request(`/api/feed/picture?feed=town&story=${idOf("bridge")}&p=${pictureId("https://news.example/bridge.png")}`, { session }));
    expect((await get(kim)).status).toBe(404);
    await ask("bridge", { session: kim });
    expect((await get()).status).toBe(404);
    expect(world.asked.map((a) => a.path)).toEqual(["/bridge"]);
    expect((await get(kim)).status).toBe(200);
    await write({ town: { reading: "noPictures" } });
    expect((await get(kim)).status).toBe(404);
    expect(JSON.stringify(await (await ask("bridge", { session: kim })).json())).not.toContain("/api/feed/picture");
  });
});
