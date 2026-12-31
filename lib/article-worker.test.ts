import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type http from "node:http";
import { articlePage, forgetArticlePages } from "./article-page";
import type { ArticleNode } from "./article";
import { outsideWorld } from "./testing/outside";

// What's taken of a page as its article (#1437), from pages with the shapes
// that sites' have, read by the real thread.
const PAGES = new Map<string, string>();
let world: Awaited<ReturnType<typeof outsideWorld>>;
beforeAll(async () => {
  const answer = (req: http.IncomingMessage, res: http.ServerResponse) => void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGES.get(req.url ?? ""));
  world = await outsideWorld({ "news.example": { at: "93.184.216.34", answer } });
});
afterAll(async () => {
  forgetArticlePages();
  await world.close();
});

const page = (main: string, head = "") => `<!doctype html><html lang="en"><head><title>Ferry back by spring - The Harbor Post</title>${head}</head><body>
  <header><a href="/">The Harbor Post</a><nav><a href="/news">News</a><a href="/tides">Tides</a></nav></header>${main}<footer>About us</footer></body></html>`;
// What's read of it: a line for each block, and whether it says it's partial.
async function read(html: string) {
  const path = `/${PAGES.size}`;
  PAGES.set(path, html);
  const got = await articlePage(`https://news.example${path}`);
  if ("none" in got) return { none: got.none, lines: [], partial: undefined };
  const flat = (nodes: readonly ArticleNode[]): string => nodes.map((n) => (typeof n === "string" ? n : n.tag === "img" ? "[picture]" : flat(n.children ?? []))).join("");
  const lines = (nodes: readonly ArticleNode[]): string[] =>
    nodes.flatMap((n) => (typeof n !== "string" && /^(?:figure|ul|ol|blockquote)$/.test(n.tag) ? lines(n.children ?? []) : [flat([n]).trim()]));
  return { none: undefined, lines: lines(got.article.nodes).filter(Boolean), partial: got.article.partial };
}

const said = (n: number) => `Paragraph ${n} says what the harbor board heard about the ferry, the pier it needs and who is to pay for the two of them by the spring, which was point ${n}.`;
const story = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => said(from + i));
const p = (text: string) => `<p>${text}</p>`;
// A page built of blocks, each in boxes of its own.
const block = (inside: string, kind = "text") => `<div data-component="${kind}-block" class="c${kind.length}x"><div class="inner">${inside}</div></div>`;

describe("an article made of blocks (#1437)", () => {
  // What stands between them makes the middle look like something else.
  const between = `${block('<ul><li><a href="/a">Ferry times for the week</a></li><li><a href="/b">Where the pier money went</a></li></ul>', "links")}`;
  it("keeps every paragraph, its headings and lists, and not the links to other stories", async () => {
    const body = [
      ...story(1, 4).map((s) => block(p(s))),
      between,
      block("<h2>What the pier needs</h2>", "heading"),
      ...story(5, 7).map((s) => block(p(`${s} <a href="/c">The board's own report has the figures</a> and <a href="/d">the pier's history</a>.`))),
      block(`<p>It needs three things:</p><ul><li>new piles</li><li>a longer ramp</li><li>lights</li></ul>`),
      ...story(8, 14).map((s) => block(p(s))),
      block("<h2>More on this story</h2>", "heading"),
      between,
    ].join("");
    const got = await read(page(`<main><article>${body}</article></main>`));
    expect(got.lines.filter((l) => l.startsWith("Paragraph")).map((l) => Number(l.split(" ")[1]))).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(got.lines).toEqual(expect.arrayContaining(["What the pier needs", "It needs three things:", "new piles", "a longer ramp", "lights"]));
    for (const gone of ["More on this story", "Ferry times for the week"]) expect(got.lines).not.toContain(gone);
    expect(got.partial).toBeUndefined();
  });

  it("keeps them where the page's <main> holds them with no <article>", async () => {
    const got = await read(page(`<main id="content">${story(1, 9).map((s, n) => (n % 4 === 3 ? `<section class="sidebar-like">${p(s)}</section>` : block(p(s)))).join("")}</main>`));
    expect(got.lines).toEqual(story(1, 9));
    expect(got.partial).toBeUndefined();
  });
});

describe("an article that isn't all there", () => {
  const nine = story(1, 9).map(p).join("");
  it.each([
    ["the rest is folded away", page(`<main><article>${nine}<div hidden>${story(10, 16).map(p).join("")}</div></article></main>`)],
    ["the page says it's longer", page(`<main><article>${nine}</article></main>`, `<script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","wordCount":1200}]}</script>`)],
    ["the page has other stories as long beside it", page(`<main>${[1, 2, 3].map(() => `<article>${nine}</article>`).join("")}</main>`)],
  ])("says so when %s", async (_, html) => {
    const got = await read(html);
    expect(got.lines.slice(0, 9)).toEqual(story(1, 9));
    expect(got.partial).toBe(true);
  });

  it.each([
    ["its page leads to a second one", `${nine}<p><a href="?page=2">Next page</a></p>`],
    ["a box of its own is named for something to share", `${nine}<div class="share">${["The pier is shut on Mondays.", "The ramp is open all week.", "The lights are out for now."].map(p).join("")}</div>${p(said(10))}`],
    ["a good part of a paragraph is hidden", `${nine}<p>The search followed <span hidden>the arrest of the man who had kept the board's keys since the spring and </span>a complaint about the ramp and the lamps on it.</p>${p(said(10))}`],
    ["a large picture went from among them", `${nine}<div class="extra"><img src="/pier.jpg" width="900" height="600"></div>${p(said(10))}`],
  ])("says so when %s", async (_, body) => {
    expect((await read(page(`<main><article>${body}</article></main>`))).partial).toBe(true);
  });

  // What went from between its paragraphs, and was never the article's.
  const bar = `<div class="bar"><div><button aria-label="Save"><svg><title>Save Story</title><path d="M0 0"></path></svg><span>Save this story</span></button><button><svg><title>Comment</title></svg><div><svg><title>Loader</title></svg></div></button><button><div>Send it</div></button></div></div>`;
  it.each([
    ["buttons in a bar, again and again", bar + nine + bar + p(said(10)) + bar],
    ["buttons in a row, with a lot to say", `${p(said(1))}<section>${["Read it in the app, in a window of its own", "Keep it to read at another time", "Send it to someone by mail", "Hear about the next one", "Say what you make of it", "Copy the way to it", "Turn off the moving pictures"].map((t) => `<button>${t}</button>`).join(" ")}</section>${story(2, 10).map(p).join("")}`],
    ["a box to sign up in", `${nine}<div class="newsletter-box"><p>Never miss a ferry again.</p><p>Get the week's news each Friday.</p><p>We never pass your address on.</p><form><input type="email"><button>Sign up</button></form></div>${p(said(10))}`],
    ["what else there is to read, after its first paragraph", `${p(said(1))}<div><h3>READ MORE</h3><ul>${["Lamps for the old pier", "The board's new chair", "Who owns the harbor wall", "A longer ramp by summer", "Two boats and one crew", "The lights go out at ten"].map((t, n) => `<li><a href="/${n}"><h4>${t}, and what came of all of it in the end</h4><time>${n + 2} days ago</time></a></li>`).join("")}</ul></div>${story(2, 10).map(p).join("")}`],
    ["the pages of its comments", `${nine}${p(said(10))}<div class="comments"><a href="?page=2">Older</a></div>`],
  ])("doesn't say so for %s", async (_, body) => {
    expect(await read(page(`<main><article>${body}</article></main>`))).toEqual({ none: undefined, lines: story(1, 10), partial: undefined });
  });

  it("doesn't say so for what went from under it, where a note on who wrote it is last", async () => {
    const under = `<aside>${["Follow the harbor on the radio.", "It meets the rules of the press board.", "Ask us before you print this story."].map((t) => `<div>${t}</div>`).join("")}<form><button>Ask</button></form></aside><aside><p>Ada Marsh has written of the harbor and its ferries since 2011.</p></aside>`;
    expect(await read(page(`<main><article>${nine}${under}</article></main>`))).toEqual({ none: undefined, lines: [...story(1, 9), "Ada Marsh has written of the harbor and its ferries since 2011."], partial: undefined });
  });

  it("doesn't say so where only a line over its first sentence went", async () => {
    const over = '<header><div class="no-ads"><p>Long awaited, the longer ramp at the pier is on its way, and the board has said who is to pay for all of it</p><h1>Ferry back by spring</h1></div></header>';
    const got = await read(page(`<main><article>${over}${story(1, 4).map(p).join("")}</article></main>`));
    expect(got).toMatchObject({ lines: story(1, 4), partial: undefined });
  });

  it("doesn't say so of one that's all in one box, its paragraphs told apart by lines' ends", async () => {
    const text = `${story(1, 20).join("<br><br>")}<blockquote>We said it would be back.</blockquote>${story(21, 40).join("<br><br>")}`;
    const got = await read(`<!doctype html><html><head><title>Ferry back by spring</title></head><body><table><tr><td><a href="/">Home</a></td><td><font size="2">${text}</font></td></tr></table></body></html>`);
    expect(got.partial).toBeUndefined();
    expect(got.lines.filter((l) => l.includes("Paragraph")).length).toBeGreaterThan(0);
  });

  it("isn't one whose page has its styles among its paragraphs", async () => {
    const styled = story(1, 9).map((s, n) => `<div><style>.box-${n} { ${"margin: 0; ".repeat(40)} }</style>${s}</div>`).join("");
    expect(await read(page(`<main><article>${styled}</article></main>`))).toEqual({ none: undefined, lines: story(1, 9), partial: undefined });
  });

  it("doesn't say so of one that's as long as the page says", async () => {
    const head = `<script type="application/ld+json">{"@type":"NewsArticle","wordCount":${9 * said(1).split(" ").length}}</script><script type="application/ld+json">not JSON</script>`;
    expect(await read(page(`<main><article>${nine}</article></main>`, head))).toEqual({ none: undefined, lines: story(1, 9), partial: undefined });
  });
});

// What isn't a paragraph goes missing too, and isn't let go without a word.
describe("a list, a table or a picture among the paragraphs", () => {
  const links = (...names: string[]) => `<ul>${names.map((name, n) => `<li><a href="/advice/${name.length}-${n}"><u>${name}</u></a></li>`).join("")}</ul>`;
  const withIn = (what: string, after = "") => page(`<main><article><h1>Ferry back by spring</h1>${story(1, 3).map(p).join("")}${what}${story(4, 6).map(p).join("")}${after}</article></main>`);

  it("stays where all of a list is links to the page's own site, under each heading and after the last paragraph", async () => {
    const got = await read(withIn(`<h2>On the water</h2>${links("Learn to row", "Read a tide table")}<h2>On land</h2>${links("Mend a net", "Walk the wall")}`, `<h2>At home</h2>${links("Tie five knots", "Paint the pier")}<div class="tags">${links("Harbor", "Ferries")}</div><h2>More from the Post</h2>${links("Storm hits the coast", "Harbor wall")}`));
    expect(got).toEqual({ none: undefined, partial: undefined, lines: [...story(1, 3), "On the water", "Learn to row", "Read a tide table", "On land", "Mend a net", "Walk the wall", ...story(4, 6), "At home", "Tie five knots", "Paint the pier"] });
  });

  it("is an article still when most of its words are such links", async () => {
    const got = await read(page(`<main><article><p>${said(1)}</p><p>${said(2)}</p>${["On the water", "On land", "At home"].map((h) => `<h2>${h}</h2>${links(...Array.from({ length: 6 }, (_, n) => `${h}, a thing to try, number ${n + 1}`))}`).join("")}</article></main>`));
    expect(got.lines).toHaveLength(2 + 3 * 7);
    expect(got.partial).toBeUndefined();
  });

  it("stays where its box is an aside, and what else there is to read goes", async () => {
    const got = await read(
      withIn(`<aside class="inline"><h2>By the numbers</h2><table><tr><td>Boats</td><td>14</td></tr><tr><td>Berths</td><td>9</td></tr></table></aside>
        <aside class="inline-photo"><figure><img src="/pier.jpg" width="800" height="600" alt="The pier"><figcaption>The pier</figcaption></figure></aside>
        <aside data-behavior="article_related"><h2>Editor's Picks</h2><ul><li><a href="/x"><img src="/x.jpg"></a><h2><a href="/x">Storm hits the coast</a><div>Ada Marsh</div></h2></li><li><a href="/y"><img src="/y.jpg"></a><h2><a href="/y">Harbor wall to be rebuilt?</a><div>Bo Reed</div></h2></li></ul></aside>
        <div class="box"><div><a href="/z"><img src="/z.jpg"></a></div><div><h3><a href="/coast">Coast</a></h3><h3><a href="/z">What the storm left behind</a></h3></div></div>`),
    );
    expect(got).toEqual({ none: undefined, partial: undefined, lines: [...story(1, 3), "By the numbers", "Boats14Berths9", "[picture]", "The pier", ...story(4, 6)] });
  });

  it("stays where a box beside them says who to ask, and goes where it says where to follow the site", async () => {
    const box = (rows: string[]) => `<aside><h2>Help is there:</h2><ul>${rows.map((r) => `<li>${r}</li>`).join("")}</ul></aside>`;
    const ask = box(['<a href="https://harbor-help.example/">Harbor Help:</a> 555 0101', '<a href="https://pier-line.example/">The Pier Line:</a> (02) 555 0102']);
    const follow = box(['<a href="https://social.example/post">Social</a>', '<a href="https://chat.example/post">Chat</a>']);
    const got = async (what: string) => (await read(page(`<main><article>${story(1, 3).map(p).join("")}${what}${story(4, 6).map(p).join("")}</article></main>`))).lines;
    expect(await got(ask)).toEqual([...story(1, 3), "Help is there:", "Harbor Help: 555 0101", "The Pier Line: (02) 555 0102", ...story(4, 6)]);
    expect(await got(follow)).toEqual(story(1, 6));
  });

  it("isn't mistaken for what's beside it by the name its heading gives itself", async () => {
    const got = await read(withIn(`<h2 id="appendix-related-discussions">Appendix: related discussions</h2>${p(said(9))}`));
    expect(got.lines).toContain("Appendix: related discussions");
  });

  it.each([
    ["a heading is left with nothing under it", '<h2>What it costs</h2><div id="r1"></div><h2>Who pays</h2>'],
    ["what's under one is folded away", `<h2>The timetable</h2><div hidden>${links("Morning", "Noon", "Evening")}</div><h2>Who pays</h2>`],
    ["most of a table is", `<table><tr><td>Monday</td><td>09:10</td></tr>${["Tuesday", "Wednesday", "Thursday"].map((d, n) => `<tr style="display:none"><td>${d}</td><td>1${n}:25</td></tr>`).join("")}</table>`],
  ])("says the article may not be whole when %s", async (_, what) => {
    const got = await read(withIn(what));
    expect(got.lines).toEqual(expect.arrayContaining(story(1, 6)));
    expect(got.partial).toBe(true);
  });

  it("doesn't say so of a heading with one of its own under it, or of the last", async () => {
    const got = await read(withIn(`<h2>What it costs</h2><h3>This year</h3>${p(said(9))}`, "<h2>Comments</h2>"));
    expect(got).toEqual({ none: undefined, partial: undefined, lines: [...story(1, 3), "What it costs", "This year", said(9), ...story(4, 6)] });
  });
});

// A page that doesn't mark its article, and has more lines beside it.
describe("a short post beside a longer column", () => {
  it("is what's read, and not the column", async () => {
    const column = Array.from({ length: 9 }, (_, n) => `<p>Sponsor me, for $${n}, by card, in May</p>`).join("");
    const got = await read(`<!doctype html><html lang="en"><head><title>Ferry back by spring</title></head><body><div id="wrapper"><div id="primary"><div class="entry"><p class="eyebrow">5 March</p><div>${p(said(1))}${p(said(2))}${p(said(3))}</div></div>
      <div class="recent"><h2>Recent articles</h2><ul><li><a href="/a">What the storm left behind</a></li><li><a href="/b">A year of the harbor</a></li></ul></div></div><div id="secondary"><div class="box">${column}</div></div></div></body></html>`);
    expect(got).toEqual({ none: undefined, lines: story(1, 3), partial: undefined });
  });
});

describe("a page that's mostly links", () => {
  const entries = (n: number) => Array.from({ length: n }, (_, i) => `<li><a href="/e/${i}">Episode ${i}: the harbor through the year, with guests from the pier and the board</a></li>`).join("");
  it.each([
    ["a list of episodes", page(`<main><h1>Harbor Hour</h1><p>${said(1)}</p><ul>${entries(60)}</ul></main>`)],
    ["menus outside any <main>", `<!doctype html><html lang="en"><title>Harbor Hour</title><body><div class="content"><p>${said(1)}</p>${`<div><h2>Shows</h2><ul>${entries(20)}</ul></div>`.repeat(4)}</div></body></html>`],
    ["cards that lead elsewhere", page(`<main>${Array.from({ length: 30 }, (_, i) => `<div class="card"><a href="/s/${i}"><h3>Story ${i}</h3><p>${said(i)}</p></a></div>`).join("")}</main>`)],
  ])("is no article: %s", async (_, html) => {
    expect((await read(html)).none).toBe("unreadable");
  });

  it("is one where they lead elsewhere, as a roundup's do", async () => {
    const links = Array.from({ length: 30 }, (_, n) => `<li><a href="https://site${n}.example/post">What the harbors of the coast did in week ${n} of the year</a></li>`);
    const got = await read(page(`<main><article><p>${said(1)}</p><h2>Harbors</h2><ul>${links.slice(0, 15).join("")}</ul><p>${said(2)}</p><h2>Piers</h2><ul>${links.slice(15).join("")}</ul></article></main>`));
    expect(got.lines).toHaveLength(34);
    expect(got.partial).toBeUndefined();
  });

  it("is one where a sentence leads up to its list of links", async () => {
    const got = await read(page(`<main><article>${story(1, 5).map(p).join("")}<p>The board's papers:</p><ul>${entries(3)}</ul></article></main>`));
    expect(got.lines.filter((l) => l.startsWith("Episode"))).toHaveLength(3);
  });
});

describe("what isn't an article's words", () => {
  const rest = story(3, 9).map(p).join("");
  it("goes by what the markup says of it: hidden words, times, credits, boxes with a button", async () => {
    const got = await read(
      page(`<main><article>
        <header><h1>Ferry back by spring</h1></header>
        <div class="Byline-x1"><span>By</span><span>Ada Marsh</span><span>Harbor reporter</span></div>
        <div><span>Published <time datetime="2026-03-04T09:00:00Z">4 March</time></span></div>
        <figure><div><img src="/pier.jpg" width="900" height="600" alt="The pier"></div><span>Image source, <b>Harbor Pictures</b></span><figcaption>The pier in March</figcaption></figure>
        <h2>Ferry back by spring</h2>
        <p>${said(1)} <a href="https://board.example/">The board<span class="visually-hidden">, external</span></a> meets in May.</p>
        <p>${said(2)}<span hidden> Hidden words.</span></p>
        <div class="promo-box"><h3>Get in touch</h3><p>Tell us about your crossing.</p><button>Send your story</button></div>
        ${rest}
        <p>It opens at noon on the first day. <button>Copy</button></p>
        <p rel="author"><a rel="author" href="/ada">Ada Marsh</a></p>
        <div><button>Share</button> <span>Share this page</span></div>
      </article></main>`),
    );
    expect(got.lines).toEqual(["[picture]", "The pier in March", `${said(1)} The board meets in May.`, said(2), ...story(3, 9), "It opens at noon on the first day."]);
    expect(got.partial).toBeUndefined();
  });

  it("isn't an article that's tagged with a name of what is", async () => {
    const kind = 'class="post tag-newsletter category-promo tag-ads"';
    const list = `<ul>${["New piles", "A longer ramp", "Lamps"].map((t) => `<li>${t} come before the summer, <a href="https://board.example/${t}">as the board has it</a>.</li>`).join("")}</ul>`;
    const got = await read(page(`<main><p>What the harbor does this week, in a few lines for the busy.</p><article ${kind}>${p(said(1))}${list}${p(said(2))}</article><section><h2>About the author</h2><p>${"Ada Marsh has written of the harbor and its ferries for as long as there have been ferries. ".repeat(5)}</p></section></main>`));
    expect(got.lines).toEqual(expect.arrayContaining([said(1), "New piles come before the summer, as the board has it.", "Lamps come before the summer, as the board has it.", said(2)]));
  });

  it("isn't a link in a sentence whose class is named for the file it's in", async () => {
    const link = '<a class="Link_link__x1 ScreenReaderOnly_linkHint__x2" href="/keys">the arrest of the man with the keys</a>';
    const hidden = '<span class="ScreenReaderOnly_screenReaderOnly__x3">(opens in a new tab)</span>';
    const got = await read(page(`<main><article>${story(1, 5).map(p).join("")}<p>The search followed ${link}${hidden}, and a complaint about the ramp.</p></article></main>`));
    expect(got.lines).toEqual([...story(1, 5), "The search followed the arrest of the man with the keys, and a complaint about the ramp."]);
  });

  it("isn't a heading as large as a title's, well into the article", async () => {
    const got = await read(page(`<main><article>${story(1, 5).map(p).join("")}<h1>Quote of the week</h1>${story(6, 8).map(p).join("")}</article></main>`));
    expect(got.lines).toEqual([...story(1, 5), "Quote of the week", ...story(6, 8)]);
  });

  it("is what readers wrote under it, and an article in a box named for them stays", async () => {
    const comments = '<details class="CommentBox" open><summary><h3>Which pier?</h3></summary><div>It would help to know which of the two piers this is about, as mine is the other one.</div></details>';
    expect((await read(page(`<main><article>${story(1, 6).map(p).join("")}${comments}</article></main>`))).lines).toEqual(story(1, 6));
    expect((await read(page(`<main><article class="comments-area">${story(1, 6).map(p).join("")}</article></main>`))).lines).toEqual(story(1, 6));
  });

  it("is a box of comments under it, before the next story, and not a part of it that's about them", async () => {
    const box = '<section id="comments"><h2>Comment on this article</h2><p>We read what comes in before it is shown, and leave out what is rude or beside the point.</p><button>Show comments</button></section>';
    const next = '<section><h2>Next article</h2><div>Who is to pay for the lamps on the old pier?</div></section>';
    const cards = `<section><h2>Also in Ferries</h2>${["Lamps", "Ramps", "Ropes"].map((t) => `<div><a href="/${t}"><img src="/${t}.jpg" width="900" height="600"></a><h3>${t} for the old pier at last</h3><div>March 2, 2026</div><button>Read later</button></div>`).join("")}</section>`;
    const got = await read(page(`<main>${story(1, 8).map(p).join("")}${cards}${box}${next}</main>`));
    expect(got.lines.filter((l) => /comment|rude/i.test(l))).toEqual([]);
    expect(got).toMatchObject({ lines: expect.arrayContaining(story(1, 8)), partial: undefined });
    const about = '<section id="comments"><h2>Comments</h2><p>A line that begins with two strokes is a comment, and the program leaves it out.</p></section>';
    expect((await read(page(`<main><article>${story(1, 8).map(p).join("")}${about}</article></main>`))).lines).toEqual([...story(1, 8), "Comments", "A line that begins with two strokes is a comment, and the program leaves it out."]);
  });

  it("isn't a heading or a quote that says something of its own", async () => {
    const got = await read(page(`<main><article><h1>Ferry back by spring</h1>${story(1, 4).map(p).join("")}<h2>Ferry times</h2>${rest}<blockquote><p>We said it would be back.</p></blockquote><p>A short last line.</p></article></main>`));
    expect(got.lines).toEqual([...story(1, 4), "Ferry times", ...story(3, 9), "We said it would be back.", "A short last line."]);
  });
});

// What a page holds and shows only to some, or once a script says so.
describe("the parts a page doesn't show", () => {
  const eight = story(1, 8).map(p).join("");
  const none = '<img src="/seal.png" width="80" height="80" alt="">';
  it("aren't the article's: an offer, a link that's run out, a letter to sign up to", async () => {
    const got = await read(
      page(`<main><article>
        <x-opt-in class="opt-in--card"><figure><img src="/film.jpg" width="900" height="600" alt="The film"></figure><div class="opt-in__box"><h2>We'd like to show you this</h2><p>With your consent a film is loaded from another site here.</p><button>Load it now</button><p>I agree that films from other sites are shown to me, and that they may learn who I am.</p><noscript><x-iframe src="//www.youtube-nocookie.com/embed/abcdefghijk"></x-iframe></noscript></div></x-opt-in>
        <div class="publish-info"><span class="publish-info__read-time">Reading time: 5 min.</span></div>${eight}
        <div class="ad ad--inread"><p>Films by the Post</p><button popovertarget="more">more</button><div id="more" popover><ul><li><a href="/films">All films</a></li></ul></div></div>
        ${p(said(9))}
        <div aria-hidden="true">${none}<p>Your free stories for this month are used up. Come back next month.</p></div>
        <div hidden>${none}<p>This story is for members, and you aren't one of them yet.</p></div>
        <x-gift has-access><div><aside class="curtain"><div>${none}</div><div>This link has run out.</div><p>Links to stories run out after seven days, or when they're opened too often.</p><p>You need the Post Plus to read this story. Try it for a week.</p></aside></div></x-gift>
        <h3>Read also</h3>
        <figure class="branding"><a href="/letters/sign-up"><x-img><img src="/letter.png" width="1200" height="600" alt="Sign up to the letter"></x-img></a></figure>
        <p>(am)</p>
      </article></main>`),
    );
    expect(got).toEqual({ none: undefined, lines: ["Watch the video on YouTube", ...story(1, 9), "(am)"], partial: undefined });
  });

  it("are, where they're what holds it, or as long as a part of it", async () => {
    const whole = await read(page(`<main><article><x-story>${eight}</x-story><x-lightbox><figure><a href="/pier"><img src="/pier.jpg" width="900" height="600"></a><figcaption>The pier</figcaption></figure></x-lightbox></article></main>`));
    expect(whole).toEqual({ none: undefined, lines: [...story(1, 8), "[picture]", "The pier"], partial: undefined });
    const more = await read(page(`<main><article>${eight}<x-more>${story(9, 12).map(p).join("")}</x-more></article></main>`));
    expect(more.lines).toEqual(story(1, 12));
  });
});

// A leftover line is a smaller fault than a lost sentence: what looks like a
// byline, a date or a box of the page's stays where it stands between an
// article's paragraphs and says something.
describe("a short line between the paragraphs", () => {
  const withIn = (what: string) => page(`<main><article><h1>Ferry back by spring</h1>${story(1, 3).map(p).join("")}${what}${story(4, 6).map(p).join("")}</article></main>`);
  it.each<[string, string, string[]]>([
    ["a sentence with a date", '<p>It ended on <time datetime="2026-03-12">12 March</time>.</p>', ["It ended on 12 March."]],
    ["one that says how long ago", "<p>The shop closed 10 years ago.</p>", ["The shop closed 10 years ago."]],
    ["one with no full stop", "<div>The shop closed 10 years ago</div>", ["The shop closed 10 years ago"]],
    ["a timeline", "<ul><li><time>1998</time> Company founded</li><li><time>2004</time> Sold to a rival</li></ul>", ["1998 Company founded", "2004 Sold to a rival"]],
    ["a table's rows", "<table><tr><th><time>1998</time></th><td>Founded</td></tr><tr><th><time>2004</time></th><td>Sold</td></tr></table>", ["1998Founded2004Sold"]],
    ["a list of terms", "<dl><dt><time>1998</time></dt><dd>Founded</dd></dl>", ["1998", "Founded"]],
    ["a log's times", ["09:10", "09:25", "09:40", "09:55"].map((t) => `<div><time>${t}</time></div><p>Seen from the pier.</p>`).join(""), ["09:10", "09:25", "09:40", "09:55"].flatMap((t) => [t, "Seen from the pier."])],
    ["someone who's written of", '<p>As <a rel="author" href="/j">Jane Doe</a> wrote in May, nobody was told of the plan.</p>', ["As Jane Doe wrote in May, nobody was told of the plan."]],
    ["a step with a button", "<div><p>Run the installer again and choose Repair when it asks you to.</p><button>Copy</button></div>", ["Run the installer again and choose Repair when it asks you to."]],
    ["a row with a button", "<ol><li>Open it <button>Copy</button></li><li>Close it <button>Copy</button></li></ol>", ["Open it", "Close it"]],
    ["a caption that isn't marked as one", '<figure><img src="/a.jpg" width="800" height="600"><p>The old lighthouse at dusk</p></figure>', ["[picture]", "The old lighthouse at dusk"]],
    ["a roundup's links", '<h2>Tools</h2><ul><li><a href="https://a.example/x">A backup tool in one file</a></li><li><a href="https://b.example/y">A map of your network</a> by Bo</li></ul>', ["Tools", "A backup tool in one file", "A map of your network by Bo"]],
    ["a long list of the site's own", `<h2>The year's stories</h2><ul>${Array.from({ length: 9 }, (_, n) => `<li><a href="/y/${n}">Story ${n} of the year</a></li>`).join("")}</ul>`, ["The year's stories", ...Array.from({ length: 9 }, (_, n) => `Story ${n} of the year`)]],
    ["a quote's source", "<blockquote><p>We will rebuild it.</p><footer>Mayor Ann Lee</footer></blockquote>", ["We will rebuild it.", "Mayor Ann Lee"]],
    ["a label and a button in a sentence", "<p>Press <label>Save</label> or <button>Send</button> and wait for the <span role=\"status\">Ready</span> light.</p>", ["Press Save or Send and wait for the Ready light."]],
    ["a box named for its subject", ["social-housing", "related-work", "comment"].map((name) => `<div class="${name}"><p>The flats by the pier are older than it is.</p></div>`).join(""), Array(3).fill("The flats by the pier are older than it is.")],
    ["a note of its own", "<aside><strong>Note:</strong> The ramp is steep at low water.</aside>", ["Note: The ramp is steep at low water."]],
    ["a post that's quoted", '<div class="social-embed"><blockquote><p>We said it would be back.</p></blockquote></div>', ["We said it would be back."]],
  ])("stays: %s", async (_, what, lines) => {
    expect(await read(withIn(what))).toEqual({ none: undefined, lines: [...story(1, 3), ...lines, ...story(4, 6)], partial: undefined });
  });

  it.each([
    ["a time on its own", '<p>Updated <time datetime="2026-03-12T10:00:00Z">2 hours ago</time></p>'],
    ["a name on its own", '<div>By <a rel="author" href="/j">Jane Doe</a></div>'],
    ["a button and its words", "<div><span>Share this page</span><button>Share</button></div>"],
    ["what else its site has", '<h2>More on this</h2><ul><li><a href="/x">Storm hits the coast</a></li><li><a href="https://es.news.example/y">Harbor wall to be rebuilt</a></li></ul>'],
    ["a box to sign up in", '<div class="newsletter"><h3>The Post by mail</h3><p>Get it each morning.</p></div>'],
    ["a label in a form", '<form><label>Your name</label><input name="n"></form>'],
    ["links in a box that's beside it", '<div class="related-links"><ul><li><a href="https://a.example/x">Storm hits the coast</a></li><li><a href="https://b.example/y">Harbor wall</a></li></ul></div>'],
  ])("goes: %s", async (_, what) => {
    expect(await read(withIn(what))).toEqual({ none: undefined, lines: story(1, 6), partial: undefined });
  });

  it("goes before the first of them, where it's who and when", async () => {
    const top = '<p>By <a rel="author" href="/j">Jane Doe</a> in the harbor, for the Post</p><ul><li><time>12 March</time></li><li>Harbor</li></ul><p>Published on Thursday, <time>12 March</time></p><div class="byline"><span>By</span><span>Ada Marsh, who has written about the harbor since the spring of last year</span></div>';
    const got = await read(page(`<main><article>${top}${story(1, 8).map(p).join("")}<p>First published by the Post on <time>12 March</time></p></article></main>`));
    expect(got.lines.filter((l) => l !== "Harbor")).toEqual(story(1, 8));
  });

  it("says the article may not be whole when more than a line or two went", async () => {
    const boxes = ["The pier is shut", "The ramp is open", "The lights are out"].map((l) => `<div><span>${l}</span><button>Copy</button></div>`).join("");
    expect(await read(withIn(boxes))).toEqual({ none: undefined, lines: story(1, 6), partial: true });
  });
});

describe("a formula in an article", () => {
  it("stays in its line, drawn by the site or left to a script", async () => {
    const drawn = (name: string, says: string) => `<object class="${name}" type="image/svg+xml" data="https://news.example/math/${says.length}.svg" style="height: 12px;">${says}</object>`;
    const got = await read(
      page(`<main><article>${story(1, 5).map(p).join("")}<p>Take ${drawn("inline latex-math", "N")} boats and ${drawn("x", "M")} piers, or <script type="math/tex">k<3</script> of <span class="katex"><span class="katex-html" aria-hidden="true">each</span></span>.</p>${drawn("block latex-math", "\\[N = \\frac{M}{2}\\]")}
        <p>With <span class="mwe-math-element"><span style="display: none;"><math alttext="{\\displaystyle n}"><mi>n</mi></math></span><img src="https://api.example/svg/1" aria-hidden="true" alt="{\\displaystyle n}"></span> of them left.</p>${story(6, 8).map(p).join("")}</article></main>`),
    );
    expect(got).toEqual({ none: undefined, lines: [...story(1, 5), "Take N boats and M piers, or \\(k<3\\) of each.", "N = \\frac{M}{2}", "With n of them left.", ...story(6, 8)], partial: undefined });
  });

  it("isn't a chart, which is said to be there", async () => {
    const chart = `<figure><svg viewBox="0 0 90 60"><text>2024</text><text>2025</text><text>2026</text><path d="M0 0h9"></path></svg><figcaption>Boats a year</figcaption></figure>`;
    const got = await read(page(`<main><article>${story(1, 4).map(p).join("")}${chart}${story(5, 8).map(p).join("")}<figure><svg><path d="M0 0h9"></path></svg></figure></article></main>`));
    expect(got.lines).toEqual([...story(1, 4), "See what\u2019s shown here on news.example", "Boats a year", ...story(5, 8)]);
  });
});

describe("a picture in an article", () => {
  const withIn = (what: string) => page(`<main><article>${story(1, 4).map(p).join("")}${what}${story(5, 8).map(p).join("")}</article></main>`);
  it.each([
    ["its <picture> has its address", '<picture><source data-srcset="/pier.jpg?w=570, /pier.jpg?w=1140 2x"><img class="lazyload" width="570" height="320"></picture>'],
    ["it has it itself", '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-lazy-src="/pier?id=7" width="570" height="320">'],
  ])("is there where a script would fetch it once it's scrolled to: %s", async (_, picture) => {
    const got = await read(withIn(`<figure>${picture}<figcaption>The pier</figcaption></figure>`));
    expect(got.lines).toEqual([...story(1, 4), "[picture]", "The pier", ...story(5, 8)]);
  });

  it("is said to be there where it's drawn in the page, between two paragraphs", async () => {
    const see = "See what\u2019s shown here on news.example";
    const drawing = '<svg viewBox="0 0 90 60"><text>low</text><text>high</text><text>ebb</text><path d="M0 0h9"></path></svg>';
    for (const what of [`<div>${drawing}</div>`, '<section><canvas width="440" height="420">The tide, by the hour.</canvas><label for="hour">Hour</label><input id="hour" type="range"></section>'])
      expect((await read(withIn(what))).lines).toEqual([...story(1, 4), see, ...story(5, 8)]);
    // One that's beside the article, or an icon, isn't its own.
    const beside = page(`<div>${drawing}<canvas></canvas></div><main><article>${story(1, 4).map(p).join("")}<svg viewBox="0 0 9 9"><path d="M0 0h9"></path></svg>${story(5, 8).map(p).join("")}</article></main>`);
    expect((await read(beside)).lines).toEqual(story(1, 8));
  });
});

describe("a page that's all one form", () => {
  it("is read, with the pictures its buttons enlarge", async () => {
    const got = await read(page(`<form id="site" action="/"><main><article>${story(1, 4).map(p).join("")}<figure><button><img src="/pier.jpg" width="800" height="600"></button><figcaption>The pier</figcaption></figure>${story(5, 8).map(p).join("")}</article></main><input name="q"><button>Search</button></form>`));
    expect(got.lines).toEqual([...story(1, 4), "[picture]", "The pier", ...story(5, 8)]);
  });
});

describe("a time that's only right for a while", () => {
  const body = story(1, 8).map(p).join("");
  it("is left out on its own, and is the day it was in a sentence", async () => {
    const got = await read(
      page(`<main><article><p>Updated 41 minutes ago</p><div><span>3 hours ago</span></div>${body}<p>The board met <time datetime="2026-03-04T09:00:00Z">2 hours ago</time>, and it will meet again before the ferry is back on the water.</p><p>The first ferry ran 100 years ago, from the old pier, and the board has the ticket.</p></article></main>`),
    );
    expect(got.lines).toEqual([...story(1, 8), "The board met March 4, 2026, and it will meet again before the ferry is back on the water.", "The first ferry ran 100 years ago, from the old pier, and the board has the ticket."]);
  });
});

describe("a video in an article", () => {
  const eight = story(1, 8).map(p);
  const withIn = (what: string) => page(`<main><article>${eight.slice(0, 3).join("")}${what}${eight.slice(3).join("")}</article></main>`);
  const watch = "Watch the video on news.example";
  it.each([
    ["a player a script fills", '<div data-component="video-block"><div class="media-player"><div class="placeholder"></div></div></div>', watch],
    ["a <video>", '<figure><video src="/v.mp4" poster="/v.jpg"></video></figure>', watch],
    ["a <video> with no address", '<div class="x"><video></video></div>', watch],
    ["a video that's a picture and a number", '<figure class="video" data-video="watch,640,360,5051"><picture><img src="/v.jpg"></picture><span class="play-button">play</span><figcaption><div>1:06</div></figcaption></figure>', watch],
    ["a frame that waits for consent", '<div><iframe src="about:blank" data-cmp-src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" width="640" height="360"></iframe></div>', "Watch the video on YouTube"],
    ["a player in a box beside the text", '<aside class="module-iframe"><iframe src="https://play.example/embed/1" height="152" width="100%"></iframe></aside>', "See what\u2019s shown here on news.example"],
    ["a quiz's frame, filled by a script", '<div data-block="quiz"><div><iframe title="quiz" style="height:0"></iframe></div></div>', "See what\u2019s shown here on news.example"],
    ["an empty box for a chart", '<div class="chart-embed" data-src="visualisation/1"></div><script src="/embed.js"></script>', "See what\u2019s shown here on news.example"],
    ["code a script writes in its place", '<script src="https://gist.github.com/harbor/1f2e3d.js"></script>', "See what\u2019s shown here on news.example"],
    ["a player's place, with its title in it", '<div class="player-placeholder-box"><div role="button" title="The pier"><img src="/v.jpg"><p>The first ferry leaves the pier with the board</p><span>2:05</span></div></div>', watch],
    ["a frame with a button under it", '<div><iframe src="https://play.example/embed/1" width="640" height="360"></iframe><div><button>Full screen</button></div></div>', "See what\u2019s shown here on news.example"],
    ["a video that says what a site learns of you", '<div data-video-id="5051"><img src="/v.jpg" width="640" height="360"><button aria-label="Accept and play"></button><div><strong>Load this video?</strong><p>The site it is on may learn who you are once you do.</p><button>Accept</button></div></div>', watch],
    ["a picture that's a link to one", '<figure><div class="facade"><a href="https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1" aria-label="The pier"><img src="/v.jpg" width="640" height="360"></a></div></figure>', "Watch the video on YouTube"],
    ["a picture with a button that plays it", '<div class="top"><div><img src="/v.jpg" width="900" height="600"></div><button aria-label="Play the video"></button></div>', watch],
    ["a player that waits to be pressed", '<p><lite-youtube videoid="dQw4w9WgXcQ" playlabel="Play: The pier"></lite-youtube></p>', "Watch the video on YouTube"],
    ["another site's player", '<div><iframe src="https://play.example/embed/1" width="640" height="360"></iframe></div>', "See what’s shown here on news.example"],
  ])("says so where it was, with a way to it: %s", async (_, what, line) => {
    const got = await read(withIn(what));
    expect(got.lines).toEqual([...story(1, 3), line, ...story(4, 8)]);
  });

  it("keeps what it says of a video under it", async () => {
    const got = await read(withIn('<figure data-video-id="5051"><img src="/v.jpg"><figcaption>The first ferry leaves the pier</figcaption></figure>'));
    expect(got.lines).toEqual([...story(1, 3), watch, "The first ferry leaves the pier", ...story(4, 8)]);
    const cover = await read(withIn('<figure><div><div id="youtube-dQw4w9WgXcQ" class="hidden"></div><button title="Play"></button><img src="/v.jpg" width="900" height="600"></div><figcaption>The first ferry leaves the pier</figcaption></figure>'));
    expect(cover.lines).toEqual([...story(1, 3), "Watch the video on YouTube", "[picture]", "The first ferry leaves the pier", ...story(4, 8)]);
  });

  it("isn't a counter's pixel, a button to like the page with, or a picture", async () => {
    const got = await read(withIn('<iframe src="//www.facebook.com/plugins/like.php?href=https://news.example/1" width="450" height="35"></iframe><iframe src="https://count.example/p" width="1" height="1"></iframe><img src="/a.jpg" class="media-player-thumb" width="800" height="600">'));
    expect(got.lines).toEqual([...story(1, 3), "[picture]", ...story(4, 8)]);
  });

  it("is said first where the page has one and doesn't say where", async () => {
    const head = '<script type="application/ld+json">{"@type":"VideoObject","name":"The ferry"}</script>';
    expect((await read(page(`<main><article>${eight.join("")}</article></main>`, head))).lines).toEqual([watch, ...story(1, 8)]);
  });
});
