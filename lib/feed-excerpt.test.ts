import { describe, expect, it } from "vitest";
import { readJsonFeed, readXmlFeed } from "./feed";

// Feeds as blogs and papers send them: some with the start of each story and
// a way to the rest, and some with short stories that are all there.
const LINK = "https://blog.example/ferry";
const TWO = "The ferry is back on Monday after a winter in the yard, and the first boat leaves the pier at seven. Tickets are the price they were, and the board says that bikes go free until the end of the summer.";
const THREE = `${TWO} The pier's shop opens the same day.`;
const isWhole = (html: string, link = LINK): boolean => {
  const { feed, texts } = readXmlFeed(`<rss version="2.0"><channel><title>T</title><item><title>Ferry</title><link>${link}</link><description>Short.</description><content:encoded><![CDATA[${html}]]></content:encoded></item></channel></rss>`);
  expect(texts.size === 1).toBe(feed.items[0].full === true);
  return texts.size === 1;
};
const under = (title = "Ferry") => `<p>The post <a href="${LINK}" rel="nofollow">${title}</a> appeared first on <a href="https://blog.example">The Pier</a>.</p>`;

describe("the start of a story", () => {
  it.each([
    ["Continue reading", `<p>${TWO}</p><p><a href="${LINK}">Continue reading <span class="meta-nav">&rarr;</span></a></p>`],
    ["its title after that", `<p>${TWO} <a class="more-link" href="${LINK}">Continue reading &#8220;Ferry&#8221;</a></p>`],
    ["Read more, after nothing", `<p>The ferry is back on Monday after a winter in the yard, and the first boat leaves the pier at seven. Tickets are the price they were, and the board says that bikes go free until the <a href="/ferry">Read more</a></p>`],
    ["read more, in a line of its own", `<p>${TWO}</p>\n<div class="more"><strong><a href="${LINK}?from=rss&amp;x=1">read more</a></strong></div>`],
    ["the full story", `<p>${TWO}</p><p><a href="https://www.blog.example/ferry">Read the full story at The Pier.</a></p><img src="https://count.example/1.gif" width="1" height="1">`],
    ["dots", `<p>${TWO} And&#8230;</p>`],
    ["dots in brackets", `<p>${TWO} And [&#8230;]</p>`],
    ["dots in brackets, over a footer", `<p>${TWO} And [&#8230;]</p>\n${under()}`],
    ["a link on, over a footer", `<p>${TWO}</p><p><a href="${LINK}">Read more</a></p>${under("What &#8220;back&#8221; means")}`],
    ["a paragraph and a footer", `<p>${TWO}</p>\n${under()}`],
    ["another language's", `<p>${TWO}</p><p><a href="${LINK}">Lire la suite</a></p>`],
    ["another language's footer", `<p>${TWO} [&hellip;]</p><p>Der Beitrag <a href="${LINK}">Ferry</a> erschien zuerst auf <a href="https://blog.example">Pier</a>.</p>`],
    ["a script with no spaces", `<p>${"\u6a4b\u306f\u958b\u3044\u3066\u3044\u308b\u3002".repeat(30)}</p><a href="${LINK}">\u7d9a\u304d\u3092\u8aad\u3080</a>`],
  ])("isn't taken for all of it: %s", (_, html) => {
    expect(isWhole(html)).toBe(false);
  });

  it("isn't either as plain text", () => {
    const of = (text: string) => readJsonFeed(JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [{ title: "Ferry", url: LINK, content_text: text }] }))?.texts.size;
    expect(of(`${TWO} Read more`)).toBe(0);
    expect(of(`${TWO}\n\nContinue reading: Ferry`)).toBe(0);
    expect(of(`${TWO} [...]`)).toBe(0);
    expect(of(`${TWO} On her own page there is a good deal to read more of.`)).toBe(1);
    expect(of(`${TWO} Read slowly.`)).toBe(1);
  });
});

describe("a short story that's all there", () => {
  it.each([
    ["a few sentences", `<p>${THREE}</p>`],
    ["with its date as its own address", `<p>${THREE}</p><p><a href="${LINK}">December 30, 2026</a></p>`],
    ["with a mark as its own address", `<p>${THREE} <a href="${LINK}" title="Permanent link">\u2605</a></p>`],
    ["with a way to talk about it", `<p>${THREE}</p><p><a href="${LINK}#comments">3 comments</a></p>`],
    ["about a page elsewhere", `<p>${THREE} <a href="https://paper.example/ferry">Read more</a></p>`],
    ["with that in its last sentence", `<p>${THREE} On the board's page you can <a href="https://blog.example/board">read more about it</a>.</p>`],
    ["that goes on after such a link", `<p>${TWO} <a href="${LINK}">Read more</a></p><p>The board meets on Tuesday.</p>`],
    ["of two paragraphs over a footer", `<p>${TWO}</p><p>The board meets on Tuesday.</p>\n${under()}`],
    ["of one long paragraph over a footer", `<p>${THREE.repeat(3)}</p>\n${under()}`],
    ["that ends in dots after a good deal of it", `<p>${`${THREE} `.repeat(5)}And so it goes...</p>`],
    ["that writes of a post", `<p>${TWO} The post by the pier was the first on the shore, and it appeared first on a map of 1840, he says.</p><p>It's still there.</p>`],
  ])("stays one: %s", (_, html) => {
    expect(isWhole(html)).toBe(true);
  });

  it("is told at once, whatever's in it", () => {
    const from = performance.now();
    for (const piece of ["The post a appeared first on ", "<a ", "<a href=", "<p><a href='/x'>Read more ", "[\u2026", "<", "&#8230;", "\u2026 read "]) isWhole(`<p>${TWO}</p>${piece.repeat(Math.floor(100_000 / piece.length))}`);
    expect(performance.now() - from).toBeLessThan(2_000);
  });
});
