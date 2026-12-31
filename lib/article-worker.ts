import { parentPort, workerData } from "node:worker_threads";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

// The readable part of a page someone else wrote (#1435), found in a thread of
// its own that lib/article-page.ts starts for the one page and stops when it
// takes too long: a page can be made to take any amount of time or memory.
// Nothing in the page is run (linkedom has no scripts), and what's found is
// still outside HTML, which goes through lib/article.ts like any other.
//
// In three steps:
// 1. what the page's own markup says isn't its article's words is taken out
//    (tidy): menus, hidden words, bylines, times, a picture's credit;
// 2. Readability picks the article. It drops paragraphs from the middle of
//    some, so its pick is held against the paragraphs of the page's own
//    <article> or <main>, which are taken instead where it left any out;
// 3. what's still missing by then is said (`partial`), paragraphs or not, and a
//    page that's mostly links is no article.
//
// This file is run by Node as it is, in the tests, so it imports packages
// alone.

export type PageGiven = { html: string; url: string };
export type PageFound =
  | { html: string; cut: boolean; partial: boolean; base: string; lang: string; dir: string }
  | { none: "paywalled" | "scripts" | "unreadable" };

// What's found, at most; an article is a tenth of it. And at least: a page
// with less in it than this has no article, or shows only its first lines.
const MAX_FOUND = 500_000;
const MIN_WORDS = 400;
// How much of an article may be links around its own site, where the page says
// that it's one: a list of the year's stories is.
const MOSTLY = 0.8;
// The share of its paragraphs an article may be without before it says so.
const MISSED = 0.1;
// How many short lines may go from between them, for being beside the article,
// before it does: a line or two is a box of the page's.
const MAX_TAKEN = 2;
// The same for a page that doesn't say which part of it is the article, where
// some of what's missing was never in it.
const MISSED_UNSURE = 0.35;

// A page that says its article isn't free to read, as search engines ask it
// to (schema.org), or that it's for subscribers. What it shows is then a
// taste, or the whole under a cover, and neither is ours to pass on.
const NOT_FREE = /["']?isAccessibleForFree["']?\s{0,20}(?::|=|["'\s]{1,5}content\s{0,5}=)\s{0,20}["']?false\b/i;
const LOCKED = /article:content_tier["']\s{1,20}content\s{0,5}=\s{0,5}["']locked/i;

// A page with nothing in it but a word to turn JavaScript on, in any language:
// a site's check of who asks, or one that a script fills.
const WANTS_SCRIPTS = /(?:enabl|turn|activ|aktiv|allow|requir|need|habilit|attiv|ein(?:schalten|geschaltet)|inschakel)\S{0,12}[^.!?]{0,80}\b(?:java\s?script|js)\b|\b(?:java\s?script|js)\b[^.!?]{0,80}(?:enabl|disabl|turned|activ|aktiv|requir|need|habilit|attiv|deaktiv|ingeschakeld)/i;
const FEW = 1_500;

// --- Reading the tree ---

const words = (el: Element | null | undefined): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
// How much a text says: its letters, and a letter that's a word for more.
const size = (text: string): number => text.length + 2 * (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0);
// A sentence, and not a label or a button's words.
const PROSE = 40;
// And what's more than a box beside an article has to say, as a rule.
const MUCH = 400;
const same = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const all = (from: Element | Document, selector: string): Element[] => [...from.querySelectorAll(selector)];
// What an element is named. The tags a story was given may be among them
// ("tag-newsletter"), and say what it's about, not what the element is.
const classOf = (el: Element): string => (el.getAttribute("class") ?? "").replace(/(^|\s)(?:tag|category|topic)-\S+/gi, "$1");
const named = (el: Element): string => [classOf(el), ...["id", "data-component", "data-testid", "data-block", "data-type", "data-behavior"].map((name) => el.getAttribute(name) ?? "")].join(" ");

const BLOCK = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION CENTER DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TBODY TD TFOOT TH THEAD TR UL".split(" ")
);
const isBlock = (el: Element): boolean => BLOCK.has(el.tagName);
const HEADINGS = "h1,h2,h3,h4,h5,h6";
const SHOWS = "img,picture,video,audio,figure,table,pre,blockquote,math,svg image";
const holdsBlocks = (el: Element): boolean => [...el.children].some((c) => isBlock(c) || holdsBlocks(c));

// Whether it's words on buttons, or most of it is: a row of them says nothing.
const PRESSED = "button,[role=button]";
const isPressed = (el: Element): boolean => el.closest(PRESSED) !== null || all(el, PRESSED).reduce((n, one) => n + words(one).length, 0) > words(el).length / 2;

// How many of an element's letters are in links.
const linked = (el: Element): number => all(el, "a").reduce((n, a) => n + words(a).length, 0);

// The pieces of text in an element, in order: each block with no block in it,
// and what stands loose between blocks.
type Piece = { el: Element; text: string; links: number };
function pieces(from: Element): Piece[] {
  const out: Piece[] = [];
  const visit = (el: Element) => {
    if (!holdsBlocks(el)) {
      const text = words(el);
      if (text) out.push({ el, text, links: el.closest("a") ? text.length : linked(el) });
      return;
    }
    let [loose, links] = ["", 0];
    for (const node of el.childNodes) {
      if (node.nodeType === 3) loose += node.textContent ?? "";
      else if (node.nodeType === 1) {
        const child = node as Element;
        if (isBlock(child) || holdsBlocks(child)) visit(child);
        else {
          loose += child.textContent ?? "";
          links += child.tagName === "A" ? words(child).length : linked(child);
        }
      }
    }
    const text = loose.replace(/\s+/g, " ").trim();
    if (text) out.push({ el, text, links: el.closest("a") ? text.length : links });
  };
  visit(from);
  return out;
}
const isProse = (p: Piece): boolean => size(p.text) >= PROSE && p.links < p.text.length / 2 && !/^(?:H[1-6]|FIGCAPTION)$/.test(p.el.tagName) && !p.el.closest("figure");
// A line that ends as a sentence does. A byline, a date or a label doesn't.
const isSentence = (text: string): boolean => /[.!?:;\u2026\u3002\uff01\uff1f\uff1a]["'\u2019\u201d\u00bb)\]]*$/.test(text) && !/\b[ap]\.m\.$/i.test(text) && /\s|[\u3040-\u9fff]/.test(text);
const ROW = "li,td,th,dt,dd";
const proseIn = (from: Element): Piece[] => pieces(from).filter(isProse);
const total = (list: readonly Piece[]): number => list.reduce((n, p) => n + size(p.text), 0);

// The largest thing around `el` that says no more than `most` and shows
// nothing: the line or the box it's in, and not the article's own words. It
// stops at a list or a row of one, and at a heading or a sentence, unless
// `over` says those go too.
function around(el: Element, most: number, over = false): Element {
  let box = el;
  for (let up = el.parentElement; up && !/^(?:BODY|MAIN|ARTICLE|FIGURE|TD|HTML)$/.test(up.tagName); up = up.parentElement) {
    if (size(words(up)) > most || up.querySelector(SHOWS)) break;
    if (!over && (box.matches(ROW) || up.matches(HEADINGS) || up.querySelector(`${HEADINGS},ul,ol,dl`) || pieces(up).some((p) => isSentence(p.text)))) break;
    box = up;
  }
  return box;
}

const sentences = (el: Element): string[] => pieces(el).filter((p) => isProse(p) || (isSentence(p.text) && p.links < p.text.length / 2)).map((p) => p.text);

// What readers wrote under an article, or are asked to. A box that's only named
// "comments" may be a part of an article about them: that goes on after it, or
// has that for its heading and nothing to write one with.
function dropComments(document: Document): void {
  const prose = document.body ? proseIn(document.body) : [];
  const order = new Map(all(document, "*").map((el, n) => [el, n]));
  const isLast = (el: Element): boolean => {
    if (same(words(el.querySelector(HEADINGS))) === "comments" && !el.querySelector("form,button,time")) return false;
    const holder = el.closest("article,main") ?? document.body;
    return total(prose.filter((p) => holder.contains(p.el) && !el.contains(p.el) && (order.get(p.el) ?? 0) > (order.get(el) ?? 0))) < MIN_WORDS / 2;
  };
  const names = (el: Element): string => `${classOf(el)} ${el.id}`;
  const theirs = all(document, "[class],[id]").filter((el) => COMMENTS.test(names(el)) || (JUST_COMMENTS.test(names(el)) && isBlock(el) && !el.matches(HEADINGS) && isLast(el)));
  if (theirs.length > 0 && total(prose.filter((p) => !theirs.some((one) => one.contains(p.el)))) >= MIN_WORDS) for (const el of theirs) el.remove();
}

// Whether a box has one of these names and little to say. A post that's
// quoted from elsewhere is the article's, whatever it's in. A heading's id is
// its own words, as a rule ("related-work").
const isBeside = (el: Element, names: RegExp): boolean => names.test(`${classOf(el)} ${el.matches(HEADINGS) ? "" : el.id}`) && !el.querySelector("blockquote") && total(proseIn(el)) < MUCH;

// How many of an element's two sides other words run on from, in its line.
function runsOn(el: Element): number {
  const on = (side: "previousSibling" | "nextSibling"): boolean => {
    let node = el[side];
    while (node && node.nodeType !== 1 && !node.textContent?.trim()) node = node[side];
    return node !== null && (node.nodeType === 3 || (node.nodeType === 1 && !isBlock(node as Element) && words(node as Element) !== ""));
  };
  return isBlock(el) ? 0 : Number(on("previousSibling")) + Number(on("nextSibling"));
}

// The line `el` is all or most of, or null where other words run on from it.
function lineOf(el: Element, most: number): Element | null {
  const box = around(el, most);
  return runsOn(box) > 0 ? null : box;
}

// Whether something stands between the first and the last paragraph in `from`,
// where a line is more likely the article's own than not. A long byline isn't
// a paragraph, nor is one in a box beside the article or under a heading for
// what else to read, unless `besideToo`: the last word may be a note.
function middleOf(from: Element | null | undefined, besideToo = false): (el: Element) => boolean {
  const every = from ? proseIn(from).filter((p) => isSentence(p.text) || !(p.el.querySelector(`time,${AUTHOR}`) || p.el.closest(BYLINE))) : [];
  const own = from && !besideToo ? every.filter((p) => !hasAbove(p.el, from, (box) => box.matches("aside,footer,form") || PLAINLY_BESIDE.test(named(box))) && !saysMore(headingOver(p.el))) : [];
  const list = own.length > 0 ? own : every;
  // A player over the first of them has a byline under it.
  const [first, last] = [(list.find((p) => !p.text.startsWith("\u27e6")) ?? list[0])?.el, list.at(-1)?.el];
  if (!from || !first || !last) return () => false;
  const order = new Map(all(from, "*").map((el, n) => [el, n]));
  const [start, end] = [order.get(first) ?? 0, order.get(last) ?? 0];
  return (el) => {
    const at = order.get(el);
    return at !== undefined && ((at >= start && at <= end) || el.contains(first) || last.contains(el));
  };
}

// --- 1. What isn't the article's words ---

// What the markup itself says a browser doesn't show, or only reads aloud.
const HIDDEN = '[hidden],[popover],[style*="display:none"],[style*="display: none"],[style*="visibility:hidden"],[style*="visibility: hidden"]';
const UNSEEN = `${HIDDEN},[aria-hidden="true"]`;
const READ_ALOUD = /(?:^|[\s_-])(?:visually-?hidden|sr-?only|screen-?reader(?:-?(?:text|only))?|assistive-text|a11y-hidden|offscreen)(?:$|[\s_-])/i;
const NOT_WORDS =
  "link,meta,nav,menu,dialog,select,textarea,input,label,datalist,progress," +
  ["navigation", "banner", "contentinfo", "search", "menu", "menubar", "toolbar", "tablist", "dialog", "alertdialog", "alert", "status"].map((role) => `[role="${role}"]`).join(",");
// Names of what's beside an article. The first few are plain enough; one of
// the rest may be the article's own subject ("related-work").
const PLAINLY_BESIDE = /(?:^|[\s_-])(?:disqus|newsletter|cookie|consent|breadcrumbs?|share|sharing|promo|sponsored|ads?|advert(?:isement)?|read(?:ing)?-?time)(?:$|[\s_-])/i;
const BESIDE = new RegExp(`${PLAINLY_BESIDE.source}|(?:^|[\\s_-])(?:comments?|respond|social|related|recirc)(?:$|[\\s_-])`, "i");
// What readers wrote under it.
const COMMENTS = /(?:^|[\s_-])comments?[-_]?(?:box|list|section|area|thread)(?:$|[\s_-])/i;
const JUST_COMMENTS = /(?:^|\s)comments(?:$|\s)/i;
const PLAYER = /(?:video|media|audio|movie)[-_ ]?(?:js[-_ ]?)?player|(?:video|audio)[-_ ]?(?:embed|block)|player[-_ ]?(?:container|wrapper|embed|placeholder)|jw-?player|brightcove|video-js/i;
// What a button to play one is called, by its name or in words.
const PLAY_NAME = /(?:^|[\s_-])play[-_]?(?:button|btn|icon)(?:$|[\s_-])/i;
const PLAY_WORDS = /^(?:play|watch|(?:video )?abspielen|lire la|reproducir|riproduci|afspelen)\b/i;
const A_VIDEO = /^(?:https?:)?\/\/(?:(?:www\.|m\.)?youtube(?:-nocookie)?\.com\/(?:watch\?|embed\/|shorts\/)|youtu\.be\/|(?:www\.|player\.)?vimeo\.com\/(?:video\/)?\d)/i;
const VIDEO_IDS = ["data-video", "data-video-id", "data-videoid"];
// What a script puts something in the place of itself with, and the names of
// an empty box that one fills: code, a chart, a quiz.
const FILLS = /\/\/(?:gist\.github\.com|datawrapper\.dwcdn\.net|e\.infogram\.com)\/\w/i;
const FILLED = /(?:^|[\s_-])(?:embed(?:ded)?|flourish|infogram|datawrapper|interactive|quiz|poll|chart|graphic)(?:$|[\s_-])/i;
// A frame with nothing in it but a button to like or to follow.
const LIKES = /\/\/(?:www\.)?facebook\.com\/plugins\/(?:like|share|follow|page)|\/\/platform\.(?:twitter|x)\.com\/widgets\/(?:tweet|follow)_button/i;
// Where another site's player or post would be, once a reader lets it be.
const ASKS = /(?:^|[\s_-])(?:opt-?in|(?:embed|media|video|content)[-_]?consent|consent[-_]?(?:embed|placeholder|overlay))(?:$|[\s_-])/i;
const AUTHOR = '[rel~="author"],[itemprop~="author"]';
const BYLINE = '[class*="byline" i],[id*="byline" i],[class*="dateline" i],[data-component*="byline" i],[data-testid*="byline" i],[data-block*="byline" i]';
const AGO = /\b(?:\d{1,3}|an?|a few)\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?|years?)\s+ago\b|\bjust now\b/i;

// A place kept for what plays something, as words so that Readability takes it
// for a paragraph, and what it was, for lib/article.ts to make a line of.
const mark = (n: number): string => `\u27e6 what plays here is number ${n} of those on this page \u27e7`;
const MARKED = /<p[^>]{0,200}>\s{0,20}\u27e6 what plays here is number (\d{1,4}) of those on this page \u27e7\s{0,20}<\/p>/g;

// Formulas and other drawings in an <object> as pictures, which is what they
// are, and a formula left to a script as its words between \\( and \\):
// lib/article.ts tells a formula by those, or by its element.
const MATH_CLASS = /(?:^|[\s_-])(?:math|latex|tex|equation|formula|katex|mathjax)(?:$|[\s_-])/i;
function plainDrawings(document: Document): void {
  for (const el of all(document, 'script[type^="math/tex"]')) {
    const tex = el.textContent?.trim();
    if (tex) el.replaceWith(document.createTextNode(` \\(${tex}\\) `));
  }
  for (const el of all(document, "object")) {
    const [type, src] = [el.getAttribute("type") ?? "", el.getAttribute("data") ?? ""];
    if (!src || !(/^\s*image\//i.test(type) || IS_PICTURE.test(src))) continue;
    const says = words(el) || (el.getAttribute("aria-label") ?? el.getAttribute("title") ?? "");
    const isMath = says !== "" && (MATH_CLASS.test(named(el)) || (runsOn(el) > 0 && /\.svg(?:[?#]|$)|svg/i.test(type + src)));
    const img = document.createElement("img");
    img.setAttribute("src", src);
    img.setAttribute("alt", isMath && !/^\\[([]/.test(says) ? `\\(${says}\\)` : says);
    for (const name of ["width", "height"]) if (el.hasAttribute(name)) img.setAttribute(name, el.getAttribute(name)!);
    el.replaceWith(img);
  }
}

// A picture whose address a script puts in its place once it's scrolled to:
// where the page keeps it until then.
const LAZY = ["data-srcset", "data-lazy-srcset", "data-src", "data-lazy-src", "data-original"];
function plainPictures(document: Document): void {
  for (const img of all(document, "img")) {
    const src = img.getAttribute("src")?.trim() ?? "";
    if ((src && !src.startsWith("data:")) || img.getAttribute("srcset")?.trim()) continue;
    const name = LAZY.find((one) => img.getAttribute(one)?.trim());
    const picture = name ? null : img.closest("picture");
    const [found] = (picture ? all(picture, "source") : []).map((one) => one.getAttribute("srcset")?.trim() || one.getAttribute("data-srcset")?.trim() || "").filter(Boolean);
    if (name) img.setAttribute(name.endsWith("srcset") ? "srcset" : "src", img.getAttribute(name)!);
    else if (found) img.setAttribute("srcset", found);
  }
}

// How such a line begins, as `same` has it.
const PLAYS = "whatplayshereisnumber";

function markPlayers(document: Document, url: string): string[] {
  const players: string[] = [];
  const put = (el: Element, html: string) => {
    const p = document.createElement("p");
    p.textContent = mark(players.push(html) - 1);
    el.replaceWith(p);
  };
  const quoted = (address: string) => address.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const frame = (src: string) => `<iframe src="${quoted(src)}"></iframe>`;
  for (const el of all(document, "*").filter((one) => ASKS.test(`${one.tagName} ${named(one)}`))) {
    if (!el.isConnected || !el.querySelector("button") || size(words(el)) > 1_000) continue;
    const asked = all(el, "[src]").find((one) => one.tagName.endsWith("IFRAME"));
    put(el, frame(asked?.getAttribute("src") ?? url));
  }
  // A picture that's a link to a video is that video.
  for (const link of all(document, "a[href]")) {
    const to = link.getAttribute("href") ?? "";
    if (A_VIDEO.test(to) && link.querySelector("img,picture,[style*='background']") && size(words(link)) <= 200 && !link.closest("nav,li,header,footer")) put(link, frame(to));
  }
  // A player that's only a number and a picture until it's pressed.
  for (const el of all(document, "lite-youtube,lite-vimeo,amp-youtube,amp-vimeo")) {
    const tag = el.tagName.toLowerCase();
    put(el, `<${tag} videoid="${quoted(el.getAttribute("videoid") ?? el.getAttribute("data-videoid") ?? "")}"></${tag}>`);
  }
  for (const el of all(document, 'div[id^="youtube-"]')) {
    const id = /^youtube-([\w-]{11})$/.exec(el.id)?.[1];
    if (id && words(el) === "") put(el, `<lite-youtube videoid="${id}"></lite-youtube>`);
  }
  for (const el of all(document, "figure,div")) {
    if (!el.isConnected || !VIDEO_IDS.some((name) => el.getAttribute(name)?.trim()) || !el.querySelector("img,picture") || el.querySelector("li,h2,h3,video,iframe") || size(words(el)) > 400) continue;
    // What it's of is said under it. How long it is, on its own, says nothing.
    const caption = el.querySelector("figcaption");
    const kept = caption && !/^(?:\d{1,2}:){1,2}\d{2}$/.test(words(caption)) ? [caption] : [];
    const place = document.createElement("div");
    el.replaceChildren(place, ...kept);
    put(place, "<video></video>");
  }
  // A chart that's drawn in the page, and no picture to fetch: it has words in
  // it, where an icon has none. Outside a figure it's between the paragraphs.
  const drawn = all(document, "svg,canvas").filter((el) => el.tagName === "CANVAS" || (all(el, "text").length > 2 && runsOn(el) === 0));
  const inMiddle = drawn.length > 0 ? middleOf(containerOf(document)?.el ?? document.body, true) : () => false;
  const charts = drawn.filter((el) => (el.closest("figure") ? !el.closest("figure")?.querySelector("img,picture,table,video,iframe,pre") : inMiddle(el)));
  for (const el of charts) if (el.isConnected) put(el, frame(url));
  // Only for a browser without scripts: a picture or a video that one puts there.
  for (const el of all(document, "noscript")) if (!el.querySelector("img,video")) el.remove();
  // A page's own player is some empty boxes for a script to fill.
  for (const el of all(document, "[class],[id],[data-component],[data-testid],[data-block],[data-type]")) {
    if (!el.isConnected || !isBlock(el) || !PLAYER.test(named(el)) || size(words(el)) > 200) continue;
    // One that's a picture to press until then may have its title in it.
    const isPoster = el.querySelector("img,picture") !== null && el.querySelector("button,[role=button]") !== null && !pieces(el).some((p) => isSentence(p.text));
    if (el.querySelector("p,li,h2,h3") && !isPoster) continue;
    put(el, /audio/i.test(named(el)) ? "<audio></audio>" : "<video></video>");
  }
  // Or a picture with a button that plays it, whatever they're called.
  const isPlay = (el: Element): boolean => PLAY_NAME.test(el.getAttribute("class") ?? "") || ["aria-label", "title"].some((name) => PLAY_WORDS.test(el.getAttribute(name)?.trim() ?? ""));
  for (const el of all(document, "[class],[aria-label],[title]")) {
    if (!el.isConnected || !isPlay(el) || el.closest("a,li,nav,header,footer") || el.querySelector("video,audio,iframe")) continue;
    let box: Element | null = el;
    while (box && !box.querySelector("img,picture") && !/^(?:BODY|MAIN|ARTICLE)$/.test(box.tagName)) box = box.parentElement;
    if (box && box.querySelector("img,picture") && all(box, "img").length === 1 && !box.querySelector("video,audio,iframe") && size(words(box)) <= 200 && !words(box.closest("figure") ?? box).includes("\u27e6") && !pieces(box).some((p) => isSentence(p.text))) put(box, "<video></video>");
  }
  for (const el of all(document, "video,audio,iframe,object,embed")) {
    if (!el.isConnected) continue;
    const tag = el.tagName.toLowerCase();
    // One that waits to be asked for keeps its address by, and one a script
    // makes has only its name.
    const kept = ["src", "data-src", "data", ...el.getAttributeNames().filter((name) => /^data-.*src$/.test(name))].map((name) => el.getAttribute(name) ?? "");
    const src = kept.find((one) => /^(?:https?:)?\/\//i.test(one.trim())) ?? (tag === "iframe" && el.getAttribute("title") && !el.getAttribute("src") ? url : "");
    if (tag === "video" || tag === "audio") put(el, `<${tag}></${tag}>`);
    // A counter's pixel, or an advert's frame, has no place kept.
    else if (/^(?:https?:)?\/\//i.test(src) && !LIKES.test(src) && !["width", "height"].some((d) => /^\s*[0-2](?:px)?\s*$/.test(el.getAttribute(d) ?? ""))) put(el, frame(src));
    else el.remove();
  }
  const isFilled = (el: Element): boolean => FILLED.test(named(el)) && !PLAINLY_BESIDE.test(named(el)) && words(el) === "" && !el.querySelector(SHOWS) && !el.closest(UNSEEN);
  const empty = all(document, "div,figure,section").filter(isFilled);
  const between = empty.length > 0 ? middleOf(containerOf(document)?.el ?? document.body, true) : () => false;
  for (const el of empty) if (el.isConnected && between(el)) put(el, frame(url));
  return players;
}

// The heading right over an element, with nothing between them.
function headingOver(el: Element): Element | null {
  let at: Element | null = el;
  while (at && !at.previousElementSibling) at = at.parentElement && !/^(?:ARTICLE|MAIN|BODY)$/.test(at.parentElement.tagName) ? at.parentElement : null;
  const before = at?.previousElementSibling;
  if (!before) return null;
  const heading = before.matches(HEADINGS) ? before : all(before, HEADINGS).at(-1);
  return heading && words(heading) === words(before) ? heading : null;
}

// The words of an element that are in no block inside it.
function dropWords(el: Element): void {
  for (const node of [...el.childNodes]) {
    if (node.nodeType === 3) node.remove();
    else if (node.nodeType === 1 && !isBlock(node as Element) && !holdsBlocks(node as Element)) dropWords(node as Element);
  }
}

// A leftover line is a smaller fault than a lost sentence. So between the
// article's paragraphs a line goes only when it's nothing but a name or a
// time, and what goes from there with a button or a form is handed back, for
// `find` to tell whether it was more than a line or two.
function tidy(document: Document, titles: ReadonlySet<string>, article: Element | null): string[] {
  const taken: string[] = [];
  // A box to sign up in isn't the article's, wherever it stands.
  const signUps = new Set(all(document, "[class],[id]").filter((el) => PLAINLY_BESIDE.test(`${classOf(el)} ${el.id}`) && el.querySelector("form,input,textarea")));
  for (const el of all(document, NOT_WORDS)) {
    // One in a sentence is a word of it: "Press Save and wait".
    // The name of something to set goes with it, unless a sentence has it.
    let line: Element = el;
    while (!isBlock(line) && line.parentElement) line = line.parentElement;
    const isName = el.tagName === "LABEL" && (el.hasAttribute("for") || el.querySelector("input,select,textarea") !== null) && !isSentence(words(line));
    const isWord = !isName && (el.tagName === "LABEL" || (runsOn(el) > 0 && !el.matches("select,textarea,datalist")));
    if (isWord && !el.closest("form")) el.replaceWith(...el.childNodes);
    else el.remove();
  }
  // A class may begin with the name of the file it's in, which hides nothing
  // ("ScreenReaderOnly_linkHint__x1"). A link to another page is there to press.
  const isReadAloud = (el: Element): boolean => READ_ALOUD.test((el.getAttribute("class") ?? "").replace(/(^|\s)[A-Z][A-Za-z]*_(?=[A-Za-z]+__)/g, "$1"));
  for (const el of all(document, "[class]")) if (isReadAloud(el) && size(words(el)) < 200) el.remove();
  // A picture may be hidden until a script has it, and a formula's from who
  // hears it said. With paragraphs in it, it's a part of the page of its own.
  for (const el of all(document, UNSEEN)) {
    // Not said aloud, and seen.
    if (el.getAttribute("aria-hidden") === "true" && words(el).startsWith("\u27e6") && !el.matches(HIDDEN)) continue;
    const isFormula = el.tagName === "IMG" ? el.getAttribute("alt") : /\bkatex-html\b/.test(el.getAttribute("class") ?? "") && !el.parentElement?.querySelector("math");
    if (!isFormula && (!el.querySelector("img,picture") || proseIn(el).length > 0)) el.remove();
  }
  // The page's own ends, and not an article's or a quote's.
  for (const el of all(document, "header,footer")) if (!el.closest("article,main,blockquote,figure")) el.remove();
  const inMiddle = middleOf(article ?? document.body);
  for (const el of all(document.body ?? document, "[class],[id]")) {
    if (!el.isConnected || !isBeside(el, PLAINLY_BESIDE) || el.querySelector("article") || (article !== null && el.contains(article))) continue;
    if (inMiddle(el) && !signUps.has(el)) taken.push(...sentences(el));
    el.remove();
  }

  // Something to press, and the box it's in where that has no more to say.
  for (const el of all(document, "button,form,[role=button]")) {
    if (!el.isConnected) continue;
    // Some sites have the whole page in a form, or a picture in a button that
    // enlarges it, or a button in the middle of a sentence: what's in those
    // stays.
    if (total(proseIn(el)) >= MIN_WORDS / 2 || (el.closest("figure") && el.querySelector("img,picture")) || runsOn(el) === 2) {
      el.replaceWith(...el.childNodes);
      continue;
    }
    const isForm = el.tagName === "FORM";
    const box = around(el, 160, isForm);
    const middle = inMiddle(box);
    el.remove();
    if (box === el) continue;
    if (words(box) !== "") {
      if (box.closest(`p,${ROW},${HEADINGS}`) || (!isForm && all(box, "p").some((p) => words(p) !== ""))) continue;
      // Another button's words aren't a line's.
      if (middle) taken.push(...pieces(box).filter((p) => p.links === 0 && !p.el.closest("button,[role=button]")).map((p) => p.text));
    }
    box.remove();
  }

  // Who wrote it, and when: both are said over the story already.
  // A row or a heading may be a list's of years.
  const isRow = (line: Element): boolean => line.closest(`${ROW},${HEADINGS}`) !== null;
  const goes = (line: Element): boolean => !isSentence(words(line)) && (inMiddle(line) ? isBare(line) && !isRow(line) : isBare(line) || !isRow(line));
  for (const el of all(document, BYLINE)) {
    if (el.isConnected && !el.matches(ROW) && size(words(el)) <= 300 && !pieces(el).some((p) => isSentence(p.text))) el.remove();
  }
  for (const el of all(document, AUTHOR)) {
    const line = el.isConnected ? lineOf(el, 160) : null;
    if (line && goes(line)) line.remove();
  }
  const times = all(document, "time").filter((el) => el.isConnected);
  const lines = times.map((el) => lineOf(el, words(el).length + PROSE));
  // Several on their own between the paragraphs are a log's, and stay.
  const isLogged = lines.filter((line) => line && inMiddle(line) && goes(line)).length > 3;
  times.forEach((el, n) => {
    const line = lines[n];
    if (line && goes(line) && !(isLogged && inMiddle(line))) line.remove();
    else if (AGO.test(words(el))) onItsDay(el);
  });
  for (const el of all(document, "p,span,div,li")) {
    if (!el.isConnected || holdsBlocks(el) || size(words(el)) > 60 || !AGO.test(words(el)) || el.closest("a,blockquote")) continue;
    const line = lineOf(el, 60);
    if (line && goes(line)) line.remove();
  }

  // Whose picture it is, where a figure says it beside its caption.
  for (const figure of all(document, "figure")) {
    if (!figure.querySelector("img,picture") || !words(figure.querySelector("figcaption"))) continue;
    for (const { el, text } of pieces(figure)) if (size(text) <= 120 && !text.startsWith("\u27e6") && !el.closest("figcaption,blockquote,pre,table")) dropWords(el);
  }

  // Its title, which is over the story too.
  const opening = all(document, "h1,p").find((el) => el.tagName === "H1" || (size(words(el)) >= PROSE && !el.closest("figure,header")));
  if (opening?.tagName === "H1") opening.remove();
  for (const el of all(document, HEADINGS)) if (titles.has(same(words(el)))) el.remove();
  return taken;
}

// An element of the site's own making (<x-offer>), before the article's first
// paragraph or after its last: what a script does something with, and as often
// what it shows to nobody. A picture stays, and one with as much to say as a
// part of the article would have.
function dropCustom(article: Element, url: string): void {
  const prose = proseIn(article);
  const customOver = (el: Element): Element | null => {
    let over: Element | null = null;
    for (let up: Element | null = el; up && up !== article; up = up.parentElement) if (up.tagName.includes("-")) over = up;
    return over;
  };
  const boxes = new Set(all(article, "*").filter((el) => el.tagName.includes("-") && customOver(el) === el && total(proseIn(el)) < MUCH));
  const own = prose.filter((p) => !boxes.has(customOver(p.el)!) && !hasAbove(p.el, article, (box) => box.tagName === "FOOTER" || isBoxBeside(box, LIST_BESIDE, url)));
  const [first, last] = [own[0]?.el, own.at(-1)?.el];
  if (!first || !last) return;
  const order = new Map(all(article, "*").map((el, n) => [el, n]));
  for (const box of boxes) {
    const at = order.get(box) ?? 0;
    if ((at < (order.get(first) ?? 0) || at > (order.get(last) ?? 0)) && !last.contains(box) && !box.textContent?.includes("\u27e6") && (total(proseIn(box)) > 0 || !box.querySelector(SHOWS))) box.remove();
  }
}

// Whether a line is nothing but a name or a time, with a word such as "By" or
// "Updated".
function isBare(line: Element): boolean {
  let rest = "";
  const visit = (el: Element): void => {
    for (const node of el.childNodes) {
      if (node.nodeType === 3) rest += ` ${node.textContent}`;
      else if (node.nodeType === 1 && !(node as Element).matches(`time,${AUTHOR}`)) visit(node as Element);
    }
  };
  if (!line.matches(`time,${AUTHOR}`)) visit(line);
  rest = rest.replace(/\s+/g, " ").replace(AGO, "").trim();
  return size(rest) <= 24 && (rest.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) <= 2;
}

// "3 hours ago" inside a sentence, as the day it was. A page is kept for a
// day, and by then it isn't three hours.
function onItsDay(el: Element): void {
  const at = Date.parse(el.getAttribute("datetime") ?? "");
  if (Number.isNaN(at)) return;
  const lang = el.closest("[lang]")?.getAttribute("lang") || "en";
  try {
    el.textContent = new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(at);
  } catch {
    el.textContent = new Date(at).toISOString().slice(0, 10);
  }
}

// Lists of what else there is to read, with their headings: a list's box is
// named as something beside the article, or its heading says so, or it's after
// the last paragraph and most of its links lead to the page's own site. Links
// that lead elsewhere are the article's: a roundup, or its sources. So is a
// list that a sentence leads up to, one between its paragraphs, and one after
// them under a heading, in the page's own <article> or where there has been one
// like it.
const MORE_TO_READ = new RegExp(
  "^(?:" +
    [
      "related|recommended|popular|trending|most (?:read|popular|viewed)|top stories|up next|next (?:article|story|post)$|see also|(?:read|see|also) (?:also|more|next|on|read)|keep reading|what to read next",
      "more (?:on|from|in|about|like|to read|to explore|stories|news|coverage|articles|posts)|you (?:may|might)(?: also)?|(?:the )?(?:latest|recent|previous|other|older|newer)(?: (?:news|posts?|stories|articles|entries|episodes|headlines|videos))?$",
      "(?:in this|part of (?:a|the)) (?:series|collection)|(?:filed|posted) (?:under|in)|(?:tags?|topics?|categories|categor(?:y|ies)|share|follow(?: us)?|explore|elsewhere|contents|table of contents)$",
      "lesen sie|mehr (?:zum|von|aus|\u00fcber|auf)|auch interessant|weitere |verwandte|themen$|passend(?:e|zum)? |das k\u00f6nnte|empfohlen|meistgelesen",
      "\u00e0 lire|(?:lire|voir) aussi|(?:sur|dans) le m\u00eame|(?:articles?|contenus?) (?:li\u00e9s|similaires|recommand)|plus (?:sur|de)\\b|nos recommandations",
      "te puede|le(?:e|a) tambi\u00e9n|m\u00e1s (?:sobre|noticias|en|de)\\b|(?:noticias|art\u00edculos) relacionad|leggi anche|potrebbe|(?:articoli|notizie) correlat|altri ",
      "lees (?:ook|meer|verder)|meer (?:over|van|nieuws)|gerelateerd|leia (?:tamb\u00e9m|mais)|veja (?:tamb\u00e9m|mais)|l\u00e4s (?:ocks\u00e5|mer)|les (?:ogs\u00e5|mer)|(?:czytaj|zobacz) (?:tak\u017ce|te\u017c|r\u00f3wnie\u017c)|\u0447\u0438\u0442\u0430\u0439\u0442\u0435|\u95a2\u9023|\u76f8\u5173|\u76f8\u95dc",
    ].join("|") +
    ")",
  "iu"
);
const saysMore = (heading: Element | null): boolean => heading !== null && MORE_TO_READ.test(words(heading));
const LIST_BESIDE = /(?:^|[\s_-])(?:links?[-_]?(?:block|list|box)|teasers?|more[-_]?on|read[-_]?(?:more|next|also|on)|see[-_]?also|recommend(?:ed|ations?)|popular|trending|story[-_]?list|(?:tag|topic)s?(?:[-_]?list)?|categories)(?:$|[\s_-])/i;
const LINKS_BLOCK = /^(?:links?|teasers?|recommendations?)$/i;
// Another story in a box between the paragraphs: a heading, and nothing but
// links to the page's own site, more than one as its section or its picture is
// another. And after the last of them, a picture that's only a link to another
// of the site's pages: a letter to sign up to, or an offer.
function dropCards(from: Element, url: string): void {
  const inMiddle = middleOf(from);
  for (const img of all(from, "a img")) {
    const link = img.closest("a")!;
    const figure = img.closest("figure");
    if (!leadsAway(link, url) || IS_PICTURE.test(link.getAttribute("href") ?? "") || words(link) || words(figure) || inMiddle(link)) continue;
    (figure ?? link).remove();
  }
  for (const heading of all(from, HEADINGS)) {
    let box: Element | null = null;
    for (let up = heading.parentElement; up && up !== from && !up.matches(`${ROW},ARTICLE,MAIN,FIGURE`); up = up.parentElement) {
      const links = all(up, "a");
      if (size(words(up)) > 300 || links.some((a) => !leadsAway(a, url)) || linked(up) < words(up).replace(/\s/g, "").length * 0.95) break;
      if (links.length > 1) box = up;
    }
    box?.remove();
  }
}
const IS_PICTURE = /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i;
const leadsTo = (el: Element | null): boolean => el !== null && !el.matches(HEADINGS) && /[:\uff1a]$/.test(words(el));
// Whether a list is one of links, and what of them there is.
const isLinks = (list: Element): boolean => {
  const links = all(list, "a");
  return links.length >= 2 && linked(list) >= words(list).length * 0.6;
};
const isBoxBeside = (el: Element, names: RegExp, url: string): boolean => el.tagName === "NAV" || ((el.tagName === "ASIDE" || names.test(named(el)) || BESIDE.test(named(el)) || LINKS_BLOCK.test(el.getAttribute("data-block") ?? el.getAttribute("data-component") ?? "")) && !isNote(el, url));
function hasAbove(el: Element, from: Element, is: (box: Element) => boolean): boolean {
  for (let up: Element | null = el; up && up !== from; up = up.parentElement) if (is(up)) return true;
  return false;
}
function dropLinks(from: Element, url: string): void {
  dropCards(from, url);
  const inMiddle = middleOf(from);
  let hadOne = false;
  for (const el of all(from, "ul,ol")) {
    if (!from.contains(el) || el.parentElement?.closest("ul,ol") || !isLinks(el) || leadsTo(el.previousElementSibling)) continue;
    const heading = headingOver(el);
    const links = all(el, "a");
    const isOwn = inMiddle(el) || (heading !== null && (hadOne || from.tagName === "ARTICLE")) || links.filter((a) => leadsHome(a, url)).length <= links.length / 2;
    if (isOwn && !saysMore(heading) && !hasAbove(el, from, (box) => isBoxBeside(box, LIST_BESIDE, url))) {
      hadOne ||= heading !== null;
      continue;
    }
    heading?.remove();
    el.remove();
  }
}
// Whether a link leads to the page's own site, or to another part of it: the
// name that was bought is the same (news.example, or news.co.uk).
function leadsHome(link: Element, url: string): boolean {
  const siteOf = (address: string): string => {
    try {
      const parts = new URL(address, url).hostname.split(".");
      return parts.slice(/^(?:com?|org?|net?|gov?|go|ac|edu)$/.test(parts.at(-2) ?? "") ? -3 : -2).join(".");
    } catch {
      return "";
    }
  };
  return siteOf(link.getAttribute("href") ?? "") === siteOf(url);
}

// The same, and to another page of it.
function leadsAway(link: Element, url: string): boolean {
  if (!leadsHome(link, url)) return false;
  const [to, here] = [new URL(link.getAttribute("href") ?? "", url), new URL(url)];
  return to.pathname + to.search !== here.pathname + here.search;
}

// --- 2. The article ---

// The page's own container for its article: the <article> with the most to
// read in it, or <main>, where that has much more. Articles in it are other
// stories, or comments; `others` says there were some as long.
function containerOf(document: Document): { el: Element; others: boolean } | null {
  const isIn = (el: Element | null, names: RegExp): boolean => el !== null && (names.test(named(el)) || isIn(el.parentElement, names));
  const outside = (el: Element) => !el.closest("aside,footer,nav,header") && (el.tagName === "ARTICLE" || !PLAINLY_BESIDE.test(named(el)));
  const held = all(document, 'article,[itemprop~="articleBody"],main,[role="main"]')
    .filter(outside)
    .map((el) => ({ el, prose: total(proseIn(el).filter((p) => p.el === el || nearest(p.el, el))) }))
    .sort((a, b) => b.prose - a.prose);
  if (!held[0] || held[0].prose < MIN_WORDS / 2) return null;
  // The innermost that has nearly as much.
  const best = held.filter((h) => h.prose >= held[0].prose * 0.8).reduce((a, b) => (a.el.contains(b.el) ? b : a));
  const beside = held.filter((h) => h.el.tagName === "ARTICLE" && !isIn(h.el, BESIDE) && !h.el.contains(best.el) && !best.el.contains(h.el));
  return { el: best.el, others: beside.reduce((n, h) => n + h.prose, 0) > best.prose };
}
// Whether `holder` is the nearest article around `el`.
function nearest(el: Element, holder: Element): boolean {
  const article = el.closest("article");
  return !article || article === holder || article.contains(holder);
}

// The box a pick should have been of, on a page that doesn't say which is its
// article's, or null where it's right. A short post may lose to the longer
// column beside it: "Sponsor me", "Part of a series". So a pick without most of
// what the box with the most paragraphs says, and that says less than it, isn't
// the article. The box is widened as long as that adds paragraphs, and none of
// the pick's.
function passedOver(document: Document, pick: Element): Element | null {
  const boxes = new Map<Element, Piece[]>();
  for (const p of proseIn(document.body)) {
    const box = holdsBlocks(p.el) ? p.el : p.el.parentElement;
    if (box && !p.el.closest("aside,nav,footer,header")) boxes.set(box, [...(boxes.get(box) ?? []), p]);
  }
  const [box, prose] = [...boxes].reduce<[Element | null, Piece[]]>((most, one) => (total(one[1]) > total(most[1]) ? one : most), [null, []]);
  const picked = proseIn(pick).map((p) => same(p.text));
  if (!box || missing(prose, words(pick)).share < 0.5 || total(prose) < total(proseIn(pick)) * 1.5) return null;
  let wide = box;
  for (let up = box.parentElement; up && up !== document.body; up = up.parentElement) {
    const has = same(words(up));
    if (picked.some((text) => has.includes(text))) break;
    if (total(proseIn(up)) > total(proseIn(wide))) wide = up;
  }
  return wide;
}

// Whether a box beside the paragraphs, or named as one, is a note of the
// article's own, and not more to read or something to sign up to: it has
// sentences, or a table, a picture or a player, and few links. Or it's a list
// of who to ask, each leading to their own site and with their number.
function isNote(el: Element, url: string): boolean {
  const parts = pieces(el);
  const says = parts.some((p) => isSentence(p.text) || p.text.startsWith("\u27e6")) || all(el, "table,figure img").some((one) => !one.closest("a"));
  const links = all(el, "li a");
  const isWhoToAsk = links.length > 1 && !links.some((a) => leadsHome(a, url)) && links.every((a) => /\d{3}/.test(words(a.closest("li")).replace(words(a), "").replace(/\s/g, "")));
  return el.tagName !== "FOOTER" && !PLAINLY_BESIDE.test(named(el)) && !el.querySelector("form,article") && (isWhoToAsk || (says && parts.reduce((n, p) => n + p.links, 0) <= words(el).length * 0.4));
}

// A container's own words, less what's beside them, and the sentences that
// went with it from between its paragraphs.
function ownWords(container: Element, url: string): { el: Element; taken: string[] } {
  const el = container.cloneNode(true) as Element;
  const taken: string[] = [];
  for (const one of all(el, "article")) one.remove();
  const inMiddle = middleOf(el, true);
  const isBetween = middleOf(el);
  const take = (one: Element): void => {
    if (isBetween(one)) taken.push(...sentences(one));
    one.remove();
  };
  for (const one of all(el, 'footer,aside,[role="complementary"]')) {
    // A quote's own footer is who said it.
    if (el.contains(one) && !(isNote(one, url) && inMiddle(one)) && !(one.tagName === "FOOTER" && one.closest("blockquote,figure"))) take(one);
  }
  dropLinks(el, url);
  for (const one of all(el, "[class],[id]")) {
    if (one !== el && el.contains(one) && isBeside(one, BESIDE) && !(isNote(one, url) && inMiddle(one))) take(one);
  }
  // Loose words around the paragraphs are the page's: "Share", "Topics".
  if (proseIn(el).filter((p) => p.el.tagName === "P").length >= 3) {
    for (const { el: one, text } of pieces(el)) if (/^(?:DIV|SPAN|SECTION|A)$/.test(one.tagName) && size(text) < PROSE && !isSentence(text) && !inMiddle(one) && !one.querySelector(SHOWS) && !holdsBlocks(one) && one !== el) one.remove();
  }
  return { el, taken };
}

// How much of these paragraphs isn't in `text`. One that lost a word or two on
// the way, to tidy, is there when it begins or ends as it did. A long one is
// looked for a part at a time: some pages have their whole text in one.
const ENDS = 30;
const PART = 400;
function missing(list: readonly Piece[], text: string, tidied = false): { share: number; count: number } {
  const has = same(text);
  // They're in order, so each is looked for from where the last one was.
  let from = 0;
  const holds = (part: string): boolean => {
    const at = has.indexOf(part, from);
    if (at !== -1) from = at;
    return at !== -1 || (from > 0 && has.lastIndexOf(part, from) !== -1);
  };
  let [lost, count] = [0, 0];
  for (const p of list) {
    const one = same(p.text);
    const many = Math.max(1, Math.floor(one.length / PART));
    const parts = Array.from({ length: many }, (_, n) => one.slice(n * PART, n + 1 < many ? (n + 1) * PART : undefined));
    const gone = parts.filter((part) => !holds(part) && !(tidied && part.length > ENDS && (holds(part.slice(0, ENDS)) || holds(part.slice(-ENDS)))));
    lost += (size(p.text) * gone.length) / parts.length;
    if (gone.length > 0) count++;
  }
  return { share: list.length ? lost / total(list) : 0, count };
}

// Whether a paragraph that's still there lost more than a word or two from
// inside it, as when a site hides nothing where it seems to: a link's words, or
// a name's. What's read aloud after each link (", external") is less than that.
const LOST_WITHIN = 0.25;
function isHollow(p: Piece, has: string): boolean {
  const one = same(p.text);
  if (one.length < 2 * ENDS || has.includes(one) || !(has.includes(one.slice(0, ENDS)) || has.includes(one.slice(-ENDS)))) return false;
  const parts = Array.from({ length: Math.floor(one.length / 8) }, (_, n) => one.slice(n * 8, n * 8 + 8));
  const gone = parts.filter((part) => !has.includes(part)).length;
  return gone >= 3 && gone > parts.length * LOST_WITHIN;
}

// What stands under each heading: the pieces up to the next one, and how many
// pictures, tables and the like.
type Section = { heading: Element; level: number; parts: Piece[]; shows: number };
function sectionsOf(from: Element): Section[] {
  const order = new Map(all(from, "*").map((el, n) => [el, n]));
  const out: Section[] = [];
  for (const p of pieces(from)) {
    const heading = p.el.closest(HEADINGS);
    if (heading && from.contains(heading)) {
      if (out.at(-1)?.heading !== heading) out.push({ heading, level: Number(heading.tagName[1]), parts: [], shows: 0 });
    } else out.at(-1)?.parts.push(p);
  }
  for (const el of all(from, `${SHOWS},iframe,object`)) {
    const at = order.get(el) ?? 0;
    const over = out.findLast((s) => (order.get(s.heading) ?? 0) < at);
    if (over && !over.heading.contains(el)) over.shows++;
  }
  return out;
}

const isEmpty = (s: Section): boolean => s.parts.length === 0 && s.shows === 0;

// A heading with nothing under it isn't left at the end, nor one over what else
// there was to read where that's gone. Nor is one that's only a link to somewhere else on the
// site: that's a story's section, or another story.
function dropBareHeadings(from: Element, url: string): void {
  const sections = sectionsOf(from);
  while (sections.length > 0 && isEmpty(sections.at(-1)!)) sections.pop()!.heading.remove();
  for (const s of sections) {
    if (saysMore(s.heading) && total(s.parts) < PROSE) s.heading.remove();
    else if (isEmpty(s) && (all(s.heading, "a").some((a) => leadsAway(a, url)) && linked(s.heading) >= words(s.heading).length)) s.heading.remove();
  }
}

// Whether a part of the article went that wasn't a paragraph, which `missing`
// counts: `before` is the page's own container as it came. A heading is left
// with nothing under it, or what was under one is gone, or a table is, or a
// large picture between the first paragraph and the last, or a good part of the
// lines there. What's beside the article doesn't count, by its box's name or its
// heading's words.
const LINES_MISSED = 0.15;
const pictureOf = (img: Element): string => (img.getAttribute("src") || img.getAttribute("srcset")?.trim().split(/[\s,]/)[0] || "").split("?")[0];
// Not a face, a logo or an icon, as far as it says.
const isLarge = (img: Element): boolean => !["width", "height"].some((side) => Number.parseInt(img.getAttribute(side) ?? "", 10) < 200) && !/\.svg$/i.test(pictureOf(img)) && pictureOf(img) !== "";
function lostPart(before: Element | null, took: Element, url: string): boolean {
  const now = sectionsOf(took);
  if (now.some((s, n) => isEmpty(s) && now[n + 1] && now[n + 1].level <= s.level)) return true;
  if (!before) return false;
  const has = same(words(took));
  const isGone = (p: Piece): boolean => {
    const one = same(p.text);
    return !has.includes(one) && !has.includes(one.slice(0, ENDS)) && !has.includes(one.slice(-ENDS));
  };
  const inMiddle = middleOf(before);
  // Told once for each box, however many lines are in it.
  const told = new Map<Element, boolean>([[before, false]]);
  const isBeside = (el: Element | null): boolean => {
    if (!el) return false;
    const known = told.get(el);
    if (known !== undefined) return known;
    const is = el.matches(`footer,form,dialog,${NOT_WORDS},${UNSEEN},${BYLINE}`) || isBoxBeside(el, LIST_BESIDE, url) || isBeside(el.parentElement);
    told.set(el, is);
    return is;
  };
  const isOwn = (p: Piece): boolean => nearest(p.el, before) && !isBeside(p.el) && !isPressed(p.el);
  const sections = sectionsOf(before);
  // What else there is to read, with the headings under that one where they're
  // links, and up to the next paragraph: the article may go on from there.
  const more = new Set<Element>();
  let over = 0;
  for (const { heading, level, parts } of sections) {
    const isMore = saysMore(heading) || (level > over && over > 0 && (heading.closest("a") !== null || linked(heading) >= words(heading).length));
    const end = parts.findIndex(isProse);
    if (isMore) for (const el of [heading, ...parts.slice(0, end === -1 ? undefined : end).map((p) => p.el)]) more.add(el);
    over = !isMore || end !== -1 ? 0 : saysMore(heading) ? level : over;
  }
  for (const { heading, parts } of sections) {
    const own = parts.filter((p) => !more.has(p.el) && isOwn(p));
    if (inMiddle(heading) && total(own) >= PROSE && total(own.filter(isGone)) > total(own) * 0.9) return true;
  }
  const lines = pieces(before).filter((p) => inMiddle(p.el) && !more.has(p.el) && isOwn(p));
  if (total(lines.filter(isGone)) > total(lines) * LINES_MISSED) return true;
  // A picture between the paragraphs.
  const shown = new Set(all(took, "img").map(pictureOf));
  if (all(before, "img").some((img) => inMiddle(img) && !isBeside(img) && nearest(img, before) && isLarge(img) && !shown.has(pictureOf(img)) && !img.closest("a"))) return true;
  // A table's rows are counted folded away, too.
  return all(before, "table").some((table) => {
    const cells = inMiddle(table) && !isBeside(table.parentElement) ? pieces(table).filter((p) => p.el.closest("table") === table) : [];
    return cells.length >= 4 && cells.filter(isGone).length > cells.length / 2;
  });
}

// Whether this is the first page of several: it leads to the second, by its own
// address with a 2 after it. The pages of its comments don't count.
const SECOND = /^(?:\/(?:page\/?|p\/?)?2|[?&](?:page|p|pg|seite)=2)$/i;
function hasNextPage(document: Document, url: string): boolean {
  const path = (address: URL): string => address.pathname.replace(/\.html?$/, "").replace(/\/$/, "");
  const here = new URL(url);
  return all(document, "a[href]").some((a) => {
    const to = URL.parse(a.getAttribute("href") ?? "", url);
    if (!to || to.host !== here.host || !path(to).startsWith(path(here)) || !SECOND.test(path(to).slice(path(here).length) + to.search)) return false;
    return !/comment|respon[ds]/i.test(to.hash) && !a.closest('[id*="comment" i],[class*="comment" i]');
  });
}

// How long the page tells search engines its article is, in letters, or 0.
function lengthSaid(document: Document): number {
  let most = 0;
  const visit = (node: unknown, depth: number): void => {
    if (typeof node !== "object" || node === null || depth > 4) return;
    if (Array.isArray(node)) return node.slice(0, 50).forEach((n) => visit(n, depth + 1));
    const { articleBody, wordCount, "@graph": graph, mainEntity } = node as Record<string, unknown>;
    if (typeof articleBody === "string") most = Math.max(most, articleBody.replace(/<[^>]{0,2000}>/g, "").trim().length);
    // A word and the space after it are six letters, or so.
    else if (typeof wordCount === "number" && wordCount > 150) most = Math.max(most, wordCount * 4);
    visit(graph, depth + 1);
    visit(mainEntity, depth + 1);
  };
  for (const script of all(document, 'script[type="application/ld+json"]').slice(0, 20)) {
    try {
      visit(JSON.parse(script.textContent ?? ""), 0);
    } catch {
      // Not JSON: it says nothing.
    }
  }
  return most;
}

export function find({ html, url }: PageGiven): PageFound {
  if (NOT_FREE.test(html) || LOCKED.test(html)) return { none: "paywalled" };
  // A page may leave its <body> unsaid, which linkedom doesn't.
  const whole = /<body[\s>]/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`;
  const { document } = parseHTML(whole);
  // What its links are relative to, where it says so.
  let base = url;
  const said = document.querySelector("base[href]")?.getAttribute("href");
  if (said) {
    try {
      base = new URL(said, url).href;
    } catch {
      // Not an address: the page's own.
    }
  }
  for (const el of document.querySelectorAll("base")) el.remove();

  // Its first <h1> is its title, unless the article is well under way by then.
  const h1 = document.querySelector("h1");
  const isTitle = h1 !== null && !middleOf(containerOf(document)?.el ?? document.body)(h1);
  const titles = new Set([words(document.querySelector("title")), isTitle ? words(h1) : "", document.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? ""].map(same).filter(Boolean));
  const hasVideo = /"@type"\s{0,5}:\s{0,5}"VideoObject"/.test(html);
  const promised = lengthSaid(document);
  const goesOn = hasNextPage(document, url);
  plainDrawings(document);
  plainPictures(document);
  for (const el of all(document, "script[src]")) {
    if (!FILLS.test(el.getAttribute("src") ?? "") || el.parentElement?.querySelector("noscript img")) continue;
    const place = document.createElement("iframe");
    place.setAttribute("src", el.getAttribute("src")!);
    el.replaceWith(place);
  }
  for (const el of all(document, "script,style,template,svg title,svg desc")) el.remove();
  dropComments(document);
  // Why there's none, if there is none.
  const shown = words(document.body);
  const none = shown.length < FEW && WANTS_SCRIPTS.test(shown) ? "scripts" : "unreadable";
  const players = markPlayers(document, url);
  const holder = containerOf(document);
  if (holder) dropCustom(holder.el, url);
  // Counted before what's hidden goes: an article may be folded away.
  const before = containerOf(document);
  const asWritten = (before?.el.cloneNode(true) as Element | undefined) ?? null;
  const inIt = before ? proseIn(before.el).filter((p) => nearest(p.el, before.el) && !isPressed(p.el) && !p.el.closest(`aside,nav,footer,form,dialog,${NOT_WORDS}`)) : [];
  // A line over its first sentence or under its last is its title's, or says
  // who wrote it, or what there is to press.
  const isSaid = inIt.map((p) => isSentence(p.text));
  const written = isSaid.includes(true) ? inIt.slice(isSaid.indexOf(true), isSaid.lastIndexOf(true) + 1) : inIt;
  const taken = tidy(document, titles, containerOf(document)?.el ?? null);

  const marked = containerOf(document);
  let kept = marked && ownWords(marked.el, url);
  // Readability changes what it reads.
  const picked = new Readability((marked ? document : document.cloneNode(true)) as unknown as Document).parse();
  const pick = picked?.content ? parseHTML(`<!doctype html><html><body><div>${picked.content}</div></body></html>`).document.body : null;
  const better = !marked && pick && document.body ? passedOver(document, pick) : null;
  if (better) kept = ownWords(better, url);
  const own = kept?.el;
  // Its paragraphs, its headings and rows, and its short lines where they're
  // sentences.
  const list = own ? pieces(own).filter((p) => isProse(p) || p.el.closest(`${ROW},${HEADINGS}`) || (p.links < p.text.length / 2 && (isSentence(p.text) || p.el.closest("blockquote,figcaption")))) : document.body ? proseIn(document.body) : [];
  if (pick) dropLinks(pick, url);
  const left = missing(list, words(pick));
  // Its pick is as good as the page's own where it has all of that and its
  // pictures, and tidier.
  const took = own && (!pick || left.count > 0 || all(pick, "img").length < all(own, "figure img").length) ? own : pick;
  if (!took) return { none };
  if (took === own) taken.push(...(kept?.taken ?? []));
  dropBareHeadings(took, url);

  const parts = pieces(took);
  const text = parts.reduce((n, p) => n + p.text.length, 0);
  // Those that lead around its own site, as a menu's do. A roundup's don't.
  const links = all(took, "a").reduce((n, a) => n + (leadsHome(a, url) ? words(a).length : 0), 0);
  const prose = total(parts.filter((p) => isProse(p) && !p.text.startsWith("\u27e6")));
  if (text < MIN_WORDS || links > text * (own?.tagName === "ARTICLE" ? MOSTLY : 0.5) || prose < MIN_WORDS / 2) return { none };

  const has = same(words(took));
  const lost = new Set(taken.map(same).filter((line) => line && !line.startsWith(PLAYS) && !has.includes(line))).size > MAX_TAKEN;
  const short = goesOn || lost || missing(written, words(took), true).share > MISSED || (!own && left.share > MISSED_UNSURE) || prose < promised * 0.6 || written.some((p) => isHollow(p, has)) || lostPart(asWritten, took, url);
  const content = (hasVideo && players.length === 0 ? "<video></video>" : "") + took.innerHTML.replace(MARKED, (_, n: string) => players[Number(n)] ?? "");
  const unplaced = players.length > 0 && !/<(?:video|audio|iframe|lite-|amp-)/.test(content) ? players[0] : "";
  return {
    html: (unplaced + content).slice(0, MAX_FOUND),
    cut: content.length > MAX_FOUND,
    partial: short || (marked?.others ?? false),
    base,
    lang: picked?.lang ?? document.documentElement?.getAttribute("lang") ?? "",
    dir: picked?.dir ?? document.documentElement?.getAttribute("dir") ?? "",
  };
}

parentPort?.postMessage(find(workerData as PageGiven) satisfies PageFound);
