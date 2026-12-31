import { afterEach, describe, expect, it, vi } from "vitest";
import {
  discoverFeedLinks,
  fetchFeeds,
  knownFeedTitle,
  getFeedHealth,
  MAX_FEED_ENTRIES,
  MAX_FEED_TEXT_BYTES,
  MAX_TEXT_BYTES,
  mergeFeeds,
  parseFeed,
  probeFeed,
  parseJsonFeed,
  readJsonFeed,
  readXmlFeed,
  feedOf,
  storyText,
  type Feed,
  type ParsedFeed,
} from "./feed";
import { log } from "./log";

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

  it("decodes numeric and named entities", () => {
    const feed = parseFeed(
      `<rss><channel><title>t</title><item><title>A &#x26; B &amp; C &lt;D&gt;</title></item></channel></rss>`
    );
    expect(feed.items[0].title).toBe("A & B & C <D>");
  });

  it("undoes entities a title escapes twice, once more and no further (#1147)", () => {
    const titles = (...all: string[]) =>
      parseFeed(`<rss><channel><title>Q&amp;amp;A</title>${all.map((t) => `<item><title>${t}</title></item>`).join("")}</channel></rss>`);
    const feed = titles("AT&amp;amp;T buys it", "It&amp;#8217;s here", "<![CDATA[Salt &amp; pepper]]>", "Three deep: &amp;amp;amp;", "5 &lt; 6 &amp;lt; 7");
    expect(feed.title).toBe("Q&A");
    expect(feed.items.map((i) => i.title)).toEqual(["AT&T buys it", "It\u2019s here", "Salt & pepper", "Three deep: &amp;", "5 < 6 < 7"]);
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

  // #841's try-out: a feed that escapes its HTML once more showed its tags.
  it("makes HTML escaped for the XML plain text too, without its code", () => {
    const summary = (body: string) => parseFeed(rss(`<description>${body}</description>`)).items[0].summary;
    expect(summary("&lt;p&gt;Para one.&lt;/p&gt;&lt;p&gt;With &lt;a href='x'&gt;a link&lt;/a&gt; &amp;amp; more&lt;/p&gt;")).toBe("Para one.With a link & more");
    expect(summary("&lt;p&gt;Hi&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;style&gt;p{color:red}&lt;/style&gt; there")).toBe("Hi there");
    expect(summary("<![CDATA[<p>Safe</p><SCRIPT type=x>bad()</SCRIPT> words]]>")).toBe("Safe words");
    expect(summary("Tom &amp; Jerry, 5 &lt; 6")).toBe("Tom & Jerry, 5 < 6");
    expect(summary("&lt;img src=&quot;http://x/a.png&quot;&gt;Caption")).toBe("Caption");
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

describe("pictures (#841)", () => {
  const rss = (item: string) => `<rss><channel><title>P</title><item><title>Story</title><link>https://news.example/s</link>${item}</item></channel></rss>`;
  const image = (item: string) => parseFeed(rss(item)).items[0].image;

  it("takes a Media RSS picture, then a thumbnail, then an image enclosure", () => {
    expect(image('<media:content url="https://img.example/a.jpg" medium="image"/><media:thumbnail url="https://img.example/t.jpg"/>')).toBe("https://img.example/a.jpg");
    expect(image('<media:content url="https://img.example/v.mp4" type="video/mp4"/><media:thumbnail url="https://img.example/t.jpg"/>')).toBe("https://img.example/t.jpg");
    expect(image('<enclosure url="https://cdn.example/a.mp3" type="audio/mpeg"/><enclosure url="https://cdn.example/b.png" type="image/png"/>')).toBe("https://cdn.example/b.png");
  });

  it("falls back to the first <img> in the body, escaped or in CDATA, made absolute", () => {
    expect(image('<description>&lt;p&gt;Hi &lt;img src=&quot;/pics/1.jpg&quot;&gt;&lt;/p&gt;</description>')).toBe("https://news.example/pics/1.jpg");
    // A counter's pixel isn't the story's picture (#841's try-out).
    expect(image('<description><![CDATA[<img src="https://t.example/p.gif" width="1" height="1"><img src="/pics/2.jpg" width="640">]]></description>')).toBe("https://news.example/pics/2.jpg");
    expect(image('<description><![CDATA[<p><img alt="" src="//cdn.example/2.jpg"></p>]]></description>')).toBe("https://cdn.example/2.jpg");
    expect(image('<content:encoded><![CDATA[<img src="https://cdn.example/3.webp">]]></content:encoded>')).toBe("https://cdn.example/3.webp");
  });

  it("takes the widest of a picture given at several sizes, or the first when none says (#1147)", () => {
    expect(image('<media:content url="https://img.example/140.jpg" medium="image" width="140"/><media:content url="https://img.example/460.jpg" medium="image" width="460"/>')).toBe("https://img.example/460.jpg");
    expect(image('<media:content url="https://img.example/a.jpg" medium="image"/><media:content url="https://img.example/b.jpg" medium="image"/>')).toBe("https://img.example/a.jpg");
    expect(image('<media:thumbnail url="https://img.example/t1.jpg" width="72"/><media:thumbnail url="https://img.example/t2.jpg" width="240"/>')).toBe("https://img.example/t2.jpg");
    // One that isn't http(s) never counts, however wide.
    expect(image('<media:content url="javascript:alert(1)" medium="image" width="900"/><media:content url="https://img.example/s.jpg" medium="image" width="90"/>')).toBe("https://img.example/s.jpg");    // One that doesn't say its width is often the original: a later
    // thumbnail that does say doesn't take its place.
    expect(image('<media:content url="https://img.example/full.jpg" medium="image"/><media:content url="https://img.example/thumb.jpg" medium="image" width="150"/>')).toBe("https://img.example/full.jpg");
  });

  it("uses a podcast episode's artwork, and the podcast's own for an episode without one (#1147)", () => {
    expect(image('<enclosure url="https://cdn.example/e1.mp3" type="audio/mpeg"/><itunes:image href="https://img.example/e1.jpg"/>')).toBe("https://img.example/e1.jpg");
    // A picture of the story's own comes before the artwork.
    expect(image('<media:thumbnail url="https://img.example/t.jpg"/><itunes:image href="https://img.example/e1.jpg"/>')).toBe("https://img.example/t.jpg");
    const podcast = parseFeed(
      `<rss><channel><title>Pod</title><itunes:image href="https://img.example/show.jpg"/>` +
        `<item><title>One</title><itunes:image href="https://img.example/one.jpg"/></item>` +
        `<item><title>Two</title><enclosure url="https://cdn.example/2.mp3" type="audio/mpeg"/></item></channel></rss>`
    );
    expect(podcast.items.map((i) => i.image)).toEqual(["https://img.example/one.jpg", "https://img.example/show.jpg"]);
    expect(image('<itunes:image href="javascript:alert(1)"/>')).toBeUndefined();
  });

  it("keeps only http(s) pictures, and none at all when there are none", () => {
    expect(image('<media:thumbnail url="javascript:alert(1)"/>')).toBeUndefined();
    expect(image('<description><![CDATA[<img src="data:image/png;base64,AAAA">]]></description>')).toBeUndefined();
    expect(image("<description>Just words</description>")).toBeUndefined();
    expect("image" in parseFeed(RSS).items[0]).toBe(false);
  });

  it("reads an Atom image enclosure, and a JSON Feed's image, banner or first <img>", () => {
    const atom = parseFeed(`<feed><entry><title>t</title><link href="https://a.example/1"/><link rel="enclosure" type="image/jpeg" href="https://a.example/1.jpg"/></entry></feed>`);
    expect(atom.items[0].image).toBe("https://a.example/1.jpg");
    const json = (item: object) =>
      parseJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "t", url: "https://j.example/1", ...item }] }))?.items[0].image;
    expect(json({ image: "https://j.example/i.png", banner_image: "https://j.example/b.png" })).toBe("https://j.example/i.png");
    expect(json({ banner_image: "https://j.example/b.png" })).toBe("https://j.example/b.png");
    expect(json({ content_html: '<p><img src="/c.png"></p>' })).toBe("https://j.example/c.png");
    expect(json({ image: "ftp://j.example/i.png" })).toBeUndefined();
  });

  // #1501: by what the feed says of it, and never by asking.
  it("knows a video by the file with it, or by a link to where it's watched", () => {
    const rss = (inner: string, link = "https://v.example/1") => parseFeed(`<rss><channel><item><title>t</title><link>${link}</link>${inner}</item></channel></rss>`).items[0].video;
    expect(rss('<enclosure url="https://v.example/1.mp4" type="video/mp4" length="1"/>')).toBe(true);
    expect(rss('<media:group><media:content url="https://v.example/1" medium="video"/></media:group>')).toBe(true);
    expect(rss('<media:content url="https://v.example/1.webm" type="Video/WebM"/>')).toBe(true);
    expect(rss('<enclosure url="https://v.example/1.mp3" type="audio/mpeg"/><media:content url="https://v.example/1.jpg" medium="image"/>')).toBeUndefined();
    expect(rss('<description>Watch the video: &lt;a href="https://youtu.be/abcdefg"&gt;here&lt;/a&gt;</description>')).toBeUndefined();
    const atom = (links: string) => parseFeed(`<feed><entry><title>t</title>${links}</entry></feed>`).items[0].video;
    expect(atom('<link href="https://v.example/1"/><link rel="enclosure" type="video/mp4" href="https://v.example/1.mp4"/>')).toBe(true);
    expect(atom('<link rel="alternate" type="video/mp4" href="https://v.example/1"/>')).toBeUndefined();
    const json = (item: object) => parseJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "t", url: "https://j.example/1", ...item }] }))?.items[0].video;
    expect(json({ attachments: [{ url: "https://j.example/1.mp4", mime_type: "video/mp4" }] })).toBe(true);
    expect(json({ attachments: [null, { url: "https://j.example/1.mp3", mime_type: "audio/mpeg" }] })).toBeUndefined();
    const videos = ["https://www.youtube.com/watch?v=abcdefg", "https://m.youtube.com/shorts/abc-def", "https://youtu.be/abcdefg", "https://vimeo.com/123456", "https://vimeo.com/channels/staff/123456", "https://www.dailymotion.com/video/x8abc", "https://www.twitch.tv/videos/123456"];
    expect(videos.filter((link) => !rss("", link))).toEqual([]);
    const pages = ["https://www.youtube.com/@channel", "https://www.youtube.com/watch", "https://blog.youtube/news/1", "https://vimeo.com/blog/post/how-to", "https://www.twitch.tv/someone", "https://notyoutube.com/watch?v=abcdefg", ""];
    expect(pages.filter((link) => rss("", link))).toEqual([]);
  });

  it("stays linear over eighty thousand <img tags", () => {
    const start = performance.now();
    const feed = parseFeed(rss(`<description><![CDATA[${'<img src="x" '.repeat(80_000)}]]></description>`));
    expect(feed.items).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(1500);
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

describe("a story's full text (#1428)", () => {
  const LONG = "A sentence that says a little more of the story. ".repeat(12).trim();
  const story = (body: string, more = "") => `<item><title>Story</title><link>https://x.example/a</link>${body}${more}</item>`;
  const rss = (items: string, head = "") => `<rss version="2.0"><channel><title>T</title>${head}${items}</channel></rss>`;
  const atom = (entry: string, head = "") => `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>${head}<entry><title>Story</title><link href="https://x.example/a"/>${entry}</entry></feed>`;
  const textOf = (read: ParsedFeed | null, key = "https://x.example/a") => {
    const text = read?.texts.get(key);
    return text && { ...text, body: text.body.toString() };
  };

  it("keeps RSS's content:encoded, in CDATA or escaped, and says so on the story", () => {
    const html = `<p>${LONG}</p><p>It says <code>&lt;b&gt;</code> here.</p>`;
    const escaped = html.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    for (const body of [`<![CDATA[${html}]]>`, escaped]) {
      const read = readXmlFeed(rss(story(`<description>A summary.</description><content:encoded>${body}</content:encoded>`)));
      expect(textOf(read)).toEqual({ body: html, html: true, start: "maybe" });
      expect(read.feed.items).toEqual([{ title: "Story", url: "https://x.example/a", publishedAt: null, summary: "A summary.", full: true }]);
    }
  });

  it("keeps Atom's content before its summary, whatever type it is", () => {
    const summary = "<summary>A summary.</summary>";
    const of = (content: string) => textOf(readXmlFeed(atom(summary + content)));
    expect(of(`<content type="html">&lt;p&gt;${LONG}&lt;/p&gt;</content>`)).toEqual({ body: `<p>${LONG}</p>`, html: true, start: "maybe" });
    const xhtml = `<div xmlns="http://www.w3.org/1999/xhtml"><p>${LONG}<br/>5 &lt; 6</p></div>`;
    expect(of(`<content type="xhtml">${xhtml}</content>`)).toEqual({ body: xhtml, html: true, start: "maybe" });
    expect(of(`<content type="text">${LONG} 5 &lt; 6 &amp; 7</content>`)).toEqual({ body: `${LONG} 5 < 6 & 7`, html: false, start: "maybe" });
    // Markup its feed calls text, or says nothing of.
    expect(of(`<content>&lt;p&gt;${LONG}&lt;/p&gt;</content>`)?.html).toBe(true);
    // Its words are elsewhere, or it isn't words.
    expect(of(`<content type="image/png">${LONG}</content>`)).toBeUndefined();
    expect(of(`<content type="text/html" src="https://x.example/a"/>`)).toBeUndefined();
    expect(readXmlFeed(atom(summary + `<content type="html">${LONG}</content>`)).feed.items[0]).toMatchObject({ summary: "A summary.", full: true });
  });

  it("keeps a JSON feed's content_html, else its content_text", () => {
    const of = (item: object) => textOf(readJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "Story", url: "https://x.example/a", ...item }] })));
    expect(of({ content_html: `<p>${LONG}</p>`, content_text: LONG })).toEqual({ body: `<p>${LONG}</p>`, html: true, start: "maybe" });
    expect(of({ content_text: `${LONG}\n\nMore.` })).toEqual({ body: `${LONG}\n\nMore.`, html: false, start: "maybe" });
    expect(of({ summary: LONG })).toBeUndefined();
    expect(of({ content_html: 7 })).toBeUndefined();
  });

  it("has none for a feed that carries only summaries", () => {
    const none = (body: string) => {
      const read = readXmlFeed(rss(story(body)));
      expect(read.texts.size).toBe(0);
      expect(read.feed.items[0]).not.toHaveProperty("full");
    };
    none("");
    none("<description>Two lines about it.</description>");
    none(`<description>${LONG}</description>`);
    // The full text's own element, with no more in it than the snippet has.
    none("<content:encoded>Two lines about it.</content:encoded>");
    // The start of one, and a way to the rest.
    none(`<content:encoded><![CDATA[<p>${LONG} [\u2026]</p>]]></content:encoded>`);
    none(`<content:encoded><![CDATA[<p>${LONG}... <a href="https://x.example/a">Read more on the site</a></p>]]></content:encoded>`);
  });

  it("takes RSS's description, or Atom's summary, for the text when it's as long as one", () => {
    const html = `<p>${LONG}</p>`.repeat(3);
    const summary = `<summary type="html"><![CDATA[${html}]]></summary>`;
    for (const read of [readXmlFeed(rss(story(`<description><![CDATA[${html}]]></description>`))), readXmlFeed(atom(summary)), readXmlFeed(atom(`${summary}<content type="html">A note on it.</content>`))]) {
      expect(textOf(read)).toEqual({ body: html, html: true, start: "maybe" });
    }
    const json = readJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "Story", url: "https://x.example/a", summary: LONG.repeat(3) }] }));
    expect(textOf(json)).toEqual({ body: LONG.repeat(3), html: false, start: "maybe" });
  });

  it("takes the one of its bodies that's plainly whole, or the longest", () => {
    const of = (encoded: number, description: number) => textOf(readXmlFeed(rss(story(`<description><![CDATA[${"<p>d</p>".concat(`<p>${LONG}</p>`.repeat(description))}]]></description><content:encoded><![CDATA[${"<p>e</p>".concat(`<p>${LONG}</p>`.repeat(encoded))}]]></content:encoded>`))));
    expect(of(8, 9)?.body.startsWith("<p>e")).toBe(true);
    expect(of(8, 9)).not.toHaveProperty("start");
    expect(of(1, 9)?.body.startsWith("<p>d")).toBe(true);
    expect(of(3, 2)?.body.startsWith("<p>e")).toBe(true);
    expect(of(2, 3)?.body.startsWith("<p>d")).toBe(true);
  });

  // As a comic's feed has it (#1430).
  it("takes a picture with no words for the whole of a story, and says it's that", () => {
    const strip = '<img src="/strip.png" title="It was never about the bridge." alt="It was never about the bridge."/>';
    const escaped = strip.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const kept = { body: strip, html: true, picture: true };
    const json = (item: object) => readJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "Story", url: "https://x.example/a", ...item }] }));
    for (const read of [
      readXmlFeed(rss(story(`<description>${escaped}</description>`))),
      readXmlFeed(rss(story(`<description></description><content:encoded><![CDATA[${strip}]]></content:encoded>`))),
      readXmlFeed(atom(`<summary type="html">${escaped}</summary>`)),
      readXmlFeed(atom(`<content type="html">${escaped}</content>`)),
      json({ content_html: strip }),
    ]) {
      expect(textOf(read)).toEqual(kept);
      expect(read?.feed.items[0]).toMatchObject({ full: "picture", image: "https://x.example/strip.png" });
      expect(read?.feed.items[0]).not.toHaveProperty("summary");
    }
    for (const read of [
      // It has words somewhere, so there's a story to them.
      readXmlFeed(rss(story(`<description>A summary.</description><content:encoded><![CDATA[${strip}]]></content:encoded>`))),
      readXmlFeed(rss(story(`<description><![CDATA[${strip}<p>Out now.</p>]]></description>`))),
      json({ content_html: strip, summary: "A summary." }),
      // It leads to the rest, or is a sign for it.
      readXmlFeed(rss(story(`<description><![CDATA[<a href="https://x.example/a">${strip}</a>]]></description>`))),
      readXmlFeed(rss(story('<description><![CDATA[<img src="/thumb.jpg" width="150" height="150">]]></description>'))),
      // None that can be had.
      readXmlFeed(rss(story('<description><![CDATA[<img src="data:image/png;base64,AAAA">]]></description>'))),
      readXmlFeed(rss(story(`<description><![CDATA[${strip}${"<br>".repeat(MAX_TEXT_BYTES / 4)}]]></description>`))),
    ]) {
      expect(read?.texts.size).toBe(0);
      expect(read?.feed.items[0]).not.toHaveProperty("full");
    }
  });

  it("doesn't take such a picture for all of it in a feed whose others have words", () => {
    const strip = "<description><![CDATA[<img src='/strip.png'>]]></description>";
    const feed = (words: number, pictures: number) => {
      const items = [...Array.from({ length: words }, () => "<description>A summary.</description>"), ...Array.from({ length: pictures }, () => strip)];
      return [...readXmlFeed(rss(items.map((body, n) => `<item><title>${n}</title><link>https://x.example/${n}</link>${body}</item>`).join(""))).texts.values()].map((t) => t.start);
    };
    expect(feed(3, 1)).toEqual(["maybe"]);
    expect(feed(1, 4)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("cuts a story at its cap, never inside a character", () => {
    const three = "\u65e5".repeat(MAX_TEXT_BYTES / 2);
    const text = readXmlFeed(rss(story(`<content:encoded>${three}</content:encoded>`))).texts.get("https://x.example/a");
    expect(text?.cut).toBe(true);
    expect(text?.body.length).toBeLessThanOrEqual(MAX_TEXT_BYTES);
    expect(text?.body.length).toBeGreaterThan(MAX_TEXT_BYTES - 3);
    expect(text?.body.toString()).toMatch(/^\u65e5+$/);
    const whole = readXmlFeed(rss(story(`<content:encoded>${"a".repeat(MAX_TEXT_BYTES)}</content:encoded>`))).texts.get("https://x.example/a");
    expect([whole?.body.length, whole?.cut]).toEqual([MAX_TEXT_BYTES, undefined]);
  });

  it("keeps the newest thirty stories' texts, and no more than a feed's share", () => {
    const many = (n: number, body: string) =>
      readXmlFeed(rss(Array.from({ length: n }, (_, i) => `<item><title>${i}</title><link>https://x.example/${i}</link><content:encoded>${body}</content:encoded></item>`).join("")));
    const thirty = many(40, LONG);
    expect(thirty.feed.items).toHaveLength(40);
    expect([...thirty.texts.keys()]).toEqual(Array.from({ length: 30 }, (_, i) => `https://x.example/${i}`));
    expect(thirty.feed.items.map((i) => i.full === true)).toEqual(Array.from({ length: 40 }, (_, i) => i < 30));
    const heavy = many(30, "a".repeat(2 * MAX_TEXT_BYTES));
    const bytes = [...heavy.texts.values()].reduce((sum, t) => sum + t.body.length, 0);
    expect(bytes).toBeLessThanOrEqual(MAX_FEED_TEXT_BYTES);
    expect(heavy.texts.size).toBe(Math.floor(MAX_FEED_TEXT_BYTES / MAX_TEXT_BYTES));
    expect(heavy.feed.items.filter((i) => i.full)).toHaveLength(heavy.texts.size);
  });

  it("says who wrote it by name, and never an email address", () => {
    const by = (item: string) => parseFeed(rss(story("", item))).items[0].author;
    expect(by("<dc:creator><![CDATA[Ada &amp; Grace]]></dc:creator>")).toBe("Ada & Grace");
    expect(by("<author>ada@x.example (Ada)</author>")).toBe("Ada");
    expect(by("<author>ada@x.example</author>")).toBeUndefined();
    expect(by(`<dc:creator>${"a".repeat(200)}</dc:creator>`)).toBeUndefined();
    const author = (name: string) => `<author><name>${name}</name><email>ada@x.example</email></author>`;
    expect(parseFeed(atom(author("Ada"), author("The desk"))).items[0].author).toBe("Ada");
    expect(parseFeed(atom("", author("The desk"))).items[0].author).toBe("The desk");
    const json = (item: object, feed: object) => parseJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", ...feed, items: [{ title: "a", ...item }] }))?.items[0].author;
    expect(json({ authors: [{ url: "https://x.example" }, { name: "Ada" }] }, {})).toBe("Ada");
    expect(json({}, { author: { name: "The desk" } })).toBe("The desk");
    expect(json({ authors: "nobody" }, { authors: [null] })).toBeUndefined();
  });

  it("knows the language the feed or the story says it's in", () => {
    const encoded = `<content:encoded>${LONG}</content:encoded>`;
    expect(textOf(readXmlFeed(rss(story(encoded), "<language>en_GB</language>")))?.lang).toBe("en-GB");
    expect(textOf(readXmlFeed(rss(story(encoded), "<language>\"><script></language>")))?.lang).toBeUndefined();
    const content = `<content type="html" xml:lang="ar">${LONG}</content>`;
    expect(textOf(readXmlFeed(`<feed xml:lang="fr">${atom(content).slice(5)}`))?.lang).toBe("ar");
    expect(textOf(readXmlFeed(atom(content.replace(' xml:lang="ar"', "")).replace("<feed", '<feed xml:lang="fr"')))?.lang).toBe("fr");
  });

  it("hands one story's text over from what was last read of its feed, and asks nothing", async () => {
    const url = "https://full.example/feed";
    const fetchMock = vi.fn().mockImplementation(async () => new Response(rss(story(`<content:encoded>${LONG}</content:encoded>`))));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const feed = await fetchFeeds([url], 5);
      expect(feed?.items[0].full).toBe(true);
      // No list a page is drawn from has the words themselves.
      expect(JSON.stringify(feed)).not.toContain(LONG);
      expect(feedOf(feed!.items[0])).toBe(url);
      expect(storyText(feed!.items[0])?.body.toString()).toBe(LONG);
      // One that no feed handed out has none, whatever its address.
      expect(storyText({ ...feed!.items[0] })).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads three megabytes of anything in time", () => {
    for (const piece of ["<style></style>", "<script></script>", "<", "&#x", "<![CDATA[]]>", "<content:encoded>", "... ", "(", "<img "]) {
      const body = piece.repeat(Math.floor(1_500_000 / piece.length));
      const start = performance.now();
      readXmlFeed(rss(story(`<description>${body}</description><content:encoded>${body}</content:encoded><dc:creator>${piece}</dc:creator>`)));
      expect(performance.now() - start, piece).toBeLessThan(1_500);
    }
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
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const url = "https://health-bad.example/feed";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 }))
    );
    await fetchFeeds([url], 5);
    expect(getFeedHealth()[url]).toMatchObject({ ok: false, error: "HTTP 500" });
    // And in the server's log (#1497).
    expect(warn.mock.calls).toEqual([["feed fetch error", { host: "health-bad.example", reason: "HTTP 500" }]]);
    warn.mockRestore();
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

  it("can't read one cut short before its first entry, which isn't an empty one (#1145)", async () => {
    serve({ "https://cut.example/feed": `<rss version="2.0"><channel><title>Cut</title><item><title>Half a sto`, "https://bare.example/feed": `<feed xmlns="http://www.w3.org/2005/Atom"/>` });
    expect(await fetchFeeds(["https://cut.example/feed"], 5)).toBeNull();
    expect(getFeedHealth()["https://cut.example/feed"]).toMatchObject({ ok: false, error: "The feed was cut short" });
    expect(await fetchFeeds(["https://bare.example/feed"], 5)).toEqual({ title: "", items: [] });
  });

  it("isn't held up by a document that opens its root over and over", async () => {
    serve({ "https://open.example/feed": "<rss ".repeat(400_000), "https://close.example/feed": `<rss >${"</rss ".repeat(300_000)}` });
    const started = performance.now();
    expect(await fetchFeeds(["https://open.example/feed", "https://close.example/feed"], 5)).toBeNull();
    expect(performance.now() - started).toBeLessThan(2_000);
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

  // What Customize and My account call a feed's card without a title (#1220).
  it("gives the title it last read, without asking for it", async () => {
    const urls = ["https://empty-d.example/down", "https://empty-d.example/news"];
    expect(knownFeedTitle(urls)).toBe("");
    serve({ [urls[1]]: rss("Wire", "v1") });
    await fetchFeeds(urls, 5);
    const asked = vi.mocked(fetch).mock.calls.length;
    expect(knownFeedTitle(urls)).toBe("Wire");
    expect(vi.mocked(fetch).mock.calls.length).toBe(asked);
  });

  it("doesn't turn on source labels beside the one feed that has entries", async () => {
    serve({ "https://empty-c.example/quiet": EMPTY, "https://empty-c.example/news": rss("Wire", "v1") });
    const feed = await fetchFeeds(["https://empty-c.example/quiet", "https://empty-c.example/news"], 5);
    expect(feed?.items).toEqual([{ title: "v1", url: "https://x.example/v1", publishedAt: null }]);
  });
});

// #883: on the ambient view a single feed's headlines said how old they
// were and not where they were from.
describe("probeFeed", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says why it couldn't connect, as an app's check does", async () => {
    const failed = (e: unknown) => (vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(e))), probeFeed("https://probe.test/feed.xml").then((r) => r.error));
    const because = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo at 10.0.0.9"), { code }) });
    expect(await failed(because("ENOTFOUND"))).toBe("Name not found");
    expect(await failed(because("DEPTH_ZERO_SELF_SIGNED_CERT"))).toBe("Certificate not trusted");
    expect(await failed(new DOMException("This operation was aborted", "AbortError"))).toBe("Timed out");
    // Never in the error's own words.
    expect(await failed(because("ESOMETHING"))).toBe("Couldn't connect");
  });

  it("says how many of a feed's stories open here (#1501)", async () => {
    const item = (n: number, body: string) => `<item><title>Story ${n}</title><link>https://probe.test/${n}</link>${body}</item>`;
    const whole = `<content:encoded><![CDATA[<p>${"Every word of it is here. ".repeat(200)}</p>]]></content:encoded>`;
    const rss = (...items: string[]) => `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Probe</title>${items.join("")}</channel></rss>`;
    const probe = async (xml: string) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(xml)));
      return probeFeed("https://probe.test/feed.xml");
    };
    expect(await probe(rss(item(1, whole), item(2, whole), item(3, "")))).toEqual({ ok: true, count: 3, title: "Probe", stories: { here: 2, of: 3 } });
    expect(await probe(rss(item(1, "<description>Two sentences. Read more</description>")))).toMatchObject({ count: 1, stories: { here: 0, of: 1 } });
  });
});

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
