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
// 3. what's still missing by then is said (`partial`), and a page that's
//    mostly links is no article.
//
// This file is run by Node as it is, in the tests, so it imports packages
// alone.

export type PageGiven = { html: string; url: string };
export type PageFound =
  | { html: string; cut: boolean; partial: boolean; base: string; lang: string; dir: string }
  | { none: "paywalled" | "unreadable" };

// What's found, at most; an article is a tenth of it. And at least: a page
// with less in it than this has no article, or shows only its first lines.
const MAX_FOUND = 500_000;
const MIN_WORDS = 400;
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

// --- Reading the tree ---

const words = (el: Element | null | undefined): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
// How much a text says: its letters, and a letter that's a word for more.
const size = (text: string): number => text.length + 2 * (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0);
// A sentence, and not a label or a button's words.
const PROSE = 40;
const same = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const all = (from: Element | Document, selector: string): Element[] => [...from.querySelectorAll(selector)];
const named = (el: Element): string => ["class", "id", "data-component", "data-testid", "data-block", "data-type"].map((name) => el.getAttribute(name) ?? "").join(" ");

const BLOCK = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION CENTER DD DETAILS DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TBODY TD TFOOT TH THEAD TR UL".split(" ")
);
const isBlock = (el: Element): boolean => BLOCK.has(el.tagName);
const HEADINGS = "h1,h2,h3,h4,h5,h6";
const SHOWS = "img,picture,video,audio,figure,table,pre,blockquote,math,svg image";
const holdsBlocks = (el: Element): boolean => [...el.children].some((c) => isBlock(c) || holdsBlocks(c));

// The pieces of text in an element, in order: each block with no block in it,
// and what stands loose between blocks.
type Piece = { el: Element; text: string; links: number };
function pieces(from: Element): Piece[] {
  const out: Piece[] = [];
  const visit = (el: Element) => {
    if (!holdsBlocks(el)) {
      const text = words(el);
      if (text) out.push({ el, text, links: all(el, "a").reduce((n, a) => n + words(a).length, 0) + (el.closest("a") ? text.length : 0) });
      return;
    }
    let loose = "";
    for (const node of el.childNodes) {
      if (node.nodeType === 3) loose += node.textContent ?? "";
      else if (node.nodeType === 1) {
        const child = node as Element;
        if (isBlock(child) || holdsBlocks(child)) visit(child);
        else loose += child.textContent ?? "";
      }
    }
    const text = loose.replace(/\s+/g, " ").trim();
    if (text) out.push({ el, text, links: 0 });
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
// stops at a row of a list or a table, and at a heading or a sentence, unless
// `over` says those go too.
function around(el: Element, most: number, over = false): Element {
  let box = el;
  for (let up = el.parentElement; up && !/^(?:BODY|MAIN|ARTICLE|FIGURE|TD|HTML)$/.test(up.tagName); up = up.parentElement) {
    if (size(words(up)) > most || up.querySelector(SHOWS)) break;
    if (!over && (box.matches(ROW) || up.matches(HEADINGS) || up.querySelector(HEADINGS) || pieces(up).some((p) => isSentence(p.text)))) break;
    box = up;
  }
  return box;
}

const sentences = (el: Element): string[] => pieces(el).filter((p) => isProse(p) || isSentence(p.text)).map((p) => p.text);

// Whether a box has one of these names and little to say. A post that's
// quoted from elsewhere is the article's, whatever it's in.
const isBeside = (el: Element, names: RegExp): boolean => names.test(`${el.getAttribute("class") ?? ""} ${el.id}`) && !el.querySelector("blockquote") && total(proseIn(el)) < 400;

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
// a paragraph.
function middleOf(from: Element | null | undefined): (el: Element) => boolean {
  const list = from ? proseIn(from).filter((p) => isSentence(p.text) || !(p.el.querySelector(`time,${AUTHOR}`) || p.el.closest(BYLINE))) : [];
  const [first, last] = [list[0]?.el, list.at(-1)?.el];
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
const UNSEEN = '[hidden],[aria-hidden="true"],[style*="display:none"],[style*="display: none"],[style*="visibility:hidden"],[style*="visibility: hidden"]';
const READ_ALOUD = /(?:^|[\s_-])(?:visually-?hidden|sr-?only|screen-?reader(?:-?(?:text|only))?|assistive-text|a11y-hidden|offscreen)(?:$|[\s_-])/i;
const NOT_WORDS =
  "link,meta,nav,menu,dialog,select,textarea,input,label,datalist,progress," +
  ["navigation", "banner", "contentinfo", "search", "menu", "menubar", "toolbar", "tablist", "dialog", "alertdialog", "alert", "status"].map((role) => `[role="${role}"]`).join(",");
// Names of what's beside an article. The first few are plain enough; one of
// the rest may be the article's own subject ("related-work").
const PLAINLY_BESIDE = /(?:^|[\s_-])(?:disqus|newsletter|cookie|consent|breadcrumbs?|share|sharing|promo|sponsored|advert(?:isement)?)(?:$|[\s_-])/i;
const BESIDE = new RegExp(`${PLAINLY_BESIDE.source}|(?:^|[\\s_-])(?:comments?|respond|social|related|recirc)(?:$|[\\s_-])`, "i");
const PLAYER = /(?:video|media|audio|movie)[-_ ]?(?:js[-_ ]?)?player|(?:video|audio)[-_ ]?(?:embed|block)|player[-_ ]?(?:container|wrapper|embed)|jw-?player|brightcove|video-js/i;
const AUTHOR = '[rel~="author"],[itemprop~="author"]';
const BYLINE = '[class*="byline" i],[id*="byline" i],[class*="dateline" i],[data-component*="byline" i],[data-testid*="byline" i],[data-block*="byline" i]';
const AGO = /\b(?:\d{1,3}|an?|a few)\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?|years?)\s+ago\b|\bjust now\b/i;

// A place kept for what plays something, as words so that Readability takes it
// for a paragraph, and what it was, for lib/article.ts to make a line of.
const mark = (n: number): string => `\u27e6 what plays here is number ${n} of those on this page \u27e7`;
const MARKED = /<p[^>]{0,200}>\s{0,20}\u27e6 what plays here is number (\d{1,4}) of those on this page \u27e7\s{0,20}<\/p>/g;

function markPlayers(document: Document): string[] {
  const players: string[] = [];
  const put = (el: Element, html: string) => {
    const p = document.createElement("p");
    p.textContent = mark(players.push(html) - 1);
    el.replaceWith(p);
  };
  const quoted = (address: string) => address.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  // A page's own player is some empty boxes for a script to fill.
  for (const el of all(document, "[class],[id],[data-component],[data-testid],[data-block],[data-type]")) {
    if (!el.isConnected || !isBlock(el) || !PLAYER.test(named(el)) || el.querySelector("p,li,h2,h3") || size(words(el)) > 200) continue;
    put(el, /audio/i.test(named(el)) ? "<audio></audio>" : "<video></video>");
  }
  for (const el of all(document, "video,audio,iframe,object,embed")) {
    if (!el.isConnected) continue;
    const src = el.getAttribute("src") ?? el.getAttribute("data-src") ?? el.getAttribute("data") ?? "";
    const tag = el.tagName.toLowerCase();
    if (tag === "video" || tag === "audio") put(el, `<${tag}></${tag}>`);
    // A counter's pixel, or an advert's frame, has no place kept.
    else if (/^(?:https?:)?\/\//i.test(src) && !["width", "height"].some((d) => /^\s*[0-2](?:px)?\s*$/.test(el.getAttribute(d) ?? ""))) put(el, `<iframe src="${quoted(src)}"></iframe>`);
    else el.remove();
  }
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
  for (const el of all(document, NOT_WORDS)) {
    // One in a sentence is a word of it: "Press Save and wait".
    const isWord = el.tagName === "LABEL" || (runsOn(el) > 0 && !el.matches("select,textarea,datalist"));
    if (isWord && !el.closest("form")) el.replaceWith(...el.childNodes);
    else el.remove();
  }
  for (const el of all(document, "[class]")) if (READ_ALOUD.test(el.getAttribute("class") ?? "") && size(words(el)) < 200) el.remove();
  for (const el of all(document, UNSEEN)) if (!el.querySelector("img,picture")) el.remove();
  // The page's own ends, and not an article's or a quote's.
  for (const el of all(document, "header,footer")) if (!el.closest("article,main,blockquote,figure")) el.remove();
  const inMiddle = middleOf(article ?? document.body);
  for (const el of all(document.body ?? document, "[class],[id]")) {
    if (!el.isConnected || !isBeside(el, PLAINLY_BESIDE) || el.querySelector("article")) continue;
    if (inMiddle(el)) taken.push(...sentences(el));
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
      if (middle) taken.push(...pieces(box).filter((p) => p.links === 0).map((p) => p.text));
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
    for (const { el, text } of pieces(figure)) if (size(text) <= 120 && !el.closest("figcaption,blockquote,pre,table")) dropWords(el);
  }

  // Its title, which is over the story too.
  const opening = all(document, "h1,p").find((el) => el.tagName === "H1" || (size(words(el)) >= PROSE && !el.closest("figure,header")));
  if (opening?.tagName === "H1") opening.remove();
  for (const el of all(document, HEADINGS)) if (titles.has(same(words(el)))) el.remove();
  return taken;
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

// Lists of what else there is to read, with their headings: most of a list's
// links lead to the page's own site, or its box is named as something beside
// the article. Links that lead elsewhere are the article's: a roundup, or its
// sources. So is a list that a sentence leads up to, and a long one between
// its paragraphs.
const leadsTo = (el: Element | null): boolean => el !== null && !el.matches(HEADINGS) && /[:\uff1a]$/.test(words(el));
function dropLinkLists(from: Element, url: string): void {
  const inMiddle = middleOf(from);
  for (const el of all(from, "ul,ol")) {
    if (!from.contains(el) || el.parentElement?.closest("ul,ol")) continue;
    const links = all(el, "a");
    if (links.length < 2 || links.reduce((n, a) => n + words(a).length, 0) < words(el).length * 0.6 || leadsTo(el.previousElementSibling)) continue;
    let beside = false;
    for (let up: Element | null = el; up && up !== from && !beside; up = up.parentElement) beside = /^(?:NAV|ASIDE)$/.test(up.tagName) || (BESIDE.test(named(up)) && !isNote(up));
    const own = links.filter((a) => leadsHome(a, url)).length;
    if (!beside && (own <= links.length / 2 || (links.length > 6 && inMiddle(el)))) continue;
    headingOver(el)?.remove();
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

// --- 2. The article ---

// The page's own container for its article: the <article> with the most to
// read in it, or <main>, where that has much more. Articles in it are other
// stories, or comments; `others` says there were some as long.
function containerOf(document: Document): { el: Element; others: boolean } | null {
  const isIn = (el: Element | null, names: RegExp): boolean => el !== null && (names.test(named(el)) || isIn(el.parentElement, names));
  const outside = (el: Element) => !el.closest("aside,footer,nav") && !PLAINLY_BESIDE.test(named(el));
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

// Whether a box beside the paragraphs, or named as one, is a note of the
// article's own, and not more to read or something to sign up to: it has
// sentences, and few links.
function isNote(el: Element): boolean {
  const parts = pieces(el);
  return el.tagName !== "FOOTER" && !PLAINLY_BESIDE.test(named(el)) && !el.querySelector("form,article") && parts.some((p) => isSentence(p.text)) && parts.reduce((n, p) => n + p.links, 0) < words(el).length * 0.4;
}

// A container's own words, less what's beside them, and the sentences that
// went with it from between its paragraphs.
function ownWords(container: Element, url: string): { el: Element; taken: string[] } {
  const el = container.cloneNode(true) as Element;
  const taken: string[] = [];
  for (const one of all(el, "article")) one.remove();
  const inMiddle = middleOf(el);
  const take = (one: Element): void => {
    if (inMiddle(one)) taken.push(...sentences(one));
    one.remove();
  };
  for (const one of all(el, 'footer,aside,[role="complementary"]')) {
    // A quote's own footer is who said it.
    if (el.contains(one) && !(isNote(one) && inMiddle(one)) && !(one.tagName === "FOOTER" && one.closest("blockquote,figure"))) take(one);
  }
  dropLinkLists(el, url);
  for (const one of all(el, "[class],[id]")) {
    if (one !== el && el.contains(one) && isBeside(one, BESIDE) && !(isNote(one) && inMiddle(one))) take(one);
  }
  // Loose words around the paragraphs are the page's: "Share", "Topics".
  if (proseIn(el).filter((p) => p.el.tagName === "P").length >= 3) {
    for (const { el: one, text } of pieces(el)) if (/^(?:DIV|SPAN|SECTION|A)$/.test(one.tagName) && size(text) < PROSE && !isSentence(text) && !inMiddle(one) && !one.querySelector(SHOWS) && !holdsBlocks(one) && one !== el) one.remove();
  }
  // A heading with nothing under it, at the end.
  for (let last = pieces(el).at(-1)?.el; last?.matches(HEADINGS); last = pieces(el).at(-1)?.el) {
    const heading = last;
    const inOrder = all(el, `${SHOWS},${HEADINGS}`);
    if (inOrder.slice(inOrder.lastIndexOf(heading) + 1).some((one) => one.matches(SHOWS))) break;
    heading.remove();
  }
  return { el, taken };
}

// How much of these paragraphs isn't in `text`. One that lost a word or two on
// the way, to tidy, is there when it begins or ends as it did.
const ENDS = 30;
function missing(list: readonly Piece[], text: string, tidied = false): { share: number; count: number } {
  const has = same(text);
  // They're in order, so each is looked for from where the last one was.
  let from = 0;
  const holds = (part: string): boolean => {
    const at = has.indexOf(part, from);
    if (at !== -1) from = at;
    return at !== -1 || (from > 0 && has.lastIndexOf(part, from) !== -1);
  };
  const gone = list.filter((p) => {
    const one = same(p.text);
    return !holds(one) && !(tidied && one.length > ENDS && (holds(one.slice(0, ENDS)) || holds(one.slice(-ENDS))));
  });
  return { share: list.length ? total(gone) / total(list) : 0, count: gone.length };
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

  const titles = new Set([words(document.querySelector("title")), words(document.querySelector("h1")), document.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? ""].map(same).filter(Boolean));
  const hasVideo = /"@type"\s{0,5}:\s{0,5}"VideoObject"/.test(html);
  const promised = lengthSaid(document);
  for (const el of all(document, "script,style,template")) el.remove();
  // Counted before what's hidden goes: an article may be folded away.
  const before = containerOf(document);
  const written = before ? proseIn(before.el).filter((p) => nearest(p.el, before.el) && !p.el.closest(`aside,nav,footer,form,dialog,${NOT_WORDS}`)) : [];
  // Only for a browser without scripts: a picture that's drawn by one.
  for (const el of all(document, "noscript")) if (!el.querySelector("img")) el.remove();
  const players = markPlayers(document);
  const taken = tidy(document, titles, containerOf(document)?.el ?? null);

  const container = containerOf(document);
  const kept = container && ownWords(container.el, url);
  const own = kept?.el;
  // Its paragraphs, and its short lines where they're sentences or rows.
  const list = own ? pieces(own).filter((p) => isProse(p) || (p.links < p.text.length / 2 && (isSentence(p.text) || p.el.closest(`${ROW},blockquote,figcaption`)))) : document.body ? proseIn(document.body) : [];
  const picked = new Readability(document as unknown as Document).parse();
  const pick = picked?.content ? parseHTML(`<!doctype html><html><body><div>${picked.content}</div></body></html>`).document.body : null;
  const left = missing(list, words(pick));
  // Its pick is as good as the page's own where it has all of that, and tidier.
  const took = own && (left.count > 0 || !pick) ? own : pick;
  if (!took) return { none: "unreadable" };
  if (took === pick) dropLinkLists(took, url);
  else taken.push(...(kept?.taken ?? []));

  const parts = pieces(took);
  const text = parts.reduce((n, p) => n + p.text.length, 0);
  // Those that lead around its own site, as a menu's do. A roundup's don't.
  const links = all(took, "a").reduce((n, a) => n + (leadsHome(a, url) ? words(a).length : 0), 0);
  const prose = total(parts.filter((p) => isProse(p) && !p.text.startsWith("\u27e6")));
  if (text < MIN_WORDS || links > text / 2 || prose < MIN_WORDS / 2) return { none: "unreadable" };

  const has = same(words(took));
  const lost = taken.filter((line) => !has.includes(same(line))).length > MAX_TAKEN;
  const short = lost || missing(written, words(took), true).share > MISSED || (!own && left.share > MISSED_UNSURE) || prose < promised * 0.6;
  const content = (hasVideo && players.length === 0 ? "<video></video>" : "") + took.innerHTML.replace(MARKED, (_, n: string) => players[Number(n)] ?? "");
  const unplaced = players.length > 0 && !/<(?:video|audio|iframe)/.test(content) ? players[0] : "";
  return {
    html: (unplaced + content).slice(0, MAX_FOUND),
    cut: content.length > MAX_FOUND,
    partial: short || (container?.others ?? false),
    base,
    lang: picked?.lang ?? document.documentElement?.getAttribute("lang") ?? "",
    dir: picked?.dir ?? document.documentElement?.getAttribute("dir") ?? "",
  };
}

parentPort?.postMessage(find(workerData as PageGiven) satisfies PageFound);
