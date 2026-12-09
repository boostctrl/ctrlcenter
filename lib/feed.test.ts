import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoverFeedLinks,
  fetchFeeds,
  getFeedHealth,
  MAX_FEED_ENTRIES,
  mergeFeeds,
  parseFeed,
  parseJsonFeed,
  type Feed,
} from "./feed";

const RSS = `<?xml version="1.0"?>
<rss version="2.0">
  <channel>
    <title>Homelab Blog</title>
    <link>https://blog.example.com</link>
    <item>
      <title>Backups &amp; snapshots</title>
      <link>https://blog.example.com/backups</link>
      <pubDate>Tue, 30 Jun 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[ZFS <tips> for 2026]]></title>
      <link>https://blog.example.com/zfs</link>
      <pubDate>not a date</pubDate>
    </item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Release notes</title>
  <link href="https://releases.example.com/" rel="alternate"/>
  <entry>
    <title>v2.0 released</title>
    <link rel="enclosure" href="https://releases.example.com/v2.tar.gz"/>
    <link rel="alternate" href="https://releases.example.com/v2"/>
    <published>2026-06-28T08:30:00Z</published>
  </entry>
  <entry>
    <title>v1.9 released</title>
    <link href="https://releases.example.com/v1.9"/>
    <updated>2026-06-01T08:30:00Z</updated>
  </entry>
</feed>`;

describe("parseFeed", () => {
  it("parses RSS 2.0 titles, links and dates", () => {
    const feed = parseFeed(RSS);
    expect(feed.title).toBe("Homelab Blog");
    expect(feed.items).toHaveLength(2);
    expect(feed.items[0]).toEqual({
      title: "Backups & snapshots",
      url: "https://blog.example.com/backups",
      publishedAt: Date.parse("Tue, 30 Jun 2026 10:00:00 GMT"),
    });
  });

  it("unwraps CDATA, strips tags and nulls an unparsable date", () => {
    const item = parseFeed(RSS).items[1];
    expect(item.title).toBe("ZFS for 2026");
    expect(item.publishedAt).toBeNull();
  });

  it("parses Atom entries, preferring the alternate link", () => {
    const feed = parseFeed(ATOM);
    expect(feed.title).toBe("Release notes");
    expect(feed.items[0]).toEqual({
      title: "v2.0 released",
      url: "https://releases.example.com/v2",
      publishedAt: Date.parse("2026-06-28T08:30:00Z"),
    });
    expect(feed.items[1].url).toBe("https://releases.example.com/v1.9");
    expect(feed.items[1].publishedAt).toBe(Date.parse("2026-06-01T08:30:00Z"));
  });

  it("takes the feed title from before the first entry, not an item's", () => {
    // No channel title: the first <title> in the doc belongs to an item.
    const feed = parseFeed(
      "<rss><channel><item><title>Only item</title></item></channel></rss>"
    );
    expect(feed.title).toBe("");
    expect(feed.items[0].title).toBe("Only item");
  });

  it("drops non-http(s) links but keeps the entry", () => {
    const feed = parseFeed(
      `<rss><channel><title>t</title><item><title>x</title><link>javascript:alert(1)</link></item></channel></rss>`
    );
    expect(feed.items[0].url).toBe("");
  });

  it("skips entries without a title", () => {
    const feed = parseFeed(
      `<rss><channel><title>t</title><item><link>https://a.example</link></item><item><title>ok</title></item></channel></rss>`
    );
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0].title).toBe("ok");
  });

  it("decodes numeric and named entities without double-decoding", () => {
    const feed = parseFeed(
      `<rss><channel><title>t</title><item><title>A &#x26; B &amp;#38; C</title></item></channel></rss>`
    );
    expect(feed.items[0].title).toBe("A & B &#38; C");
  });

  it("keeps the feed when a numeric entity names no character (#460)", () => {
    const feed = parseFeed(
      `<rss><channel><title>t</title>` +
        `<item><title>ok</title></item>` +
        `<item><title>hex &#x110000; dec &#99999999; sur &#xD800; nul &#0; fine &#x1F600;</title></item>` +
        `</channel></rss>`
    );
    expect(feed.items.map((i) => i.title)).toEqual([
      "ok",
      "hex � dec � sur � nul � fine \u{1F600}",
    ]);
  });

  it("returns an empty feed for non-feed input", () => {
    expect(parseFeed("<html><body>nope</body></html>")).toEqual({
      title: "",
      items: [],
    });
  });
});

describe("summaries", () => {
  const rss = (item: string) =>
    `<rss><channel><title>t</title><item><title>Headline</title>${item}</item></channel></rss>`;

  it("extracts an RSS description as clipped plain text", () => {
    const feed = parseFeed(
      rss("<description><![CDATA[<p>Some <b>bold</b> body &amp; more</p>]]></description>")
    );
    expect(feed.items[0].summary).toBe("Some bold body & more");
  });

  it("prefers an Atom summary and falls back to content", () => {
    const entry = (body: string) =>
      `<feed><title>t</title><entry><title>Headline</title>${body}</entry></feed>`;
    expect(
      parseFeed(entry("<summary>short</summary><content>long body</content>"))
        .items[0].summary
    ).toBe("short");
    expect(
      parseFeed(entry('<content type="xhtml"><div>the body</div></content>'))
        .items[0].summary
    ).toBe("the body");
  });

  it("omits the summary when the entry has no body or it repeats the title", () => {
    expect(parseFeed(rss("")).items[0].summary).toBeUndefined();
    expect(
      parseFeed(rss("<description>Headline</description>")).items[0].summary
    ).toBeUndefined();
  });

  it("clips a long body to the budget on a word boundary with an ellipsis", () => {
    const body = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    const summary = parseFeed(rss(`<description>${body}</description>`)).items[0]
      .summary!;
    expect(summary.length).toBeLessThanOrEqual(201);
    expect(summary.endsWith("…")).toBe(true);
    // Word-boundary cut: no partial word before the ellipsis.
    expect(body.startsWith(summary.slice(0, -1) + " ")).toBe(true);
  });

  it("maps JSON Feed summary, content_text, and stripped content_html", () => {
    const jf = (item: object) =>
      parseJsonFeed(
        JSON.stringify({
          version: "https://jsonfeed.org/version/1.1",
          title: "t",
          items: [{ title: "Headline", ...item }],
        })
      )?.items[0].summary;
    expect(jf({ summary: "the summary", content_text: "the text" })).toBe(
      "the summary"
    );
    expect(jf({ content_text: "the text" })).toBe("the text");
    expect(jf({ content_html: "<p>html <em>body</em></p>" })).toBe("html body");
  });
});

describe("parseJsonFeed", () => {
  const JSON_FEED = JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title: "JSON Blog",
    items: [
      {
        title: "  Spaced   title  ",
        url: "https://json.example.com/one",
        date_published: "2026-06-30T10:00:00Z",
      },
      { title: "No link or date" },
      { title: "Bad link", url: "javascript:alert(1)" },
      { url: "https://json.example.com/untitled" },
    ],
  });

  it("maps title, url and date_published into the FeedItem shape", () => {
    const feed = parseJsonFeed(JSON_FEED);
    expect(feed?.title).toBe("JSON Blog");
    expect(feed?.items[0]).toEqual({
      title: "Spaced title",
      url: "https://json.example.com/one",
      publishedAt: Date.parse("2026-06-30T10:00:00Z"),
    });
  });

  it("keeps entries without a link or date, drops non-http(s) links and untitled entries", () => {
    const items = parseJsonFeed(JSON_FEED)?.items ?? [];
    expect(items).toHaveLength(3);
    expect(items[1]).toEqual({ title: "No link or date", url: "", publishedAt: null });
    expect(items[2].url).toBe("");
  });

  it("does not decode entities — JSON Feed titles are already plain text", () => {
    const feed = parseJsonFeed(
      JSON.stringify({
        version: "https://jsonfeed.org/version/1",
        title: "t",
        items: [{ title: "AT&amp;T wrote this literally" }],
      })
    );
    expect(feed?.items[0].title).toBe("AT&amp;T wrote this literally");
  });

  it("rejects JSON without the jsonfeed.org version marker", () => {
    expect(parseJsonFeed(JSON.stringify({ title: "t", items: [] }))).toBeNull();
    expect(
      parseJsonFeed(JSON.stringify({ version: "2.0", items: [] }))
    ).toBeNull();
  });

  it("rejects non-JSON and non-object bodies", () => {
    expect(parseJsonFeed("<rss></rss>")).toBeNull();
    expect(parseJsonFeed("not json {")).toBeNull();
    expect(parseJsonFeed('"a string"')).toBeNull();
  });
});

describe("mergeFeeds", () => {
  const dated = (title: string, ms: number) => ({
    title,
    url: `https://x/${title}`,
    publishedAt: ms,
  });
  const undated = (title: string) => ({
    title,
    url: `https://x/${title}`,
    publishedAt: null,
  });
  const feed = (title: string, items: Feed["items"]): Feed => ({ title, items });
  const src = (f: Feed) => ({ feed: f, source: f.title });

  it("interleaves dated items newest-first and stamps each source", () => {
    const a = feed("Blog A", [dated("a2", 200), dated("a1", 100)]);
    const b = feed("Blog B", [dated("b3", 300), dated("b1", 150)]);
    const merged = mergeFeeds([src(a), src(b)], 10);
    expect(merged.items.map((i) => i.title)).toEqual(["b3", "a2", "b1", "a1"]);
    expect(merged.items.map((i) => i.source)).toEqual([
      "Blog B",
      "Blog A",
      "Blog B",
      "Blog A",
    ]);
    // Title falls back to the first feed's own title.
    expect(merged.title).toBe("Blog A");
  });

  it("does not label items when only one feed contributes", () => {
    const merged = mergeFeeds([src(feed("Solo", [dated("x", 1)]))], 10);
    expect(merged.items[0].source).toBeUndefined();
  });

  it("keeps an undated item beside its feed's neighbours, not at the end", () => {
    // Feed A runs newest-first: dated 300, an undated item (inherits 300), then
    // dated 100. Feed B has one item at 200. The undated item must land right
    // after its dated predecessor, above B's 200 — never dumped last.
    const a = feed("A", [dated("a-new", 300), undated("a-mid"), dated("a-old", 100)]);
    const b = feed("B", [dated("b", 200)]);
    const merged = mergeFeeds([src(a), src(b)], 10);
    expect(merged.items.map((i) => i.title)).toEqual([
      "a-new",
      "a-mid",
      "b",
      "a-old",
    ]);
  });

  it("caps the merged list at count", () => {
    const a = feed("A", [dated("a3", 300), dated("a1", 100)]);
    const b = feed("B", [dated("b2", 200)]);
    const merged = mergeFeeds([src(a), src(b)], 2);
    expect(merged.items.map((i) => i.title)).toEqual(["a3", "b2"]);
  });

  it("dedupes items sharing a URL, keeping the highest-ranked occurrence", () => {
    const story = (title: string, ms: number) => ({
      title,
      url: "https://x/shared-story",
      publishedAt: ms,
    });
    const a = feed("A", [story("via A", 300), dated("a1", 100)]);
    const b = feed("B", [story("via B", 200), dated("b1", 150)]);
    const merged = mergeFeeds([src(a), src(b)], 10);
    expect(merged.items.map((i) => i.title)).toEqual(["via A", "b1", "a1"]);
    expect(merged.items[0].source).toBe("A");
  });

  it("fills to count from below when duplicates drop out", () => {
    const story = (title: string, ms: number) => ({
      title,
      url: "https://x/shared-story",
      publishedAt: ms,
    });
    const a = feed("A", [story("via A", 300), dated("a1", 100)]);
    const b = feed("B", [story("via B", 200)]);
    // Cap 2: the duplicate drops, so a1 makes the cut instead.
    const merged = mergeFeeds([src(a), src(b)], 2);
    expect(merged.items.map((i) => i.title)).toEqual(["via A", "a1"]);
  });

  it("never dedupes unlinked items (empty URL is not an identity)", () => {
    const bare = (title: string, ms: number) => ({
      title,
      url: "",
      publishedAt: ms,
    });
    const a = feed("A", [bare("first note", 300)]);
    const b = feed("B", [bare("second note", 200)]);
    const merged = mergeFeeds([src(a), src(b)], 10);
    expect(merged.items).toHaveLength(2);
  });

  it("sinks an all-undated feed below dated items instead of floating it up", () => {
    // The undated feed is listed FIRST; it must still land below the dated
    // feed's real timestamps, not pin its items to the top of "newest-first".
    const undatedFeed = feed("Blog", [undated("u1"), undated("u2")]);
    const datedFeed = feed("News", [dated("n2", 200), dated("n1", 100)]);
    const merged = mergeFeeds([src(undatedFeed), src(datedFeed)], 10);
    expect(merged.items.map((i) => i.title)).toEqual(["n2", "n1", "u1", "u2"]);
  });
});

// The fetch/cache layer: stale-while-revalidate with per-URL refresh dedupe.
// Each test uses its own URL — the cache lives on globalThis and survives
// across tests in a run.
describe("fetchFeeds stale-while-revalidate", () => {
  const TTL = 5 * 60_000;
  const rss = (title: string) =>
    `<rss version="2.0"><channel><title>Src</title><item><title>${title}</title><link>https://x.example/${encodeURIComponent(title)}</link></item></channel></rss>`;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("blocks only on a cold cache, then serves the cache within the TTL", async () => {
    const url = "https://swr-cold.example/feed";
    const fetchMock = vi.fn(async () => new Response(rss("v1")));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves an expired entry immediately and refreshes behind the response", async () => {
    const url = "https://swr-stale.example/feed";
    let releaseV2: (() => void) | undefined;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(rss("v1")))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseV2 = () => resolve(new Response(rss("v2")));
          })
      );
    vi.stubGlobal("fetch", fetchMock);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await fetchFeeds([url], 5);

    now.mockReturnValue(base + TTL + 1);
    // The stale entry comes back without waiting on the in-flight v2 fetch.
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    releaseV2!();
    await settle();
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("dedupes concurrent refreshes to one fetch per URL", async () => {
    const url = "https://swr-dedupe.example/feed";
    let release: (() => void) | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(new Response(rss("v1")));
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const both = Promise.all([fetchFeeds([url], 5), fetchFeeds([url], 5)]);
    await settle();
    release!();
    const [a, b] = await both;
    expect(a?.items[0].title).toBe("v1");
    expect(b?.items[0].title).toBe("v1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps serving the last good parse when the refresh fails", async () => {
    const url = "https://swr-fail.example/feed";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(rss("v1")))
      .mockResolvedValue(new Response("boom", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await fetchFeeds([url], 5);

    now.mockReturnValue(base + TTL + 1);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    await settle();
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe("fetchFeeds conditional requests", () => {
  const TTL = 5 * 60_000;
  const rss = (title: string) =>
    `<rss version="2.0"><channel><title>Src</title><item><title>${title}</title><link>https://x.example/a</link></item></channel></rss>`;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("revalidates with the stored ETag / Last-Modified and re-arms the TTL on 304", async () => {
    const url = "https://cond.example/feed";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(rss("v1"), {
          headers: {
            ETag: '"tag-1"',
            "Last-Modified": "Fri, 17 Jul 2026 09:00:00 GMT",
          },
        })
      )
      .mockResolvedValue(new Response(null, { status: 304 }));
    vi.stubGlobal("fetch", fetchMock);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await fetchFeeds([url], 5);
    // First request is unconditional.
    expect(fetchMock.mock.calls[0][1].headers["If-None-Match"]).toBeUndefined();

    now.mockReturnValue(base + TTL + 1);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    await settle();
    const revalidation = fetchMock.mock.calls[1][1].headers;
    expect(revalidation["If-None-Match"]).toBe('"tag-1"');
    expect(revalidation["If-Modified-Since"]).toBe(
      "Fri, 17 Jul 2026 09:00:00 GMT"
    );

    // The 304 re-armed the TTL: a call shortly after serves the cache with no
    // third fetch.
    now.mockReturnValue(base + TTL + 1000);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stores the new validators when a revalidation returns a fresh body", async () => {
    const url = "https://cond-fresh.example/feed";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(rss("v1"), { headers: { ETag: '"tag-1"' } })
      )
      .mockResolvedValueOnce(
        new Response(rss("v2"), { headers: { ETag: '"tag-2"' } })
      )
      .mockResolvedValue(new Response(null, { status: 304 }));
    vi.stubGlobal("fetch", fetchMock);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    await fetchFeeds([url], 5);

    now.mockReturnValue(base + TTL + 1);
    await fetchFeeds([url], 5);
    await settle();
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v2");

    now.mockReturnValue(base + 2 * (TTL + 1));
    await fetchFeeds([url], 5);
    await settle();
    expect(fetchMock.mock.calls[2][1].headers["If-None-Match"]).toBe('"tag-2"');
  });
});

describe("feed health recording", () => {
  const rss = (title: string) =>
    `<rss version="2.0"><channel><title>Src</title><item><title>${title}</title><link>https://x.example/a</link></item></channel></rss>`;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("records a good fetch as ok with its entry count", async () => {
    const url = "https://health-ok.example/feed";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(rss("v1"))));
    await fetchFeeds([url], 5);
    const h = getFeedHealth()[url];
    expect(h.ok).toBe(true);
    expect(h.count).toBe(1);
    expect(h.at).toBeGreaterThan(0);
  });

  it("records why a fetch failed", async () => {
    const url = "https://health-bad.example/feed";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 }))
    );
    await fetchFeeds([url], 5);
    expect(getFeedHealth()[url]).toMatchObject({ ok: false, error: "HTTP 500" });
  });

  it("records a non-feed body distinctly from an unreachable host", async () => {
    const url = "https://health-html.example/feed";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html><body>hi</body></html>"))
    );
    await fetchFeeds([url], 5);
    expect(getFeedHealth()[url]).toMatchObject({
      ok: false,
      error: "Not an RSS, Atom, or JSON feed",
    });
  });
});

describe("discoverFeedLinks", () => {
  const base = "https://example.com/blog/";

  it("finds RSS, Atom and JSON-feed autodiscovery links and resolves them absolute", () => {
    const html = `<html><head>
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
      <link rel="alternate" type="application/atom+xml" href="atom">
      <link rel="alternate" type="application/feed+json" href="https://cdn.example.com/feed.json">
    </head></html>`;
    expect(discoverFeedLinks(html, base)).toEqual([
      "https://example.com/feed.xml",
      "https://example.com/blog/atom",
      "https://cdn.example.com/feed.json",
    ]);
  });

  it("tolerates attribute order, single quotes and self-closing tags", () => {
    const html = `<link href='/rss' type='application/rss+xml' rel='alternate'/>`;
    expect(discoverFeedLinks(html, base)).toEqual(["https://example.com/rss"]);
  });

  it("ignores non-feed links and unrelated rels", () => {
    const html = `
      <link rel="stylesheet" href="/style.css">
      <link rel="icon" type="image/png" href="/favicon.png">
      <link rel="edit" type="application/atom+xml" href="/service">
      <link rel="canonical" href="https://example.com/blog/">`;
    expect(discoverFeedLinks(html, base)).toEqual([]);
  });

  it("accepts a feed link with no rel but skips a non-http(s) href", () => {
    const html = `
      <link type="application/rss+xml" href="/relless-feed">
      <link rel="alternate" type="application/rss+xml" href="ftp://nope/feed">`;
    expect(discoverFeedLinks(html, base)).toEqual([
      "https://example.com/relless-feed",
    ]);
  });

  it("dedupes repeated hrefs", () => {
    const html = `
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">`;
    expect(discoverFeedLinks(html, base)).toEqual(["https://example.com/feed.xml"]);
  });
});

describe("hostile input stays linear (#393)", () => {
  // Each of these took seconds with the old regexes (7.6 s and 15.3 s for the
  // first two) and would take minutes at the 3 MB body cap. The budgets are
  // loose so a slow CI runner passes; a quadratic scan misses them by a mile.
  const BUDGET_MS = 1500;
  const timed = <T,>(fn: () => T): [T, number] => {
    const start = performance.now();
    const out = fn();
    return [out, performance.now() - start];
  };

  it("parses eighty thousand unclosed <item> tags in well under a second", () => {
    const [feed, ms] = timed(() => parseFeed("<rss>" + "<item>".repeat(80_000)));
    expect(feed.items).toEqual([]);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("discovers links in eighty thousand unclosed <link tags in well under a second", () => {
    const [links, ms] = timed(() =>
      discoverFeedLinks("<link ".repeat(80_000), "https://example.com/")
    );
    expect(links).toEqual([]);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("strips a body of two hundred thousand stray '<' and unterminated CDATA in time", () => {
    const xml =
      "<rss><item><title>" +
      "<".repeat(200_000) +
      "<![CDATA[".repeat(50_000) +
      "ok</title></item></rss>";
    const [feed, ms] = timed(() => parseFeed(xml));
    expect(feed.items).toHaveLength(1);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("copes with an entry made of eighty thousand <link> tags", () => {
    const xml =
      "<feed><entry><title>t</title>" +
      '<link rel="enclosure" href="https://x.example/a"/>'.repeat(80_000) +
      "</entry></feed>";
    const [feed, ms] = timed(() => parseFeed(xml));
    expect(feed.items[0].url).toBe("https://x.example/a");
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("reads at most MAX_FEED_ENTRIES entries, newest first", () => {
    const items = Array.from(
      { length: MAX_FEED_ENTRIES + 50 },
      (_, i) => `<item><title>n${i}</title></item>`
    ).join("");
    const feed = parseFeed(`<rss><channel><title>Big</title>${items}</channel></rss>`);
    expect(feed.title).toBe("Big");
    expect(feed.items).toHaveLength(MAX_FEED_ENTRIES);
    expect(feed.items[0].title).toBe("n0");
    const json = JSON.stringify({
      version: "https://jsonfeed.org/version/1.1",
      items: Array.from({ length: MAX_FEED_ENTRIES + 50 }, (_, i) => ({ title: `j${i}` })),
    });
    expect(parseJsonFeed(json)?.items).toHaveLength(MAX_FEED_ENTRIES);
  });

  it("still reads mixed case tags, self-closing links and an <item> with no close after a good one", () => {
    const xml = `<RSS><CHANNEL><TITLE>Caps</TITLE>
      <ITEM><TITLE>First</TITLE><LINK>https://x.example/1</LINK><PUBDATE>Tue, 30 Jun 2026 10:00:00 GMT</PUBDATE></ITEM>
      <item><title>Unclosed`;
    const feed = parseFeed(xml);
    expect(feed.title).toBe("Caps");
    expect(feed.items).toEqual([
      {
        title: "First",
        url: "https://x.example/1",
        publishedAt: Date.parse("Tue, 30 Jun 2026 10:00:00 GMT"),
      },
    ]);
    expect(
      discoverFeedLinks(
        `<LINK REL="alternate" TYPE="application/rss+xml" HREF="/f.xml"/><link rel=alternate>`,
        "https://example.com/"
      )
    ).toEqual(["https://example.com/f.xml"]);
  });
});

describe("failed feeds are not refetched on every render (#393)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("remembers a cold-cache failure for a minute, then tries again", async () => {
    const url = "https://neg-cache.example/feed";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 500 }))
      .mockResolvedValue(
        new Response(
          `<rss><channel><title>S</title><item><title>back</title></item></channel></rss>`
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    expect(await fetchFeeds([url], 5)).toBeNull();
    now.mockReturnValue(base + 30_000);
    expect(await fetchFeeds([url], 5)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now.mockReturnValue(base + 61_000);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("back");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// #883: the kiosk's ambient view said "Can't read" of a feed that answered
// with no entries, and the board's card "Couldn't load the feed".
describe("a feed with no entries is read, and empty", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const EMPTY = `<rss version="2.0"><channel><title>Quiet</title></channel></rss>`;
  const rss = (source: string, title: string) =>
    `<rss version="2.0"><channel><title>${source}</title><item><title>${title}</title><link>https://x.example/${encodeURIComponent(title)}</link></item></channel></rss>`;
  const serve = (pages: Record<string, string | null>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const body = pages[String(input instanceof Request ? input.url : input)];
        return body == null ? new Response("nope", { status: 500 }) : new Response(body);
      })
    );

  it("comes back as a feed with no items, where one that can't be read is null", async () => {
    serve({ "https://empty-a.example/feed": EMPTY, "https://empty-a.example/gone": null });
    expect(await fetchFeeds(["https://empty-a.example/feed"], 5)).toEqual({ title: "Quiet", items: [] });
    expect(await fetchFeeds(["https://empty-a.example/gone"], 5)).toBeNull();
    // The admin's diagnostics still say what's the matter with it.
    expect(getFeedHealth()["https://empty-a.example/feed"]).toMatchObject({ ok: false, error: "Feed has no readable entries" });
  });

  it("keeps the entries it had when it comes back with none", async () => {
    const url = "https://empty-b.example/feed";
    serve({ [url]: rss("Src", "v1") });
    const base = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(base);
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
    serve({ [url]: EMPTY });
    now.mockReturnValue(base + 6 * 60_000);
    await fetchFeeds([url], 5);
    await new Promise((r) => setTimeout(r, 0));
    expect((await fetchFeeds([url], 5))?.items[0].title).toBe("v1");
  });

  it("doesn't turn on source labels beside the one feed that has entries", async () => {
    serve({ "https://empty-c.example/quiet": EMPTY, "https://empty-c.example/news": rss("Wire", "v1") });
    const feed = await fetchFeeds(["https://empty-c.example/quiet", "https://empty-c.example/news"], 5);
    expect(feed?.items).toEqual([{ title: "v1", url: "https://x.example/v1", publishedAt: null }]);
  });
});

// #883: on the ambient view a single feed's headlines said how old they
// were and not where they were from.
describe("fetchFeeds naming each item's feed", () => {
  afterEach(() => vi.unstubAllGlobals());

  const rss = (source: string, title: string) =>
    `<rss version="2.0"><channel>${source ? `<title>${source}</title>` : ""}<item><title>${title}</title><link>https://y.example/${encodeURIComponent(title)}</link></item></channel></rss>`;

  it("names a single feed's items by its own title when asked to, and never by its address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => new Response(String(input).includes("untitled") ? rss("", "u1") : rss("The Courier", "c1")))
    );
    const one = "https://always-a.example/feed";
    expect((await fetchFeeds([one], 5))?.items[0].source).toBeUndefined();
    expect((await fetchFeeds([one], 5, { sources: "always" }))?.items[0].source).toBe("The Courier");
    // One with no title of its own has no name to give.
    const untitled = "https://always-a.example/untitled";
    expect((await fetchFeeds([untitled], 5, { sources: "always" }))?.items[0].source).toBeUndefined();
    // Several are named as they always were, an untitled one by its host.
    const both = await fetchFeeds([one, untitled], 5, { sources: "always" });
    expect(both?.items.map((i) => i.source).sort()).toEqual(["The Courier", "always-a.example"]);
  });
});
