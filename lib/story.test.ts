import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fetchFeeds, parseFeed } from "./feed";
import { READING_PER_FEED } from "./reading";
import { pictureId, pictureSrc } from "./feed-picture";
import { readStory, storyCard, storyId, storyPage, storyPicture, withPictures, type StoryAnswer } from "./story";
import { feedSchema, type InstanceOf } from "./schema";
import { storyHref } from "./story-href";
import { ADMIN_ACCESS } from "./permissions";

const LONG = "A sentence that says a little more of the story. ".repeat(12).trim();
const item = (n: number, body: string, more = "") =>
  `<item><title>Story ${n}</title><link>https://news.example/${n}</link><pubDate>${new Date(Date.UTC(2026, 0, 40 - n)).toUTCString()}</pubDate>${body}${more}</item>`;
const rss = (title: string, items: string) => `<rss><channel><title>${title}</title><language>en-gb</language>${items}</channel></rss>`;
const FEEDS: Record<string, string> = {
  "https://a.example/feed": rss("The Courier", item(1, `<content:encoded><![CDATA[<h1>Up</h1><p>${LONG} <a href="/more">More</a></p><p><img src="/a.png"></p><script>x()</script>]]></content:encoded>`, "<dc:creator>Ada</dc:creator>") + item(2, "<description>Only a summary.</description>") + item(3, `<content:encoded><![CDATA[<figure><img src="/b.png"><figcaption>${LONG}</figcaption></figure>]]></content:encoded>`) + item(4, '<description>A summary.</description><enclosure url="/lead.png" type="image/png"/>')),
  "https://b.example/feed": rss("The Post", Array.from({ length: 40 }, (_, n) => item(100 + n, "")).join("")),
  "https://c.example/feed": rss("The Copy", item(2, `<content:encoded><![CDATA[<p>${LONG} These are another feed's words.</p>]]></content:encoded>`)),
  "https://comic.example/feed": rss("Strips", item(1, `<description><![CDATA[<img src="/one.png" title="It was never about the bridge." alt="It was never about the bridge.">]]></description>`) + item(2, '<description><![CDATA[<p><img src="/two.png" alt="Story 2"></p>]]></description>')),
  "https://parts.example/feed": rss("Parts", item(1, `<description>A summary.</description><content:encoded><![CDATA[<p>${LONG}</p>]]></content:encoded>`) + item(2, `<description>A summary.</description><content:encoded><![CDATA[${`<p>${LONG}</p>`.repeat(6)}<p><a href="https://news.example/2">Continue reading</a></p>]]></content:encoded>`)),
  "https://long.example/feed": rss("Long", item(1, `<content:encoded>&lt;p&gt;${"word ".repeat(60_000)}</content:encoded>`)),
};
beforeAll(() => {
  vi.stubGlobal("fetch", vi.fn(async (address: string) => (FEEDS[address] ? new Response(FEEDS[address]) : new Response(null, { status: 500 }))));
});
afterAll(() => vi.unstubAllGlobals());

const card = (urls: string[], more: object = {}): InstanceOf<"feed"> => ({ ...feedSchema.parse({ urls, ...more }), id: "news", type: "feed" }) as InstanceOf<"feed">;
const idOf = (n: number) => storyId({ url: `https://news.example/${n}`, title: "", publishedAt: null });
const story = (answer: StoryAnswer) => ("story" in answer ? answer.story : null);

describe("readStory", () => {
  it("has a story's own facts, and its text made safe", async () => {
    const got = story(await readStory(card(["https://a.example/feed"]), idOf(1)));
    expect(got).toEqual({
      id: idOf(1),
      key: "https://news.example/1",
      title: "Story 1",
      url: "https://news.example/1",
      publishedAt: Date.UTC(2026, 0, 39),
      author: "Ada",
      feed: "The Courier",
      lang: "en-gb",
      text: {
        lang: "en-gb",
        dir: "ltr",
        // Nothing tells whether that's all of it.
        start: "maybe",
        article: {
          nodes: [
            { tag: "h2", children: ["Up"] },
            { tag: "p", children: [`${LONG} `, { tag: "a", href: "https://news.example/more", children: ["More"] }] },
            { tag: "p", children: [{ tag: "img", src: `/api/feed/picture?feed=news&story=${idOf(1)}&p=${pictureId("https://news.example/a.png")}`, alt: "" }] },
          ],
        },
      },
      newer: null,
      older: { id: idOf(2), title: "Story 2" },
      others: {
        list: "The Courier",
        newer: [],
        older: [2, 3, 4].map((n) => ({ key: `https://news.example/${n}`, title: `Story ${n}`, url: `https://news.example/${n}`, publishedAt: Date.UTC(2026, 0, 40 - n), lang: "en-gb", ...(n === 3 ? { page: storyHref("news", idOf(3)) } : {}) })),
      },
    });
  });

  it("says why there's no text, or no story", async () => {
    const a = card(["https://a.example/feed"], { title: "Local" });
    const second = story(await readStory(a, idOf(2)));
    expect(second?.text).toEqual({ none: "summaryOnly" });
    expect([second?.feed, second?.newer?.title, second?.older?.title]).toEqual(["Local", "Story 1", "Story 3"]);
    expect(await readStory(a, idOf(9))).toEqual({ missing: "story" });
    for (const id of ["", "https://news.example/1", "../../etc/passwd", `${idOf(1)}x`, "__proto__"]) expect(await readStory(a, id)).toEqual({ missing: "story" });
    expect(await readStory(card(["https://down.example/feed"]), idOf(1))).toEqual({ missing: "feed" });
  });

  it("finds a story wherever its card's list has it, and no further", async () => {
    const both = card(["https://a.example/feed", "https://b.example/feed"]);
    const got = story(await readStory(both, idOf(1)));
    expect(got?.feed).toBe("The Courier");
    expect(story(await readStory(card(["https://b.example/feed"]), idOf(100 + READING_PER_FEED - 1)))?.older).toBeNull();
    expect(await readStory(card(["https://b.example/feed"]), idOf(100 + READING_PER_FEED))).toEqual({ missing: "story" });
  });

  // For a wide screen to have beside it (#1430).
  it("has the eight nearest to it in its list, in the list's order, and leads to a page only where they'd be read", async () => {
    const near = async (n: number) => {
      const { newer, older } = story(await readStory(card(["https://b.example/feed"]), idOf(100 + n)))!.others;
      return { newer: newer.map((o) => Number(o.title.slice(6)) - 100), older: older.map((o) => Number(o.title.slice(6)) - 100), pages: [...newer, ...older].filter((o) => o.page).length };
    };
    expect(await near(0)).toEqual({ newer: [], older: [1, 2, 3, 4, 5, 6, 7, 8], pages: 0 });
    expect(await near(10)).toEqual({ newer: [6, 7, 8, 9], older: [11, 12, 13, 14], pages: 0 });
    expect(await near(2)).toEqual({ newer: [0, 1], older: [3, 4, 5, 6, 7, 8], pages: 0 });
    // No further than the list goes.
    expect((await near(READING_PER_FEED - 1)).newer).toEqual([21, 22, 23, 24, 25, 26, 27, 28]);
  });

  // Two feeds may have a story at one address, each with words of its own.
  it("has the text its own feed carries, and never another's on the card", async () => {
    const both = card(["https://a.example/feed", "https://c.example/feed"]);
    const got = story(await readStory(both, idOf(2)));
    expect([got?.feed, got?.text]).toEqual(["The Courier", { none: "summaryOnly" }]);
    const alone = story(await readStory(card(["https://c.example/feed"]), idOf(2)));
    expect(JSON.stringify(alone?.text)).toContain("another feed's words");
    // Which of them it's from is the server's to know.
    expect(JSON.stringify(got)).not.toContain("a.example");
  });

  // For a list to lead to (#1431).
  it("has a page to open when its feed carries its text, and none when it has a summary", async () => {
    const both = card(["https://a.example/feed"]);
    const pages = (await fetchFeeds(both.urls, 4))!.items.map((i) => storyPage(both, i));
    expect(pages).toEqual([storyHref("news", idOf(1)), undefined, storyHref("news", idOf(3)), undefined]);
    const { older } = story(await readStory(both, idOf(1)))!.others;
    expect(older.map((o) => o.page)).toEqual(pages.slice(1));
  });

  it("says when its feed may have only its start, and which of them surely has", async () => {
    const parts = card(["https://parts.example/feed"]);
    expect(story(await readStory(parts, idOf(1)))?.text).toMatchObject({ start: "maybe", article: { nodes: [{ tag: "p" }] } });
    expect(story(await readStory(parts, idOf(2)))?.text).toMatchObject({ start: "surely" });
  });

  it("says when a story was cut short", async () => {
    const text = story(await readStory(card(["https://long.example/feed"]), idOf(1)))?.text;
    expect(text && "article" in text && [text.article.cut, text.start]).toEqual([true, undefined]);
  });
});

describe("a story's pictures (#1432)", () => {
  const a = (more: object = {}) => card(["https://a.example/feed"], more);
  const b = "https://news.example/b.png";
  it("are at this server's own addresses, never where they're from", async () => {
    const got = await readStory(a(), idOf(3));
    expect(JSON.stringify(got)).toContain(pictureSrc("news", b, idOf(3)));
    expect(JSON.stringify(got)).not.toContain(b);
    // One its text shows isn't its lead too.
    expect(story(got)?.picture).toBeUndefined();
    expect(story(await readStory(a(), idOf(4)))?.picture).toBe(pictureSrc("news", "https://news.example/lead.png"));
  });

  it("are found by their names in that story, and no other", async () => {
    expect((await storyPicture(a(), idOf(3), pictureId(b)))?.address).toBe(b);
    expect(await storyPicture(a(), idOf(1), pictureId(b))).toBeNull();
    expect(await storyPicture(a(), idOf(9), pictureId(b))).toBeNull();
    for (const name of ["", b, "undefined"]) expect(await storyPicture(a(), idOf(3), name)).toBeNull();
  });

  it("are none on a card kept off Reading's pictures", async () => {
    const plain = a({ reading: "noPictures" });
    expect(JSON.stringify(await readStory(plain, idOf(1)))).not.toContain("/api/feed/picture");
    expect(story(await readStory(plain, idOf(4)))?.picture).toBeUndefined();
    // A picture and its caption alone are nothing without the picture.
    expect(story(await readStory(plain, idOf(3)))?.text).toEqual({ none: "summaryOnly" });
    expect(await storyPicture(plain, idOf(3), pictureId(b))).toBeNull();
  });
});

describe("a comic, whose feed has its picture and not a word (#1430)", () => {
  const comic = (more: object = {}) => card(["https://comic.example/feed"], more);
  it("is shown here, with what it says when it's pointed at under it", async () => {
    const got = story(await readStory(comic(), idOf(1)));
    const at = (name: string, n: number) => pictureSrc("news", `https://news.example/${name}.png`, idOf(n));
    expect(got?.text).toMatchObject({ article: { nodes: [{ tag: "figure", children: [{ tag: "img", src: at("one", 1), alt: "" }, { tag: "figcaption", children: ["It was never about the bridge."] }] }] } });
    expect([got?.picture, got?.others.older[0].page]).toEqual([undefined, storyHref("news", idOf(2))]);
    // Its title, which is over it already, isn't said again.
    expect(story(await readStory(comic(), idOf(2)))?.text).toMatchObject({ article: { nodes: [{ tag: "figure", children: [{ tag: "img", src: at("two", 2), alt: "Story 2" }] }] } });
    expect((await storyPicture(comic(), idOf(1), pictureId("https://news.example/one.png")))?.address).toBe("https://news.example/one.png");
  });

  it("has no page on a card that shows no pictures", async () => {
    const got = story(await readStory(comic({ reading: "noPictures" }), idOf(1)));
    expect([got?.text, got?.others.older[0].page]).toEqual([{ none: "summaryOnly" }, undefined]);
  });
});

describe("storyCard", () => {
  const feed = card(["https://a.example/feed"]);
  const pub = (widget: object, can: string[], audience: object = { visibility: "public" }) =>
    ({ config: { settings: {}, boards: [{ id: "home", ...audience, layout: { sections: [{ widget: "news" }] } }], widgets: [widget] }, viewer: null, access: { who: "visitor", can: new Set(can) } }) as unknown as Parameters<typeof storyCard>[0];
  it("is only for who may open the Reading page, and a card that's on it", () => {
    expect(storyCard(pub(feed, ["readingPage"]), "news")).toBe(feed);
    expect(storyCard(pub(feed, ["counts"]), "news")).toBeNull();
    expect(storyCard(pub(feed, ["readingPage"]), "other")).toBeNull();
    expect(storyCard(pub({ ...feed, reading: "hidden" }, ["readingPage"]), "news")).toBeNull();
    expect(storyCard(pub(feed, ["readingPage"], { visibility: "private" }), "news")).toBeNull();
    expect(ADMIN_ACCESS.can.has("readingPage")).toBe(true);
  });
});

describe("storyId", () => {
  it("is the story's for as long as its feed gives it the same address, and says nothing of it", () => {
    const { items } = parseFeed(FEEDS["https://a.example/feed"]);
    expect(storyId(items[0])).toBe(idOf(1));
    expect(storyId(items[0])).toMatch(/^[\w-]{22}$/);
    expect(new Set(items.map(storyId)).size).toBe(items.length);
    expect(storyId({ url: "", title: "a", publishedAt: 1 })).not.toBe(storyId({ url: "", title: "a", publishedAt: 2 }));
  });
});

describe("withPictures", () => {
  const img = (src: string) => ({ tag: "img" as const, src });
  it("gives each picture the address it's told, or takes it out with its figure", () => {
    const nodes = [
      { tag: "p" as const, children: ["a", img("1")] },
      { tag: "p" as const, children: [img("2")] },
      { tag: "figure" as const, children: [img("2"), { tag: "figcaption" as const, children: ["b"] }] },
      { tag: "figure" as const, children: [{ tag: "pre" as const, children: ["c"] }, img("2")] },
      { tag: "table" as const, children: [{ tag: "tbody" as const, children: [{ tag: "tr" as const, children: [{ tag: "td" as const, children: [] }] }] }] },
    ];
    const got = withPictures({ nodes, cut: true }, (src) => (src === "1" ? "/one" : null));
    expect(got).toEqual({ cut: true, nodes: [{ tag: "p", children: ["a", img("/one")] }, { tag: "figure", children: [{ tag: "pre", children: ["c"] }] }, nodes[4]] });
    expect(nodes[0].children[1]).toEqual(img("1"));
  });
});
