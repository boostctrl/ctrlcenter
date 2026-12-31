import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ArticleBody from "./ArticleBody";
import { MAX_CHARS, MAX_DEPTH, MAX_ELEMENTS, MAX_PICTURES, readArticle, readPlainText, type ArticleNode } from "@/lib/article";

// A story's text from the HTML someone else wrote to the page a browser reads
// (#1429): what lib/article.ts makes of it, as ArticleBody draws it, and as
// the document's own parser then builds it.

const STORY = "https://news.example/2026/story.html";
// Pictures are drawn from this server alone, so here each is given an address
// on it, as lib/story.ts does, with its own at the end.
const PICTURE = "/api/feed/picture?";
const ours = (nodes: readonly ArticleNode[]): ArticleNode[] =>
  nodes.map((n) => (typeof n === "string" ? n : { ...n, ...(n.src ? { src: `${PICTURE}${n.src}` } : {}), ...(n.children ? { children: ours(n.children) } : {}) }));
const draw = (nodes: readonly ArticleNode[]) => renderToStaticMarkup(<ArticleBody nodes={ours(nodes)} />);
const TAGS = ["p", "h2", "h3", "h4", "blockquote", "pre", "hr", "br", "ul", "ol", "li", "figure", "figcaption", "img", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "a", "strong", "em", "s", "code", "sub", "sup", "q"];
const ATTRIBUTES: Record<string, string[]> = { a: ["href", "title", "target", "rel"], img: ["src", "alt", "title", "width", "height", "loading", "decoding"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan", "scope"], figure: ["aria-label"] };

// Everything wrong with a story as a browser has read it: what shouldn't be
// in it at all, and what the browser moved, as it then isn't the tree that was
// drawn, which React would find when the page comes to life.
function wrongs(nodes: readonly ArticleNode[]): string[] {
  const holder = document.createElement("div");
  holder.innerHTML = draw(nodes);
  const out: string[] = [];
  // What ArticleBody adds of its own (#1430): the place a wide table scrolls
  // in.
  for (const place of holder.querySelectorAll("div[data-wide]")) {
    if (place.children.length !== 1 || place.childNodes.length !== 1 || place.firstElementChild!.tagName !== "TABLE") out.push(`a table's place holds ${place.innerHTML}`);
    place.replaceWith(...place.childNodes);
  }
  // And what a picture is pressed on to see it larger (#1523).
  for (const place of holder.querySelectorAll("span[data-larger]")) {
    if (place.childNodes.length !== 1 || place.firstElementChild!.tagName !== "IMG") out.push(`a picture's place holds ${place.innerHTML}`);
    place.replaceWith(...place.childNodes);
  }
  for (const img of holder.querySelectorAll("img")) for (const own of ["data-guess", "data-alone"]) img.removeAttribute(own);
  const walk = (el: Element, drawn: readonly ArticleNode[], depth: number) => {
    const read = [...el.childNodes].map((n) => (n instanceof Element ? n.tagName.toLowerCase() : (n.nodeValue ?? "")));
    const meant = drawn.map((n) => (typeof n === "string" ? n : n.tag));
    if (JSON.stringify(read) !== JSON.stringify(meant)) out.push(`in <${el.tagName}>, drew ${meant} and read ${read}`);
    if (depth > MAX_DEPTH) out.push(`${depth} deep`);
    [...el.children].forEach((child, n) => {
      const tag = child.tagName.toLowerCase();
      if (!TAGS.includes(tag)) out.push(`<${tag}>`);
      for (const { name, value } of [...child.attributes]) {
        if (!ATTRIBUTES[tag]?.includes(name)) out.push(`${tag} ${name}=${value}`);
        if (name === "href" && !/^https?:\/\/[^@/?#]+(?:\/|$)/.test(value)) out.push(`href ${value}`);
        if (name === "src" && !value.startsWith(PICTURE)) out.push(`src ${value}`);
      }
      const node = drawn.filter((d) => typeof d !== "string")[n];
      walk(child, (typeof node === "object" && node.children) || [], depth + 1);
    });
  };
  walk(holder, nodes, 0);
  return out;
}
// What's drawn of `html`, once nothing's wrong with it.
const show = (html: string, base = STORY) => {
  const { nodes } = readArticle(html, base);
  expect(wrongs(nodes), html.slice(0, 300)).toEqual([]);
  // Less what ArticleBody adds of its own, which has a test below.
  return draw(nodes)
    .replaceAll(`${PLACE}<table>`, "<table>")
    .replaceAll("</table></div>", "</table>")
    .replaceAll(LARGER, "")
    .replaceAll("</span>", "")
    .replaceAll(' data-guess="true"', "")
    .replaceAll(' data-alone="true"', "");
};
const PLACE = '<div data-wide="">';
const LARGER = '<span data-larger="" class="relative">';
const LINK = 'target="_blank" rel="noreferrer"';

describe("a story's text", () => {
  it("keeps what an article is made of, and its words where the rest is dropped", () => {
    const html = `
      <article class="post" id="x"><h1>On top</h1>
        <div class="intro"><p class="lead" style="color:red" onclick="x()">Some <b>bold</b>, <i>slanted</i> and <u>plain</u> words, <a class="l" href="../b?c=1&amp;d=2" title="More" ping="https://t.example">a link</a>.</p></div>
        <ul><li>One</li><li>Two <code>x &lt; y</code></li></ul><ol start="3"><li><p>Three</p></li></ol>
        <blockquote cite="https://q.example">Said <cite>someone</cite></blockquote>
        <pre class="code"><code>if (a) {
  b();
}</code></pre>
        <h5>Small</h5><hr>
        <figure><img src="/i/a.jpg" alt="A cat" width="640" height="480" onerror="x()"><figcaption>A <em>cat</em></figcaption></figure>
      </article>`;
    expect(show(html)).toBe(
      "<h2>On top</h2>" +
        `<p>Some <strong>bold</strong>, <em>slanted</em> and plain words, <a href="https://news.example/b?c=1&amp;d=2" title="More" ${LINK}>a link</a>.</p>` +
        "<ul><li>One</li><li>Two <code>x &lt; y</code></li></ul><ol><li><p>Three</p></li></ol>" +
        "<blockquote><p>Said <em>someone</em></p></blockquote>" +
        "<pre><code>if (a) {\n  b();\n}</code></pre>" +
        "<h4>Small</h4><hr/>" +
        `<figure aria-label="A cat"><img src="${PICTURE}https://news.example/i/a.jpg" alt="A cat" width="640" height="480" loading="lazy" decoding="async"/><figcaption>A <em>cat</em></figcaption></figure>`
    );
  });

  it("puts words with no paragraph in one, and ends it where a page did", () => {
    expect(show("One<br>line<br><br>Two <b>bold<br/><br/>Three</b>")).toBe("<p>One<br/>line</p><p>Two <strong>bold</strong></p><p><strong>Three</strong></p>");
    expect(show("a<div>b<div>c</div>d</div>e")).toBe("<p>a</p><p>b</p><p>c</p><p>d</p><p>e</p>");
    expect(show("<div>\n <p>a</p>\n <br> <p>b</p> </div>")).toBe("<p>a</p><p>b</p>");
    expect(show("a <b> b</b> c")).toBe("<p>a <strong> b</strong> c</p>");
    expect(show("<b>a</b> <i>b</i><i> </i>c")).toBe("<p><strong>a</strong> <em>b</em> c</p>");
    expect(show("<dl><dt>Term</dt><dd>What it is</dd></dl>")).toBe("<p><strong>Term</strong></p><p>What it is</p>");
    expect(show("")).toBe("");
    expect(show(" <p> </p><p><b></b></p><div><br></div>")).toBe("");
  });

  it("carries a link or bold into the blocks inside it, and never a link in a link", () => {
    expect(show('<a href="/a"><h3>Title</h3><p>Words</p></a>')).toBe(`<h3><a href="https://news.example/a" ${LINK}>Title</a></h3><p><a href="https://news.example/a" ${LINK}>Words</a></p>`);
    expect(show("<b><p>a<b>b</b></p><ul><li>c</ul></b>")).toBe("<p><strong>ab</strong></p><ul><li><strong>c</strong></li></ul>");
    expect(show('<a href="/a">a<a href="/b">b</a></a>')).toBe(`<p><a href="https://news.example/a" ${LINK}>a</a><a href="https://news.example/b" ${LINK}>b</a></p>`);
  });

  it("gives a list and a table the parts HTML has them made of", () => {
    expect(show("<ul>a<li>b<ul><li>c</ul></li><ul><li>d</ul></ul>")).toBe("<ul><li>a</li><li>b<ul><li>c</li></ul><ul><li>d</li></ul></li></ul>");
    expect(show("<li>a</li><li>b</li>")).toBe("<p>a</p><p>b</p>");
    expect(show('<table class="t"><caption>T</caption><tr><th scope="col">A<th>B<tr><td colspan="2" rowspan="1">c<tr><td><td>d</table>')).toBe(
      '<table><caption>T</caption><tbody><tr><th scope="col">A</th><th scope="col">B</th></tr><tr><td colSpan="2">c</td></tr><tr><td></td><td>d</td></tr></tbody></table>'
    );
    expect(show("<table><thead><tr><th>A</thead><tbody><td>b</tbody></table>")).toBe('<table><thead><tr><th scope="col">A</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table>');
    expect(show("<tr><td>a</td><td>b</td></tr>")).toBe("<p>a</p><p>b</p>");
    expect(show('<table><td colspan="99999">a<td colspan="-1">b<td colspan="0">c</table>')).toBe("<table><tbody><tr><td>a</td><td>b</td><td>c</td></tr></tbody></table>");
    expect(show("<table><tr><td> </td></tr></table>")).toBe("");
  });

  it("keeps a block of code as it was written", () => {
    expect(show("<pre>\n  a\n\n  b &lt;c&gt;<br>  <b>d</b></pre>")).toBe("<pre>  a\n\n  b &lt;c&gt;\n  <strong>d</strong></pre>");
    expect(show("<pre>\n\n a</pre>")).toBe("<pre> a</pre>");
  });
});

// What a screen reader says of them (#1433).
describe("a table's headers and a picture's caption", () => {
  const cells = (html: string) => {
    const holder = document.createElement("div");
    holder.innerHTML = show(html);
    return [...holder.querySelectorAll("tr")].map((r) => [...r.children].map((c) => `${c.tagName.toLowerCase()}${c.getAttribute("scope") ? `/${c.getAttribute("scope")}` : ""} ${c.textContent}`.trim()));
  };
  it("are the cells of a table's head, and those its page made one", () => {
    expect(cells("<table><thead><tr><td></td><td>Weekdays</td></tr></thead><tr><th>Spring</th><td>7 AM</td></tr></table>")).toEqual([
      ["td", "th/col Weekdays"],
      ["th/row Spring", "td 7 AM"],
    ]);
  });

  it("are a first row it only set in bold, and never a title or a guess", () => {
    expect(cells("<table><tr><td><b>Season</b></td><td><p><strong>Hours</strong></p></td></tr><tr><td><b>Spring</b></td><td><b>7 AM</b></td></tr></table>")).toEqual([
      ["th/col Season", "th/col Hours"],
      ["td Spring", "td 7 AM"],
    ]);
    expect(cells('<table><tr><td colspan="2"><b>Opening hours</b></td></tr><tr><td>Spring</td><td>7 AM</td></tr></table>')).toEqual([["td Opening hours"], ["td Spring", "td 7 AM"]]);
    expect(cells("<table><tr><td>Season</td><td><b>Hours</b></td></tr></table>")).toEqual([["td Season", "td Hours"]]);
  });

  it("names a figure by its caption, and one with none by nothing", () => {
    expect(show('<figure><img src="a.jpg"><figcaption>The <i>old</i>\n bridge</figcaption></figure>')).toContain('<figure aria-label="The old bridge">');
    expect(show('<figure><img src="a.jpg"></figure>')).toMatch(/^<figure><img /);
  });
});

// On the story's page (#1430).
it("says in words that a picture couldn't be had, by its own when it has some", () => {
  const { container } = render(<ArticleBody nodes={ours([{ tag: "figure", children: [{ tag: "img", src: "a", alt: "A heron" }] }, { tag: "figure", children: [{ tag: "img", src: "b" }] }, { tag: "p", children: ["Well ", { tag: "img", src: "c", alt: "done" }] }])} />);
  for (const img of container.querySelectorAll("img")) fireEvent.error(img);
  expect(container.innerHTML).toBe('<figure><span data-lost="">A picture that couldn\u2019t be had: A heron</span></figure><figure><span data-lost="">A picture that couldn\u2019t be had</span></figure><p>Well done</p>');
});

// One that was done before the page listened, as the server's own HTML has it.
it("takes a picture with no width for lost only when it can't be drawn", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(0);
  const drawn = async (decode: () => Promise<void>) => {
    HTMLImageElement.prototype.decode = decode;
    const { container } = render(<ArticleBody nodes={ours([{ tag: "figure", children: [{ tag: "img", src: "a", alt: "A heron" }] }])} />);
    await act(async () => {});
    return container.querySelector("img")?.hasAttribute("data-guess") ?? container.textContent;
  };
  try {
    expect(await drawn(() => Promise.reject(new Error("broken")))).toBe("A picture that couldn\u2019t be had: A heron");
    // Not asked for yet: it still has its room.
    expect(await drawn(() => new Promise(() => {}))).toBe(true);
    // A drawing without a size of its own.
    expect(await drawn(() => Promise.resolve())).toBe(false);
  } finally {
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
    vi.restoreAllMocks();
  }
});

describe("the room a story's parts take", () => {
  const drawn = (html: string) => draw(readArticle(html, STORY).nodes);
  it("gives a table and code a place to scroll in, and one that's cut off a sign of it and the keyboard a way to it", () => {
    const html = "<table><tr><td>a</table><pre>b</pre>";
    expect(drawn(html)).toBe(`${PLACE}<table><tbody><tr><td>a</td></tr></tbody></table></div><pre>b</pre>`);
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    const { container } = render(<ArticleBody nodes={readArticle(html, STORY).nodes} />);
    const fades = () => [...container.querySelectorAll<HTMLElement>("[data-wide], pre")].map((el) => [el.tabIndex, el.getAttribute("aria-label"), el.style.maskImage.replace(/\s+/g, " ")]);
    const more = "linear-gradient(to right, black 0px, black calc(100% - 56px), transparent 100%)";
    expect(fades()).toEqual([[0, "Table", more], [0, null, more]]);
    // Written right to left, it starts at its right edge.
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ direction: "rtl" } as CSSStyleDeclaration);
    fireEvent.scroll(container.querySelector("[data-wide]")!);
    expect(fades()[0][2]).toBe("linear-gradient(to right, transparent 0px, black 56px, black 100%)");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("guesses at a picture's room only where it stands alone and its size isn't given", () => {
    const guesses = (html: string) => (drawn(html).match(/data-guess/g) ?? []).length;
    expect(guesses('<figure><img src="a.jpg"><figcaption>A cat</figcaption></figure>')).toBe(1);
    expect(guesses('<p><img src="a.jpg"></p>')).toBe(1);
    expect(guesses('<p><img src="a.jpg" width="640" height="480"></p>')).toBe(0);
    expect(guesses('<p>Well <img src="face.png"> done</p>')).toBe(0);
  });

  // A drawing in black on nothing was lost on a dark page's color.
  it("gives a picture that stands alone a ground, and not one among words", () => {
    const grounds = (html: string) => (drawn(html).match(/data-alone/g) ?? []).length;
    expect(grounds('<figure><img src="a.png" width="640" height="480"><figcaption>How it works</figcaption></figure>')).toBe(1);
    expect(grounds('<p>Well <img src="face.png"> done</p>')).toBe(0);
  });
});

describe("what a story can't carry in", () => {
  it("runs nothing", () => {
    for (const html of [
      "<script>alert(1)</script>",
      "<SCRIPT SRC=//evil.example/x.js></SCRIPT>",
      "<script/x>alert(1)</script/x>",
      "<scr<script>ipt>alert(1)</scr</script>ipt>",
      "<<script>alert(1)//<</script>",
      "<script>alert(1)",
      "<style>@import 'https://evil.example';</style>",
      "<style><img src='</style><img src=x onerror=alert(1)//'>",
      '<img src=x onerror="alert(1)">',
      '<img/src="https://a.example/a.png"/onerror=alert(1)>',
      '<img src="https://a.example/a.png"\nonload\n=\nalert(1)>',
      '<img """><script>alert(1)</script>">',
      "<img src=`x` onerror=alert(1)>",
      '<p onmouseover="alert(1)" onclick=alert(1) style="background:url(javascript:alert(1))">a</p>',
      '<a href="https://a.example/" onclick="alert(1)" onfocus=alert(1) autofocus tabindex=1 download ping="https://t.example">a</a>',
      "<body onload=alert(1)>a",
      "<svg onload=alert(1)><circle/></svg>",
      "<svg><script>alert(1)</script></svg>",
      "<svg><a xlink:href='javascript:alert(1)'><text>a</text></a></svg>",
      "<svg><style><img src=x onerror=alert(1)></style></svg>",
      "<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>",
      "<svg><animate attributeName=href values=javascript:alert(1) /></svg>",
      "<svg></p><style><a id='</style><img src=1 onerror=alert(1)>'>",
      "<math><mtext><table><mglyph><style><!--</style><img title='--&gt;&lt;img src=1 onerror=alert(1)&gt;'>",
      "<math href='javascript:alert(1)'>a</math>",
      "<math><annotation-xml encoding='text/html'><img src=x onerror=alert(1)></annotation-xml></math>",
      "<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>",
      "<noscript><p title='</noscript><img src=x onerror=alert(1)>'>",
      "<template><img src=x onerror=alert(1)></template>",
      "<textarea><img src=x onerror=alert(1)></textarea>",
      "<title><img src=x onerror=alert(1)></title>",
      "<xmp><img src=x onerror=alert(1)></xmp>",
      "<noembed><img src=x onerror=alert(1)></noembed>",
      "<iframe srcdoc='<script>alert(1)</script>'></iframe>",
      "<iframe src='javascript:alert(1)'></iframe>",
      "<object data='javascript:alert(1)'></object><embed src='data:text/html,<script>alert(1)</script>'>",
      "<!--><img src=x onerror=alert(1)>-->",
      "<!-- --!><img src=x onerror=alert(1)> -->",
      "<!--[if gte IE 4]><script>alert(1)</script><![endif]-->",
      "<![CDATA[<script>alert(1)</script>]]>",
      "<?xml version='1.0'?><?php alert(1) ?><!DOCTYPE x [<!ENTITY x SYSTEM 'file:///etc/passwd'>]>&x;",
      "<x:script xmlns:x='http://www.w3.org/1999/xhtml'>alert(1)</x:script>",
      "<base href='https://evil.example/'><meta http-equiv=refresh content='0;url=javascript:alert(1)'><link rel=stylesheet href='//evil.example'>",
      "<form action='https://evil.example'><form><input name=password type=password><button formaction='javascript:alert(1)'>Sign in</button><select><option>a</select></form>",
      "<div id=main-content class=glass-card name=body contenteditable is=x-y slot=z part=q>a</div>",
      "<p dangerouslySetInnerHTML='{\"__html\":\"<script>\"}' __proto__=x constructor=y ref=z key=1 children=c>a</p>",
      "<constructor>a</constructor><toString>b</toString><__proto__>c</__proto__><hasOwnProperty/>",
      "\u0000<scr\u0000ipt>alert(1)</scr\u0000ipt>",
    ]) {
      const drawn = show(html);
      expect(drawn, html).not.toMatch(/<(?:script|style|svg|math|iframe|object|embed|form|input|button|meta|link|base|template)/i);
      expect(drawn.replace(/>[^<]*</g, "><"), html).not.toMatch(/\son\w+=|javascript:|evil\.example|t\.example/i);
    }
    // The words of a script aren't the story's.
    expect(show("<p>a</p><script>var a = '</p>';</script><p>b</p>")).toBe("<p>a</p><p>b</p>");
  });

  it("follows no address but http(s), whatever it's hidden behind", () => {
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " \u0001 javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)",
      "&#x6A&#x61&#x76&#x61&#x73&#x63&#x72&#x69&#x70&#x74&#x3A;alert(1)",
      "javascript&colon;alert(1)",
      "java&Tab;script&NewLine;:alert(1)",
      "&#0000106avascript:alert(1)",
      "view-source:javascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "data:text/html;base64,PHNjcmlwdD4=",
      "blob:https://news.example/a",
      "file:///etc/passwd",
      "intent://a#Intent;scheme=x;end",
      "mailto:a@b.example",
      "tel:123",
      "https://news.example@evil.example/",
      "https://user:pw@evil.example/",
      "http://",
      "https://[bad",
      "",
    ]) {
      expect(show(`<p><a href="${href.replaceAll('"', "&quot;")}">words</a></p>`), href).toBe(href === "" ? `<p>words</p>` : "<p>words</p>");
      expect(show(`<p>a<img src="${href.replaceAll('"', "&quot;")}"></p>`), href).toBe("<p>a</p>");
    }
    // The browser's own reading of the rest: against the story's address.
    const to = (href: string, base = STORY) => /href="([^"]*)"/.exec(show(`<a href="${href}">a</a>`, base))?.[1];
    expect(to("b.html")).toBe("https://news.example/2026/b.html");
    expect(to("//cdn.example/x")).toBe("https://cdn.example/x");
    expect(to("\\\\cdn.example\\x")).toBe("https://cdn.example/x");
    expect(to("?a=1#b")).toBe("https://news.example/2026/story.html?a=1#b");
    expect(to("#note-1")).toBe("https://news.example/2026/story.html#note-1");
    expect(to("https:evil", "http://news.example/")).toBe("https://evil/");
    // A story with no address has only whole links.
    expect(to("b.html", "")).toBeUndefined();
    expect(to("https://a.example/", "")).toBe("https://a.example/");
    expect(to(`https://a.example/${"a".repeat(3_000)}`)).toBeUndefined();
  });

  it("makes a video from a site of videos a link to it there", () => {
    const on = (src: string) => /href="([^"]*)"[^>]*>([^<]*)</.exec(show(`<iframe src="${src}"></iframe>`))?.slice(1);
    expect(on("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0")).toEqual(["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Watch the video on YouTube"]);
    // An unlisted one has no page without the second part.
    expect(on("//player.vimeo.com/video/76979871?h=8272103f6e&color=fff")).toEqual(["https://vimeo.com/76979871/8272103f6e", "Watch the video on Vimeo"]);
    for (const more of ["", "?h=", "?h=../../x"]) expect(on(`https://player.vimeo.com/video/76979871${more}`)?.[0]).toBe("https://vimeo.com/76979871");
    expect(on("https://www.dailymotion.com/embed/video/x7tgad0")).toEqual(["https://www.dailymotion.com/video/x7tgad0", "Watch the video on Dailymotion"]);
    // One that isn't a video's own player, or only says it's one, is the story's.
    for (const src of ["https://www.youtube.com/embed/videoseries?list=PL1", "https://www.youtube.com/embed/../redirect?q=x", "https://youtube.com.evil.example/embed/dQw4w9WgXcQ"]) expect(on(src)?.[0]).toBe(STORY);
    // Two of them are two links.
    expect(show('<iframe src="https://www.youtube.com/embed/aaaaaaaaaaa"></iframe><iframe src="https://www.youtube.com/embed/bbbbbbbbbbb"></iframe>').match(/<a /g)).toHaveLength(2);
  });

  it("makes a frame or a video a link to the story", () => {
    const line = (says: string) => `<p><a href="${STORY}" ${LINK}>${says}</a></p>`;
    expect(show('<p>a<iframe src="https://www.youtube.com/embed/x?autoplay=1" allowfullscreen></iframe>b</p>')).toBe(`<p>a</p>${line("Watch the video on news.example")}<p>b</p>`);
    expect(show('<video autoplay controls><source src="/v.mp4"><p>No video for you</p></video>')).toBe(line("Watch the video on news.example"));
    expect(show('<audio src="/a.mp3"></audio>')).toBe(line("Listen to it on news.example"));
    expect(show('<iframe src="https://maps.example/x">inside</iframe>')).toBe(line("See what\u2019s shown here on news.example"));
    // Said once for several in a row, and not of one nobody was to see.
    expect(show('<iframe src="//a.example"></iframe> <iframe src="//b.example"></iframe>')).toBe(line("See what\u2019s shown here on news.example"));
    for (const hidden of ['<iframe src="//t.example" width="1" height="1"></iframe>', '<iframe src="//t.example" style="display: none"></iframe>', "<iframe></iframe>", '<iframe src="about:blank"></iframe>']) expect(show(hidden)).toBe("");
    // Where there's no story to go to, nothing.
    expect(show('<video src="https://a.example/v.mp4"></video>', "")).toBe("");
    expect(show("<ul><iframe src='//a.example'></iframe></ul>")).toBe(`<ul><li>${line("See what\u2019s shown here on news.example")}</li></ul>`);
  });

  it("shows no counter's pixel, nothing its author hid, and an emoji as itself", () => {
    expect(show('<p>a<img src="/t.gif" width="1" height="1"><img src="/t.gif" height="0"></p>')).toBe("<p>a</p>");
    expect(show('<div style="color:red;DISPLAY : none">preheader</div><p hidden>b</p><p>c</p>')).toBe("<p>c</p>");
    expect(show('<p>Hi <img src="https://e.example/1f44b.png" alt="👋🏽" class="emoji"> there</p>')).toBe("<p>Hi 👋🏽 there</p>");
    expect(show('<p>Safe\u202e txet\u0007</p>')).toBe("<p>Safe txet</p>");
  });

  it("says no more of a picture than its words and its room", () => {
    const img = (attrs: string) => show(`<img ${attrs}>`);
    expect(img('src="/a.png" width="100%" height="1e3"')).toBe(`<p><img src="${PICTURE}https://news.example/a.png" alt="" loading="lazy" decoding="async"/></p>`);
    expect(img('src="/a.png" width="640px" height="99999999" alt="&quot;><script>" title="T"')).toBe(`<p><img src="${PICTURE}https://news.example/a.png" alt="&quot;&gt;&lt;script&gt;" title="T" width="640" loading="lazy" decoding="async"/></p>`);
    expect(img(`src="/a.png" alt="${"a".repeat(5_000)}"`)).toContain(`alt="${"a".repeat(500)}"`);
  });

  it("draws a picture from this server alone, and nothing it doesn't know", () => {
    const drawn = (node: object) => renderToStaticMarkup(<ArticleBody nodes={[node as ArticleNode]} />);
    for (const src of ["https://a.example/a.png", "//a.example/a.png", "/api/feed/picture/../../logout", "data:image/png;base64,AA", undefined]) expect(drawn({ tag: "img", src })).toBe("");
    expect(drawn({ tag: "script", children: ["alert(1)"] })).toBe("alert(1)");
    expect(drawn({ tag: "a", href: "javascript:alert(1)", children: ["a"] })).toBe("a");
    expect(drawn({ tag: "p", dangerouslySetInnerHTML: { __html: "<b>" }, onClick: "x", children: ["a"] })).toBe("<p>a</p>");
  });

  it("has no inner HTML anywhere on its way", () => {
    for (const file of ["components/reading/ArticleBody.tsx", "lib/article.ts"]) {
      const code = readFileSync(path.join(process.cwd(), file), "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/innerHTML|insertAdjacentHTML|createContextualFragment|document\.write/i);
    }
  });
});

describe("a story's size", () => {
  const count = (nodes: readonly ArticleNode[]): number => nodes.reduce((sum, n) => sum + (typeof n === "string" ? 0 : 1 + count(n.children ?? [])), 0);
  const chars = (nodes: readonly ArticleNode[]): number => nodes.reduce((sum, n) => sum + (typeof n === "string" ? n.length : chars(n.children ?? [])), 0);

  it("is cut at its caps, and says so", () => {
    const many = readArticle("<p>a</p>".repeat(MAX_ELEMENTS + 1), STORY);
    expect([count(many.nodes), many.cut]).toEqual([MAX_ELEMENTS, true]);
    expect(readArticle("<p>a</p>".repeat(MAX_ELEMENTS), STORY).cut).toBeUndefined();
    const long = readArticle(`<p>${"word ".repeat(MAX_CHARS)}</p>`, STORY);
    expect([chars(long.nodes), long.cut]).toEqual([MAX_CHARS, true]);
    const album = readArticle(Array.from({ length: MAX_PICTURES + 50 }, (_, n) => `<img src="/${n}.png">`).join(""), STORY);
    expect(JSON.stringify(album.nodes).match(/"img"/g)).toHaveLength(MAX_PICTURES);
    expect(album.cut).toBe(true);
  });

  it("is only so deep, with its words still there", () => {
    for (const open of ["<blockquote>", "<ul><li>", "<table><tr><td>", "<figure><figcaption>", "<b><i><s><q><sub><sup><code>", "<table><td><ul><li><blockquote>", "<div><p><b>", "<ul>", "<table>"]) {
      const { nodes } = readArticle(`${open.repeat(30)}words`, STORY);
      expect(wrongs(nodes), open).toEqual([]);
      expect(draw(nodes), open).toContain("words");
    }
  });

  it("takes no time to read, whatever it is", () => {
    const size = 500_000;
    for (const piece of ["<b>", "<b></i>", "<p>", "<div>", "</p>", "<a href=x>", "<table>", "<td>", "<ul><li>", "<", "&lt;", "&#60", "&", "<!--", "<![CDATA[", "<svg>", "<br>", " ", "\n", "<img src=a>", "<x y=", '<x y="', "<iframe src=a>", "<p hidden>", `<img srcset="${"a 1w, ".repeat(50)}">`, "<b style='display:  '>"]) {
      const start = performance.now();
      const { nodes } = readArticle(piece.repeat(Math.ceil(size / piece.length)), STORY);
      expect(performance.now() - start, piece).toBeLessThan(1_500);
      expect(count(nodes), piece).toBeLessThanOrEqual(MAX_ELEMENTS);
    }
    const start = performance.now();
    readArticle(`<img srcset="${"a".repeat(size)}"><p style="${"display ".repeat(size / 8)}" title="${" ".repeat(size)}">a</p>`, STORY);
    readPlainText("\n \n".repeat(size));
    expect(performance.now() - start).toBeLessThan(1_500);
  });
});

describe("any soup of tags", () => {
  // The same soups each time, from a small generator of its own.
  const dice = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const NAMES = [...TAGS, "div", "span", "h1", "h6", "b", "i", "dl", "dt", "dd", "center", "form", "noscript", "picture", "u", "font", "section", "svg", "button", "iframe", "script", "style", "video", "head", "body", "html"];
  // Those whose words go with them.
  const GONE = ["svg", "button", "iframe", "script", "style", "video"];
  it("comes out as one the browser reads the same way, with nothing else in it and no word lost", () => {
    for (let seed = 1; seed <= 1_500; seed++) {
      const roll = dice(seed * 7_919);
      const pick = <T,>(of: readonly T[]) => of[Math.floor(roll() * of.length)];
      // Half of them with nothing in them that takes words with it.
      const names = seed % 2 ? NAMES : NAMES.filter((n) => !GONE.includes(n));
      let html = "";
      for (let n = 0; n < 5 + roll() * 40; n++) {
        const name = pick(names);
        html += roll() < 0.35 ? `</${name}>` : roll() < 0.3 ? pick([`word${n} `, " ", "\n", "a &amp; b", "\u00a0", "x"]) : `<${name}${pick(["", "", seed % 2 ? " hidden" : "", ' href="/a"', ' src="/b.png"', ' src="//c.example/d" width=9', " onclick=x()", " colspan=2", "/"])}>`;
      }
      const { nodes, cut } = readArticle(html, STORY);
      expect(cut).toBeUndefined();
      expect(wrongs(nodes), html).toEqual([]);
      if (names !== NAMES) expect(draw(nodes).match(/word\d+/g) ?? [], html).toEqual(html.match(/word\d+/g) ?? []);
    }
  });
});

describe("a story carried as plain text", () => {
  it("has its paragraphs and its lines, and no markup", () => {
    const { nodes } = readPlainText("One <b>not bold</b>\nsecond line\r\n\r\nTwo &amp; three\n\n\n  Four");
    expect(wrongs(nodes)).toEqual([]);
    expect(draw(nodes)).toBe("<p>One &lt;b&gt;not bold&lt;/b&gt;<br/>second line </p><p>Two &amp;amp; three</p><p>Four</p>");
    expect(readPlainText("").nodes).toEqual([]);
    expect(readPlainText("a\n\n".repeat(MAX_ELEMENTS + 1)).cut).toBe(true);
  });
});
