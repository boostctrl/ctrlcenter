import { carriedAs, sendsSummaries, type Carried } from "./feed-excerpt";
import { failureReason } from "./check-failure";
import { readCapped } from "./fetch-body";
import { fetchFollowing, REDIRECT_REFUSED, RedirectRefused } from "./outside-fetch";
import { readAnswered, readFailed } from "./failure-log";
import { hostOf } from "./log";
import { READING_PER_FEED, readingKey } from "./reading";
import { MAX_FEED_URLS } from "./schema";
import { COULDNT_CONNECT } from "./service-errors";
import { globalSingleton } from "./singleton";
import { swrCache, type SwrEntry } from "./swr-cache";
import { isVideoPage } from "./video-page";

// Minimal RSS 2.0 / Atom / JSON Feed reader for the home-page Feed widget.
// Hand-rolled (no dependency) and deliberately forgiving: it pulls each
// entry's title, link and publish date with tolerant tag matching rather than
// strict XML parsing, so the common real-world feeds work and a malformed one
// degrades to fewer items instead of an error. Item text is decoded to plain
// strings and rendered as React text (never HTML); only http(s) links
// survive, so a hostile feed can't inject markup or javascript: URLs into the
// dashboard. A story's full text, where the feed carries it (#1428), is kept
// apart as the feed wrote it (FeedText), and shown only through lib/article.ts.

export type FeedItem = {
  title: string;
  // Absolute http(s) link, or "" when the entry had none (rendered unlinked).
  url: string;
  // Publish time (epoch ms), or null when missing/unparsable.
  publishedAt: number | null;
  // A short plain-text snippet of the entry body, clipped server-side to the
  // summary budget. Absent when the entry had no body or the body just
  // repeats the title. Rendered only when the admin turns summaries on.
  summary?: string;
  // The entry's picture, when the feed carries one (#841): an absolute
  // http(s) address the server fetches for the reading page, through
  // /api/feed/picture. It never reaches a browser as it is.
  image?: string;
  // The feed says it's a video, or has one with it (#1501): a file of that kind
  // attached, or its link is a video's own page.
  video?: true;
  // Who wrote it, by name, when the feed says.
  author?: string;
  // The language it's in ("en-GB"), when the feed or the story says.
  lang?: string;
  // Its feed carries the whole text, which is kept on the server: storyText
  // has it. Only this flag is on the story itself. "picture": there's a picture
  // and not a word, as a comic's feed has it.
  full?: true | "picture";
  // The source feed's label (its title, else its host), stamped at merge time so
  // an interleaved multi-feed list stays scannable. Absent on freshly parsed
  // items and when only one feed contributed (the label would be redundant).
  source?: string;
};

export type Feed = {
  // The feed's own title ("" when absent); the widget prefers the admin's
  // override, else the first merged feed's title.
  title: string;
  items: FeedItem[];
};

// A story's full text as its feed wrote it (#1428): outside text, HTML or
// plain, never shown but through lib/article.ts. Its bytes, not a string, so
// it's as large as it says and holds on to nothing of the feed it was cut
// from. `cut`: there was more of it than MAX_TEXT_BYTES. `picture`: it's a
// picture with no words. `lang` is the language the feed says it's in ("en-GB").
// `start`: it's only the start of the story, or may be (lib/feed-excerpt.ts).
export type FeedText = { body: Buffer; html: boolean; cut?: true; picture?: true; lang?: string; start?: "surely" | "maybe" };
// A feed as read, and its stories' texts by the key each is known by
// (lib/reading.ts's readingKey).
export type ParsedFeed = { feed: Feed; texts: Map<string, FeedText> };

// --- Pure parsing helpers (unit-tested) ---
//
// Everything below scans its input once with indexOf. The regexes it replaced
// backtracked quadratically on crafted input (#393): eighty thousand unclosed
// <item> tags took seconds, and three megabytes would have blocked the event
// loop for minutes, stopping pages, status checks and alerts. The body cap
// bounds bytes, not CPU, so the scanners have to be linear on their own.

// A copy of `s` with only ASCII letters lowercased. It has the same length as
// `s`, so a position found in it maps straight onto `s` (a full toLowerCase can
// change the length of some non-ASCII characters).
function asciiLower(s: string): string {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

function isSpace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13);
}

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

// A tag's position: where its "<" is, and the index just past its ">".
type Span = [start: number, end: number];

// The next `<tag>` or `<tag …>` start tag at or after `from`, by position in
// the lowercased copy. Null when there isn't a complete one: a start tag with
// no ">" anywhere after it means no later one can have one either.
function openTag(lower: string, tag: string, from: number): Span | null {
  const needle = `<${tag}`;
  for (let i = lower.indexOf(needle, from); i !== -1; i = lower.indexOf(needle, i + 1)) {
    const next = lower.charCodeAt(i + needle.length);
    if (next === 62 /* > */) return [i, i + needle.length + 1];
    if (!isSpace(next)) continue;
    const close = lower.indexOf(">", i + needle.length);
    return close === -1 ? null : [i, close + 1];
  }
  return null;
}

// The next `</tag>` (whitespace allowed before the ">") at or after `from`.
function closeTag(lower: string, tag: string, from: number): Span | null {
  const needle = `</${tag}`;
  for (let i = lower.indexOf(needle, from); i !== -1; i = lower.indexOf(needle, i + 1)) {
    let j = i + needle.length;
    while (isSpace(lower.charCodeAt(j))) j++;
    if (lower.charCodeAt(j) === 62 /* > */) return [i, j + 1];
  }
  return null;
}

// The attribute text of each `<tag …>` start tag in document order (what
// /<tag\b([^>]*)>/gi used to capture), handed to `visit` until it returns
// true. Stops at a start tag with no ">" after it.
function eachStartTag(
  xml: string,
  lower: string,
  tag: string,
  visit: (attrs: string) => boolean | void
): void {
  const needle = `<${tag}`;
  for (let i = lower.indexOf(needle, 0); i !== -1; i = lower.indexOf(needle, i + 1)) {
    if (isWordChar(lower.charCodeAt(i + needle.length))) continue;
    const close = lower.indexOf(">", i + needle.length);
    if (close === -1) return;
    if (visit(xml.slice(i + needle.length, close))) return;
    i = close;
  }
}

// A numeric character reference as text: U+FFFD for one that names no
// character (past U+10FFFF, a lone surrogate, or NUL), which
// String.fromCodePoint would throw on and so fail the whole feed (#460).
function charFromCode(n: number): string {
  const valid = Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff);
  return valid ? String.fromCodePoint(n) : "\uFFFD";
}

// Decode the XML/HTML entities that actually appear in feed titles. Numeric
// forms go first so an escaped entity like "&amp;#38;" ends up as the literal
// "&#38;" instead of being decoded twice.
function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => charFromCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => charFromCode(Number(dec)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

// Each <![CDATA[ … ]]> replaced by its content; an unterminated one stays as
// it is.
function unwrapCdata(s: string): string {
  const OPEN = "<![CDATA[";
  const CLOSE = "]]>";
  let out = "";
  let pos = 0;
  for (;;) {
    const start = s.indexOf(OPEN, pos);
    if (start === -1) break;
    const end = s.indexOf(CLOSE, start + OPEN.length);
    if (end === -1) break;
    out += s.slice(pos, start) + s.slice(start + OPEN.length, end);
    pos = end + CLOSE.length;
  }
  return pos === 0 ? s : out + s.slice(pos);
}

// Every "<…>" run dropped; a "<" with no ">" after it stays as text.
function stripTags(s: string): string {
  let out = "";
  let pos = 0;
  for (;;) {
    const lt = s.indexOf("<", pos);
    if (lt === -1) break;
    const gt = s.indexOf(">", lt + 1);
    if (gt === -1) break;
    out += s.slice(pos, lt);
    pos = gt + 1;
  }
  return pos === 0 ? s : out + s.slice(pos);
}

// The same entities, each decoded once and in one pass, for markup that was
// escaped to go in XML: "&amp;lt;b&amp;gt;" in it is text that says "<b>", and
// decoding it twice would make it a tag.
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeOnce(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) =>
    hex ? charFromCode(parseInt(hex, 16)) : dec ? charFromCode(Number(dec)) : NAMED[name.toLowerCase()]
  );
}

// The display text of an XML fragment: CDATA unwrapped, tags stripped,
// entities decoded, whitespace collapsed.
function textContent(fragment: string): string {
  return decodeEntities(stripTags(unwrapCdata(fragment))).replace(/\s+/g, " ").trim();
}

// A title's text. A feed often escapes a title's entities once more for the
// XML ("AT&amp;amp;T", "It&amp;#8217;s"), which read as "AT&amp;T" and
// "It&#8217;s" on the card and the reading page (#1147): what's still an
// entity after the first pass is decoded too. Once more only, and as text
// all the same, never as markup.
const ENTITY = /&(?:#\d+|#x[0-9a-fA-F]+|amp|lt|gt|quot|apos);/;
function titleText(fragment: string): string {
  const once = textContent(fragment);
  return ENTITY.test(once) ? decodeEntities(once).replace(/\s+/g, " ").trim() : once;
}

// Each <script>…</script> and <style>…</style> dropped with what's in it,
// which is code, not words. One left open drops the rest.
function dropCode(html: string): string {
  const lower = asciiLower(html);
  // Where each is next, looked for again only once it's behind.
  const next = ["script", "style"].map((tag) => ({ tag, at: lower.indexOf(`<${tag}`) }));
  let out = "";
  let pos = 0;
  for (;;) {
    for (const n of next) if (n.at !== -1 && n.at < pos) n.at = lower.indexOf(`<${n.tag}`, pos);
    const [first] = next.filter((n) => n.at !== -1).sort((a, b) => a.at - b.at);
    if (!first) break;
    out += html.slice(pos, first.at);
    const close = lower.indexOf(`</${first.tag}`, first.at);
    if (close === -1) return out;
    const end = lower.indexOf(">", close);
    if (end === -1) return out;
    pos = end + 1;
  }
  return pos === 0 ? html : out + html.slice(pos);
}

// HTML as the words it shows: code dropped, tags stripped, entities
// decoded, whitespace collapsed.
function htmlText(html: string): string {
  return decodeEntities(stripTags(dropCode(html))).replace(/\s+/g, " ").trim();
}

// An entry's body (RSS's description, Atom's summary or content) as plain
// text. It's HTML, which a feed carries in CDATA or as markup, or escaped
// once more for the XML ("&lt;p&gt;…"), which is undone first so its tags
// go and not only its brackets.
function bodyText(fragment: string): string {
  const html = unwrapCdata(fragment);
  return htmlText(/<[a-z/!]/i.test(html) ? html : decodeEntities(html));
}

// The inner text of the first <tag>…</tag> in `xml` (any attributes, tag name
// matched case-insensitively), or null. `lower` is asciiLower(xml).
function firstTag(xml: string, lower: string, tag: string): string | null {
  return firstElement(xml, lower, tag)?.inner ?? null;
}

// The same with its start tag's attribute text.
function firstElement(xml: string, lower: string, tag: string): { attrs: string; inner: string } | null {
  const name = tag.toLowerCase();
  const open = openTag(lower, name, 0);
  if (!open) return null;
  const close = closeTag(lower, name, open[1]);
  return close ? { attrs: xml.slice(open[0] + name.length + 1, open[1] - 1), inner: xml.slice(open[1], close[0]) } : null;
}

function httpOnly(url: string): string {
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

function hrefOf(attrs: string): string {
  const m = /href\s*=\s*["']([^"']+)["']/i.exec(attrs);
  return m ? decodeEntities(m[1]) : "";
}

// An Atom entry's link: prefer rel="alternate" (or no rel), fall back to the
// first link with an href.
function atomLink(entry: string, entryLower: string): string {
  let first: string | null = null;
  let alternate: string | null = null;
  eachStartTag(entry, entryLower, "link", (attrs) => {
    if (first === null) first = attrs;
    const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!rel || rel === "alternate") {
      alternate = attrs;
      return true;
    }
  });
  return httpOnly(hrefOf(alternate ?? first ?? ""));
}

// An attribute's value from a start tag's attribute text, entities decoded.
function attrOf(attrs: string, name: string): string {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? "") : "";
}

// A picture's address as the feed wrote it, made absolute against the
// entry's link (a protocol-relative "//cdn…" or a path), and kept only when
// it's http(s) and of a sane length.
const MAX_IMAGE_URL = 2048;
function pictureUrl(raw: string, base: string): string {
  const src = raw.trim();
  if (!src || src.length > MAX_IMAGE_URL) return "";
  try {
    return httpOnly(new URL(src, base || undefined).href);
  } catch {
    return "";
  }
}

const isImageType = (type: string) => /^image\//i.test(type.trim());
const isVideoType = (type: string) => /^video\//i.test(type.trim());

// Whether an XML entry has a video with it: Media RSS's, or an enclosure
// (RSS's <enclosure>, Atom's <link rel="enclosure">).
function hasVideo(body: string, bodyLower: string, isAtom: boolean): boolean {
  let found = false;
  const look = (tag: string, counts: (attrs: string) => boolean) => found || eachStartTag(body, bodyLower, tag, (attrs) => (found = counts(attrs)));
  look("media:content", (attrs) => attrOf(attrs, "medium").trim().toLowerCase() === "video" || isVideoType(attrOf(attrs, "type")));
  if (isAtom) look("link", (attrs) => attrOf(attrs, "rel") === "enclosure" && isVideoType(attrOf(attrs, "type")));
  else look("enclosure", (attrs) => isVideoType(attrOf(attrs, "type")));
  return found;
}

// An XML entry's picture: a Media RSS picture or thumbnail, an image
// enclosure (RSS's <enclosure>, Atom's <link rel="enclosure">), a podcast
// episode's own artwork (<itunes:image>, #1147), else the first <img> in
// its body. "" when it has none.
function entryImage(body: string, bodyLower: string, isAtom: boolean, link: string, html: string | null): string {
  let found = "";
  const take = (src: string) => {
    found = pictureUrl(src, link);
    return found !== "";
  };
  // A feed often gives one picture at several sizes, the smallest first (a
  // 140px thumbnail, then 460px): the widest by its `width` is taken, for
  // the reading page to set large (#1147), or the first when none says.
  // One that doesn't say its width is often the original, so once taken it
  // stays, as the first always did.
  const widest = (tag: string, counts: (attrs: string) => boolean) => {
    // The width of the one taken: null for none yet, 0 for one unsaid.
    let width: number | null = null;
    eachStartTag(body, bodyLower, tag, (attrs) => {
      if (!counts(attrs)) return;
      const src = pictureUrl(attrOf(attrs, "url"), link);
      if (!src) return;
      const wide = Number(attrOf(attrs, "width")) || 0;
      if (width === null || (width > 0 && wide > width)) [found, width] = [src, wide];
    });
  };
  widest("media:content", (attrs) => attrOf(attrs, "medium") === "image" || isImageType(attrOf(attrs, "type")));
  if (!found) widest("media:thumbnail", () => true);
  if (!found && !isAtom)
    eachStartTag(body, bodyLower, "enclosure", (attrs) => (isImageType(attrOf(attrs, "type")) ? take(attrOf(attrs, "url")) : undefined));
  if (!found && isAtom)
    eachStartTag(body, bodyLower, "link", (attrs) =>
      attrOf(attrs, "rel") === "enclosure" && isImageType(attrOf(attrs, "type")) ? take(attrOf(attrs, "href")) : undefined
    );
  if (!found) found = artwork(body, bodyLower, link);
  if (!found && html) found = firstImg(html, link);
  return found;
}

// The first <itunes:image href="…"> in a fragment: an episode's artwork,
// or in a feed's own head the podcast's.
function artwork(xml: string, lower: string, base: string): string {
  let found = "";
  eachStartTag(xml, lower, "itunes:image", (attrs) => {
    found = pictureUrl(attrOf(attrs, "href"), base);
    return found !== "";
  });
  return found;
}

// The first <img>'s address in an entry's HTML body, which a feed often
// carries escaped ("&lt;img src=…"), or in CDATA.
function firstImg(fragment: string, link: string): string {
  let html = unwrapCdata(fragment);
  if (!/<img[\s>]/i.test(html) && /&lt;img[\s&]/i.test(html)) html = decodeEntities(html);
  let found = "";
  eachStartTag(html, asciiLower(html), "img", (attrs) => {
    // A counter's pixel (width="1"), never a story's picture.
    if (["width", "height"].some((d) => /^\d+$/.test(attrOf(attrs, d).trim()) && Number(attrOf(attrs, d)) < 50)) return false;
    found = pictureUrl(attrOf(attrs, "src"), link);
    return found !== "";
  });
  return found;
}

function parseDate(raw: string | null): number | null {
  if (!raw) return null;
  const t = Date.parse(textContent(raw));
  return Number.isNaN(t) ? null : t;
}

// What's kept of an entry's body is two things (#1428). The story list, which
// every board and the Reading page are drawn from, has a plain-text snippet,
// clipped to a character budget here on the server, and a flag. The full text
// is kept beside it in the server's cache (FeedText), within the caps below,
// for someone to open that one story, and never rides along in a list or a
// page. A snippet is cut on a word boundary when one is near, with an
// ellipsis marking the cut.
const SUMMARY_MAX_CHARS = 200;
function clipSummary(text: string): string {
  if (text.length <= SUMMARY_MAX_CHARS) return text;
  const cut = text.slice(0, SUMMARY_MAX_CHARS + 1);
  const space = cut.lastIndexOf(" ");
  const clipped =
    space > SUMMARY_MAX_CHARS - 40 ? cut.slice(0, space) : cut.slice(0, SUMMARY_MAX_CHARS);
  return `${clipped.trimEnd()}…`;
}

// A story's text, and one feed's in all, in bytes: past the first a story is
// cut short, and past the second it isn't kept, so a feed can't fill the
// server's memory. Only as many stories as the Reading page lists have
// theirs kept. Exported for the tests.
export const MAX_TEXT_BYTES = 100 * 1024;
export const MAX_FEED_TEXT_BYTES = 1024 * 1024;

// What a body has of its story. An element that's there for the full text
// (content:encoded, Atom's content) is no snippet once it says more than the
// card's own does. RSS's description and Atom's summary are more often one, so
// they have to be as long as an article. How it ends tells the rest
// (lib/feed-excerpt.ts).
type Body = { text: string; html: boolean; only: boolean };
const wordsOf = (body: Body): string => (body.html ? htmlText(body.text) : body.text.trim());
function carried(body: Body, link: string): { as: Carried; length: number } {
  const words = wordsOf(body);
  return { as: words.length > (body.only ? SUMMARY_MAX_CHARS : 1_000) ? carriedAs(body, words, link, htmlText) : "excerpt", length: words.length };
}

// A comic's feed often has its picture and not a word, and that's all of it
// (#1430). None of an entry's bodies may have words then. A picture that's a
// link leads to the rest, and one said to be small is a sign for it.
const LEAST_WIDE = 400;
function pictureAlone(bodies: readonly (Body | null)[], link: string): Body | null {
  const all = bodies.filter((b) => b !== null);
  if (all.some((b) => b.text.length > MAX_TEXT_BYTES || wordsOf(b) !== "")) return null;
  const isOne = ({ text, html }: Body): boolean => {
    if (!html) return false;
    const lower = asciiLower(text);
    let linked = false;
    eachStartTag(text, lower, "a", () => (linked = true));
    let large = false;
    eachStartTag(text, lower, "img", (attrs) => {
      const width = attrOf(attrs, "width").trim();
      return (large = pictureUrl(attrOf(attrs, "src"), link) !== "" && !(/^\d+$/.test(width) && Number(width) < LEAST_WIDE));
    });
    return large && !linked;
  };
  return all.find(isOne) ?? null;
}

// The entry's body that has the most of its story, as it's kept: the first
// that's plainly whole, or the longest of those that may be. Null when all are
// excerpts or the feed has no room left. `said`: how long what's in the element
// for the full text is, when it has one.
function keepText(bodies: (Body | null)[], link: string, room: number, lang: string): { text: FeedText | null; said?: number } {
  const all = bodies
    .filter((b) => b !== null)
    // A character is a byte at least, so no more than this can be kept.
    .map((b) => ({ ...b, whole: b.text.length, text: b.text.slice(0, MAX_TEXT_BYTES) }))
    .map((b) => ({ ...b, ...carried(b, link) }));
  const lengths = all.filter((b) => b.only && b.length > 0).map((b) => b.length);
  const said = lengths.length > 0 ? { said: Math.max(...lengths) } : {};
  const worth = all.filter((b) => b.as !== "excerpt");
  const body = worth.find((b) => b.as === "whole") ?? worth.sort((a, b) => b.length - a.length)[0];
  const says = lang ? { lang } : {};
  if (!body) {
    const alone = pictureAlone(bodies, link);
    const kept = alone && Buffer.from(alone.text);
    return { text: kept && kept.length <= Math.min(room, MAX_TEXT_BYTES) ? { body: kept, html: true, picture: true, ...says } : null, ...said };
  }
  const bytes = Buffer.from(body.text);
  let end = Math.min(bytes.length, MAX_TEXT_BYTES);
  // Not in the middle of a character.
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
  if (end > room) return { text: null, ...said };
  const cut = end < bytes.length || body.text.length < body.whole;
  const start = body.as === "whole" ? {} : { start: body.as === "start" ? ("surely" as const) : ("maybe" as const) };
  return { text: { body: cut ? Buffer.from(bytes.subarray(0, end)) : bytes, html: body.html, ...(cut ? { cut } : {}), ...says, ...start }, ...said };
}

// What only shows across a feed's stories. A feed that has nothing but
// summaries where whole texts go carries none. And a picture with no words is
// all of it in a comic's feed, where every story is one; in another it may be
// what's left of an article.
function compared({ feed, texts }: ParsedFeed, lengths: readonly number[]): ParsedFeed {
  const summaries = sendsSummaries(lengths);
  // Those looked at for a text, that is.
  const looked = feed.items.slice(0, READING_PER_FEED);
  const isComic = looked.filter((i) => i.full === "picture").length >= looked.length * 0.8;
  for (const item of looked) {
    const text = texts.get(readingKey(item));
    if (!text || !item.full) continue;
    if (text.picture && !isComic) text.start = "maybe";
    if (text.picture || !summaries) continue;
    delete item.full;
    texts.delete(readingKey(item));
  }
  return { feed, texts };
}

// Markup a feed carries: in CDATA or as it is, or escaped once more for the
// XML, which is undone first.
function carriedHtml(fragment: string): string {
  const html = unwrapCdata(fragment);
  return /<[a-z/!]/i.test(html) ? html : decodeOnce(html);
}

// Atom's <content>, by the type it says: HTML escaped, XHTML as it is, or
// plain text. One that's something else (a picture, a page elsewhere) is none.
function atomBody(content: { attrs: string; inner: string } | null): Body | null {
  if (!content) return null;
  const type = attrOf(content.attrs, "type").trim().toLowerCase() || "text";
  if (["html", "text/html", "xhtml", "application/xhtml+xml"].includes(type)) return { text: carriedHtml(content.inner), html: true, only: true };
  if (type !== "text" && !type.startsWith("text/")) return null;
  // Text by its type, which a feed often says, or leaves unsaid, of markup.
  const text = decodeOnce(unwrapCdata(content.inner));
  return { text, html: /<(?:p|div|br|a|img|ul|ol|h\d)[\s/>]/i.test(text), only: true };
}

// A language as a feed or a page names it ("en-us"), or "" for what isn't one.
export function langOf(raw: string): string {
  const lang = raw.trim().replaceAll("_", "-");
  return lang.length <= 35 && /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i.test(lang) ? lang : "";
}

// Who wrote an entry, by name and never an email address: Atom's
// <author><name>, RSS's <dc:creator>, or its <author>, "a@b.example (Name)".
const MAX_AUTHOR = 100;
function authorName(raw: string): string {
  const name = (/\(([^()]+)\)\s*$/.exec(raw)?.[1] ?? raw).trim();
  return name.includes("@") || name.length > MAX_AUTHOR ? "" : name;
}
function atomAuthor(xml: string, lower: string): string {
  const author = firstTag(xml, lower, "author");
  return author === null ? "" : authorName(titleText(firstTag(author, asciiLower(author), "name") ?? ""));
}

// How many entries a parse reads before stopping. Feeds run newest-first and
// a card shows at most a couple of dozen items, so the rest of a huge feed is
// never looked at, let alone kept. Exported for the test.
export const MAX_FEED_ENTRIES = 200;

// Parse an RSS 2.0 or Atom document into a Feed. Entries missing a title are
// dropped (there'd be nothing to show); order is preserved (feeds put newest
// first — re-sorting would misorder feeds without dates).
export function readXmlFeed(xml: string): ParsedFeed {
  const lower = asciiLower(xml);
  const items: FeedItem[] = [];
  const texts = new Map<string, FeedText>();
  const lengths: number[] = [];
  let room = MAX_FEED_TEXT_BYTES;
  let firstEntryIndex = xml.length;
  // One forward scan for each entry tag, so a feed of one kind never rescans
  // for the other: the next <item> and <entry> are looked up again only once
  // the parse has moved past them.
  let lang = "";
  let nextItem = openTag(lower, "item", 0);
  let nextEntry = openTag(lower, "entry", 0);
  let pos = 0;
  let read = 0;
  while (read < MAX_FEED_ENTRIES) {
    if (nextItem && nextItem[0] < pos) nextItem = openTag(lower, "item", pos);
    if (nextEntry && nextEntry[0] < pos) nextEntry = openTag(lower, "entry", pos);
    const isAtom = !nextItem || (nextEntry !== null && nextEntry[0] < nextItem[0]);
    const open = isAtom ? nextEntry : nextItem;
    if (!open) break;
    const tag = isAtom ? "entry" : "item";
    const close = closeTag(lower, tag, open[1]);
    if (!close) {
      // No complete element of this kind remains; the other kind may still
      // have some.
      if (isAtom) nextEntry = null;
      else nextItem = null;
      continue;
    }
    read++;
    if (read === 1) {
      firstEntryIndex = open[0];
      lang = feedLang(xml.slice(0, firstEntryIndex), lower.slice(0, firstEntryIndex));
    }
    const body = xml.slice(open[1], close[0]);
    const bodyLower = lower.slice(open[1], close[0]);
    pos = close[1];
    const title = titleText(firstTag(body, bodyLower, "title") ?? "");
    if (!title) continue;
    const url = isAtom
      ? atomLink(body, bodyLower)
      : httpOnly(textContent(firstTag(body, bodyLower, "link") ?? ""));
    const publishedAt =
      parseDate(firstTag(body, bodyLower, "pubDate")) ??
      parseDate(firstTag(body, bodyLower, "published")) ??
      parseDate(firstTag(body, bodyLower, "updated")) ??
      parseDate(firstTag(body, bodyLower, "dc:date"));
    // The entry body: <description> (RSS) / <summary>, else <content> (Atom),
    // reduced to clipped plain text by the same textContent pipeline as the
    // title — the no-HTML guarantee holds for summaries too.
    const content = isAtom ? firstElement(body, bodyLower, "content") : null;
    const encoded = isAtom ? null : firstTag(body, bodyLower, "content:encoded");
    const bodyHtml = isAtom
      ? firstTag(body, bodyLower, "summary") ?? content?.inner ?? null
      : firstTag(body, bodyLower, "description");
    const summary = clipSummary(bodyText(bodyHtml ?? ""));
    const image = entryImage(
      body,
      bodyLower,
      isAtom,
      url,
      (bodyHtml ?? "") + (encoded ?? "")
    );
    // The full text comes first from what's meant for it, where the snippet
    // comes from what's meant for that.
    const short = isAtom ? atomBody(firstElement(body, bodyLower, "summary")) : null;
    const bodies = isAtom
      ? [atomBody(content), short && { ...short, only: false }]
      : [encoded, bodyHtml].map((b, n): Body | null => (b === null ? null : { text: carriedHtml(b), html: true, only: n === 0 }));
    const saidIn = langOf(attrOf(content?.attrs ?? "", "xml:lang")) || lang;
    const { text = null, said = 0 } = items.length < READING_PER_FEED ? keepText(bodies, url, room, saidIn) : {};
    if (said) lengths.push(said);
    const author = isAtom
      ? atomAuthor(body, bodyLower)
      : authorName(titleText(firstTag(body, bodyLower, "dc:creator") ?? "")) || authorName(titleText(firstTag(body, bodyLower, "author") ?? ""));
    const item: FeedItem = {
      title,
      url,
      publishedAt,
      ...(summary && summary !== title ? { summary } : {}),
      ...(image ? { image } : {}),
      ...(isVideoPage(url) || hasVideo(body, bodyLower, isAtom) ? { video: true } : {}),
      ...(author ? { author } : {}),
      ...(saidIn ? { lang: saidIn } : {}),
      ...(text ? { full: text.picture ? "picture" : true } : {}),
    };
    items.push(item);
    const key = readingKey(item);
    if (text && !texts.has(key)) {
      texts.set(key, text);
      room -= text.body.length;
    }
  }
  // The feed's own title: the first <title> that appears before any entry
  // (entries have titles too, so position matters).
  const head = xml.slice(0, firstEntryIndex);
  const headLower = lower.slice(0, firstEntryIndex);
  const title = titleText(firstTag(head, headLower, "title") ?? "");
  // A podcast's artwork stands in for an episode with no picture of its
  // own (#1147), as a podcast app shows it.
  const show = artwork(head, headLower, "");
  if (show) for (const item of items) item.image ??= show;
  // An Atom feed's own author is each entry's that names none.
  const everyones = atomAuthor(head, headLower);
  if (everyones) for (const item of items) item.author ??= everyones;
  return compared({ feed: { title, items }, texts }, lengths);
}

export const parseFeed = (xml: string): Feed => readXmlFeed(xml).feed;

// The language a feed's own head says it's in: RSS's <language>, or the
// xml:lang of its root.
function feedLang(head: string, lower: string): string {
  const said = langOf(textContent(firstTag(head, lower, "language") ?? ""));
  if (said) return said;
  const root = openTag(lower, "feed", 0) ?? openTag(lower, "rss", 0);
  return root ? langOf(attrOf(head.slice(root[0], root[1]), "xml:lang")) : "";
}

// Parse a JSON Feed (jsonfeed.org) document into a Feed, or null when the
// body isn't one — no version marker, not JSON, not an object. Items map to
// the same shape and guarantees as the XML path: whitespace-collapsed plain
// titles (JSON Feed titles are plain text by spec — no entity decoding, so a
// literal "&amp;" stays as written), http(s)-only links, entries without a
// title dropped. Exported for unit testing.
export const parseJsonFeed = (body: string): Feed | null => readJsonFeed(body)?.feed ?? null;
export function readJsonFeed(body: string): ParsedFeed | null {
  if (!body.trimStart().startsWith("{")) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof doc !== "object" || doc === null) return null;
  const d = doc as { version?: unknown; title?: unknown; items?: unknown; language?: unknown; author?: unknown; authors?: unknown };
  if (
    typeof d.version !== "string" ||
    !d.version.startsWith("https://jsonfeed.org/version/")
  ) {
    return null;
  }
  const plain = (v: unknown): string =>
    typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  // `authors`, or the older `author`, of the feed or of a story.
  const authorOf = (of: { author?: unknown; authors?: unknown }): string => {
    const names = [...(Array.isArray(of.authors) ? of.authors : []), of.author].flatMap((a) => (typeof a === "object" && a !== null && "name" in a ? [authorName(plain(a.name))] : []));
    return names.find((n) => n !== "") ?? "";
  };
  const everyones = authorOf(d);
  const items: FeedItem[] = [];
  const texts = new Map<string, FeedText>();
  const lengths: number[] = [];
  let room = MAX_FEED_TEXT_BYTES;
  const list = Array.isArray(d.items) ? d.items.slice(0, MAX_FEED_ENTRIES) : [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const it = raw as {
      title?: unknown;
      url?: unknown;
      date_published?: unknown;
      summary?: unknown;
      content_text?: unknown;
      content_html?: unknown;
      image?: unknown;
      banner_image?: unknown;
      language?: unknown;
      author?: unknown;
      authors?: unknown;
      attachments?: unknown;
    };
    const title = plain(it.title);
    if (!title) continue;
    const url = typeof it.url === "string" ? httpOnly(it.url) : "";
    const t =
      typeof it.date_published === "string" ? Date.parse(it.date_published) : NaN;
    const publishedAt = Number.isNaN(t) ? null : t;
    // The entry body: summary, else content_text (both plain by spec), else
    // content_html stripped to text through the XML path's pipeline.
    const summary = clipSummary(
      plain(it.summary) ||
        plain(it.content_text) ||
        (typeof it.content_html === "string" ? htmlText(it.content_html) : "")
    );
    // Its picture: `image`, else `banner_image`, else the first <img> in
    // its HTML.
    const image =
      (typeof it.image === "string" ? pictureUrl(it.image, url) : "") ||
      (typeof it.banner_image === "string" ? pictureUrl(it.banner_image, url) : "") ||
      (typeof it.content_html === "string" ? firstImg(it.content_html, url) : "");
    const bodies = [it.content_html, it.content_text].map((b, n): Body | null => (typeof b === "string" ? { text: b, html: n === 0, only: true } : null));
    const saidIn = langOf(plain(it.language)) || langOf(plain(d.language));
    const { text = null, said = 0 } = items.length < READING_PER_FEED ? keepText([...bodies, { text: plain(it.summary), html: false, only: false }], url, room, saidIn) : {};
    if (said) lengths.push(said);
    const author = authorOf(it) || everyones;
    const isVideo = isVideoPage(url) || (Array.isArray(it.attachments) && it.attachments.some((a) => isVideoType(plain((a as { mime_type?: unknown } | null)?.mime_type))));
    const item: FeedItem = {
      title,
      url,
      publishedAt,
      ...(summary && summary !== title ? { summary } : {}),
      ...(image ? { image } : {}),
      ...(isVideo ? { video: true } : {}),
      ...(author ? { author } : {}),
      ...(saidIn ? { lang: saidIn } : {}),
      ...(text ? { full: text.picture ? "picture" : true } : {}),
    };
    items.push(item);
    const key = readingKey(item);
    if (text && !texts.has(key)) {
      texts.set(key, text);
      room -= text.body.length;
    }
  }
  return compared({ feed: { title: plain(d.title), items }, texts }, lengths);
}

// The MIME types a feed autodiscovery <link> advertises.
const FEED_LINK_TYPES = /application\/(rss\+xml|atom\+xml|feed\+json)/i;

// Scan an HTML document for feed autodiscovery links — the rel="alternate"
// <link>s whose type is an RSS / Atom / JSON-feed MIME — and return the feed
// URLs they reference, resolved absolute against the page and limited to
// http(s). Deduped, document order preserved, bounded. Lets the admin paste a
// plain site URL and be offered its actual feed. Exported for unit testing.
export function discoverFeedLinks(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  eachStartTag(html, asciiLower(html), "link", (raw) => {
    // A self-closing tag's "/" is not an attribute.
    const attrs = raw.endsWith("/") ? raw.slice(0, -1) : raw;
    const type = /type\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? "";
    if (!FEED_LINK_TYPES.test(type)) return;
    // Autodiscovery links are rel="alternate"; tolerate a missing rel but skip
    // an unrelated one (e.g. an Atom service document's rel="edit").
    const rel = /rel\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] ?? "";
    if (rel && !/\balternate\b/i.test(rel)) return;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!href) return;
    let resolved: string;
    try {
      resolved = new URL(decodeEntities(href), baseUrl).href;
    } catch {
      return;
    }
    if (!/^https?:\/\//i.test(resolved) || seen.has(resolved)) return;
    seen.add(resolved);
    out.push(resolved);
    return out.length >= MAX_FEED_URLS;
  });
  return out;
}

// --- Fetch + cache (server-only) ---

const FEED_TIMEOUT_MS = 6000;
const FEED_CACHE_TTL_MS = 5 * 60_000;
// Cap the fetched body — the fetch is reachable from anonymous home-page loads.
const FEED_MAX_BYTES = 3 * 1024 * 1024;

// Parsed-feed cache keyed by URL, like the calendar's — the homepage is
// force-dynamic, so without it every render would block on the third party.
// Stale-while-revalidate with one in-flight refetch per URL (lib/swr-cache.ts).
// The value keeps the response's ETag / Last-Modified so revalidations can be
// conditional — a 304 just re-arms the TTL without re-downloading the body.
// `texts` never leaves this module but one at a time, through storyText.
type FeedCacheValue = ParsedFeed & {
  etag?: string;
  lastModified?: string;
};
// Last fetch outcome per URL — read-only diagnostics for the admin's RSS
// settings ("OK · 12 entries · 3 min ago" / "HTTP 500 · 2 h ago"). Recorded
// by every cache refresh, so it fills in as the home page actually fetches.
export type FeedHealth = {
  ok: boolean;
  // Entry count of the last good parse (present when ok).
  count?: number;
  // Why the last fetch failed (present when not ok).
  error?: string;
  // When the outcome was recorded (epoch ms).
  at: number;
};

const feeds = swrCache<FeedCacheValue>("feed", FEED_CACHE_TTL_MS);
// When a URL's cold load fails, the next render doesn't fetch it again: the
// failure is remembered for a minute (#393), so a feed that is down or
// unreadable costs one download a minute instead of one per page view. Only
// the cold path looks here; a URL with a cached parse refreshes in the
// background anyway.
const FEED_FAILURE_TTL_MS = 60_000;
const feedFailures = globalSingleton(
  "__ctrlcenterFeedFailures",
  () => new Map<string, number>()
);
const feedHealthMap = globalSingleton(
  "__ctrlcenterFeedHealth",
  () => new Map<string, FeedHealth>()
);

// Snapshot of every recorded outcome, keyed by feed URL, for the admin
// health endpoint.
export function getFeedHealth(): Record<string, FeedHealth> {
  return Object.fromEntries(feedHealthMap);
}

// GET a URL (time-boxed, size-capped) and parse it as a feed, or say why not.
// When the caller has cached validators the request is conditional
// (If-None-Match / If-Modified-Since) and an unchanged body comes back as
// `notModified` with no feed — the caller keeps its parse. A fresh body's own
// ETag / Last-Modified ride along for the next revalidation.
type FeedFetchResult = {
  feed: Feed | null;
  texts?: ParsedFeed["texts"];
  error: string | null;
  notModified?: boolean;
  etag?: string;
  lastModified?: string;
  // Feed URLs autodiscovered from the body when it was an HTML page, not a
  // feed — used by the admin probe to offer to fill the row.
  discovered?: string[];
};
// Whether an RSS or Atom document never closes its root element. One look
// for each tag, never a scan from every opening one (#393): the text is
// outside text, up to FEED_MAX_BYTES of it.
function cutShort(text: string): boolean {
  if (/<\/(rss|feed|rdf:RDF)\s*>/i.test(text)) return false;
  const root = text.search(/<(rss|feed|rdf:RDF)[\s>]/i);
  const end = text.indexOf(">", root);
  return end === -1 || text[end - 1] !== "/";
}

async function requestFeed(
  target: string,
  validators?: { etag?: string; lastModified?: string }
): Promise<FeedFetchResult> {
  // One that answers, and not with a feed.
  const unread = (error: string, more: Partial<FeedFetchResult> = {}): FeedFetchResult => {
    readFailed("feed", target, new Error(error), target);
    return { feed: null, error, ...more };
  };
  const read = (result: FeedFetchResult): FeedFetchResult => {
    readAnswered("feed", target, target);
    return result;
  };
  try {
    const headers: Record<string, string> = {
      Accept: "application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml, text/xml, */*",
    };
    if (validators?.etag) headers["If-None-Match"] = validators.etag;
    if (validators?.lastModified)
      headers["If-Modified-Since"] = validators.lastModified;
    const res = await fetchFollowing(target, { headers }, FEED_TIMEOUT_MS);
    if (res.status === 304)
      return read({ feed: null, error: null, notModified: true });
    if (!res.ok) return unread(`HTTP ${res.status}`);
    const text = await readCapped(res, FEED_MAX_BYTES);
    if (text === null) return unread("Response too large");
    const json = readJsonFeed(text);
    const parsed = json ?? (/<(rss|feed|rdf:RDF)[\s>]/i.test(text) ? readXmlFeed(text) : null);
    if (!parsed)
      return unread("Not an RSS, Atom, or JSON feed", { discovered: discoverFeedLinks(text, target) });
    const { feed, texts } = parsed;
    if (feed.items.length === 0)
      // One cut short before its first entry ended isn't an empty feed: it
      // couldn't be read (#1145).
      return !json && cutShort(text)
        ? unread("The feed was cut short")
        : read({ feed, error: "Feed has no readable entries" });
    return read({
      feed,
      texts,
      error: null,
      etag: res.headers.get("etag") ?? undefined,
      lastModified: res.headers.get("last-modified") ?? undefined,
    });
  } catch (e) {
    readFailed("feed", target, e, target);
    return { feed: null, error: e instanceof RedirectRefused ? REDIRECT_REFUSED : (failureReason(e) ?? COULDNT_CONNECT) };
  }
}

// Revalidate one URL for the cache, recording the outcome in the health map.
// A 304 returns the previous value unchanged, which re-arms its TTL without
// re-downloading or re-parsing the body. Only a good parse replaces the entry —
// a failure returns undefined, so the last good one keeps serving
// (stale-on-failure). Never throws (requestFeed never throws).
async function loadFeed(
  target: string,
  prev: SwrEntry<FeedCacheValue> | undefined
): Promise<FeedCacheValue | undefined> {
  const result = await requestFeed(target, prev?.value);
  const at = Date.now();
  if (result.notModified) {
    if (!prev) return undefined;
    feedFailures.delete(target);
    feedHealthMap.set(target, {
      ok: true,
      count: prev.value.feed.items.length,
      at,
    });
    return prev.value;
  }
  if (result.feed && result.feed.items.length > 0) {
    feedFailures.delete(target);
    feedHealthMap.set(target, { ok: true, count: result.feed.items.length, at });
    return {
      feed: result.feed,
      texts: result.texts ?? new Map(),
      etag: result.etag,
      lastModified: result.lastModified,
    };
  }
  feedHealthMap.set(target, {
    ok: false,
    error: result.error ?? "Unreadable feed",
    at,
  });
  // A feed that answers with no entries was read, and is empty (#883): kept
  // as that, so a card can tell it from one that can't be read, unless an
  // earlier parse with entries is still there to serve.
  if (result.feed && !prev?.value.feed.items.length) {
    feedFailures.delete(target);
    return { feed: result.feed, texts: new Map() };
  }
  feedFailures.set(target, at);
  return undefined;
}

// Fetch + parse one feed, cached for a few minutes; `cap` limits the items so a
// single feed can't crowd out the others in the merge. Stale-while-revalidate:
// an existing cache entry — even an expired one — is served immediately, with
// the refetch running behind the response; only a cold cache blocks the
// render on the network. Returns null for a non-http(s) URL or when nothing
// has ever resolved. Never throws.
async function fetchOneFeed(url: string, cap: number): Promise<Feed | null> {
  const target = url.trim();
  if (!/^https?:\/\//i.test(target)) return null;
  if (!feeds.peek(target)) {
    const failedAt = feedFailures.get(target);
    if (failedAt !== undefined && Date.now() - failedAt < FEED_FAILURE_TTL_MS) return null;
  }
  const feed = (await feeds.get(target, (prev) => loadFeed(target, prev)))
    ?.feed;
  if (!feed) return null;
  return { ...feed, items: feed.items.slice(0, cap).map((item) => withFeed(item, target)) };
}

// Merge several parsed feeds into one list, newest-first. Dated items sort by
// publish time descending; an undated item inherits the timestamp of the most
// recent dated item above it in ITS OWN feed (feeds run newest-first), so it
// stays beside its neighbours instead of being dumped at the end. A stable sort
// keeps ties in feed-then-document order. Items sharing a URL (the same story
// carried by overlapping sources) keep only their highest-ranked occurrence —
// deduped after the sort so rank decides, and before the cap so a dropped
// duplicate doesn't shortchange the list; "" is not an identity, so unlinked
// items are exempt. Each item is stamped with its source feed's label only
// when more than one feed contributed, so a single feed shows no redundant
// labels; a feed with no entries contributes nothing. `count` caps the
// result; the title falls back to the first feed's own title. Exported for
// unit testing the interleave.
export function mergeFeeds(
  sources: { feed: Feed; source: string }[],
  count: number
): Feed {
  const label = sources.filter((s) => s.feed.items.length > 0).length > 1;
  type Tagged = { item: FeedItem; effective: number; order: number };
  const tagged: Tagged[] = [];
  let order = 0;
  for (const { feed, source } of sources) {
    // Undated items before any dated one in a newest-first feed seed from the
    // feed's newest dated item, so they rank near their own feed's top rather
    // than jumping ahead of every other feed's real dates. A feed with NO dates
    // at all seeds at -∞, sinking below every dated item (in feed-then-document
    // order) instead of floating to the very top of the merged list.
    let inherited =
      feed.items.find((i) => i.publishedAt !== null)?.publishedAt ??
      Number.NEGATIVE_INFINITY;
    for (const item of feed.items) {
      if (item.publishedAt !== null) inherited = item.publishedAt;
      tagged.push({
        item: label ? withFeed({ ...item, source }, feedOf(item)) : item,
        effective: inherited,
        order: order++,
      });
    }
  }
  tagged.sort((a, b) =>
    a.effective === b.effective ? a.order - b.order : b.effective - a.effective
  );
  const seen = new Set<string>();
  const deduped = tagged.filter(({ item }) => {
    if (item.url === "") return true;
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
  return {
    title: sources[0]?.feed.title ?? "",
    items: deduped.slice(0, count).map((t) => t.item),
  };
}

// Fetch every configured feed URL concurrently and merge them newest-first.
// One slow or dead feed degrades to nothing from that feed rather than emptying
// the widget or delaying the page (each fetch is independently time-boxed and
// cached). `count` caps the merged list. Returns null when no URL is usable or
// none resolved; feeds that were read and have no entries make a feed with
// no items, which isn't one that can't be read (#883). `sources: "always"`
// names each item's feed even when only one has entries, for a view whose
// heading needn't be the feed's name (the kiosk's ambient view, #883): by
// its own title, and not at all where it has none. With several, they're
// labelled as mergeFeeds labels them. Never throws.
// The addresses of a card that are read: trimmed, http(s) only, and no
// more than MAX_FEED_URLS, so a hand-edited or imported config can't make
// the widget an unbounded per-render source of outbound requests.
export function feedTargets(urls: readonly string[]): string[] {
  return urls
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, MAX_FEED_URLS);
}

// The title a card of these feeds is headed with when it has none of its
// own, from what was last read of them; "" before anything was. Fetches
// nothing.
export function knownFeedTitle(urls: readonly string[]): string {
  for (const target of feedTargets(urls)) {
    const read = feeds.peek(target);
    if (read) return read.value.feed.title.trim();
  }
  return "";
}

// Which of a card's feeds a story came from, by the story as fetchFeeds hands
// it out. It's kept here and never on the story, which goes to browsers as it
// is.
const feedsOf = globalSingleton("__ctrlcenterStoryFeeds", () => new WeakMap<FeedItem, string>());
export const feedOf = (item: FeedItem): string | null => feedsOf.get(item) ?? null;
function withFeed(item: FeedItem, feed: string | null): FeedItem {
  if (feed) feedsOf.set(item, feed);
  return item;
}

// A story's full text, from what was last read of its own feed; null when that
// doesn't carry it. Another of the card's may have a story at the same address,
// with a text of its own. Fetches nothing.
export function storyText(item: FeedItem): FeedText | null {
  const feed = feedOf(item);
  return (feed && feeds.peek(feed)?.value.texts.get(readingKey(item))) || null;
}

export async function fetchFeeds(
  urls: string[],
  count: number,
  { sources = "mixed" }: { sources?: "mixed" | "always" } = {}
): Promise<Feed | null> {
  const targets = feedTargets(urls);
  if (targets.length === 0) return null;
  const results = await Promise.all(
    targets.map(async (u) => {
      const feed = await fetchOneFeed(u, count);
      return feed ? { feed, source: feed.title.trim() || hostOf(u) } : null;
    })
  );
  const resolved = results.filter(
    (r): r is { feed: Feed; source: string } => r !== null
  );
  if (resolved.length === 0) return null;
  const merged = mergeFeeds(resolved, count);
  // Empty only because the feeds that would have had entries failed: that's
  // one that can't be read, not a quiet one.
  if (merged.items.length === 0 && resolved.length < targets.length) return null;
  if (sources !== "always") return merged;
  const withEntries = resolved.filter((r) => r.feed.items.length > 0);
  const alone = withEntries.length === 1 ? withEntries[0].feed.title.trim() : "";
  return alone ? { ...merged, items: merged.items.map((item) => ({ ...item, source: alone })) } : merged;
}

// Fresh (uncached) reachability check for the admin's "Test feed" button.
// When the URL is a web page rather than a feed, `discovered` carries the
// feed URL(s) autodiscovered from its <head>, so the UI can offer to fill the
// row instead of just failing. `stories`: how many of those whose text would be
// kept (`of`) have one, and so open here (#1501).
export async function probeFeed(url: string): Promise<{
  ok: boolean;
  count: number;
  stories?: { here: number; of: number };
  title?: string;
  error?: string;
  discovered?: string[];
}> {
  const target = url.trim();
  if (!/^https?:\/\//i.test(target)) {
    return { ok: false, count: 0, error: "URL must start with http(s)" };
  }
  const { feed, error, discovered } = await requestFeed(target);
  if (!feed || error) {
    return {
      ok: false,
      count: 0,
      error:
        discovered && discovered.length > 0
          ? "That's a web page, not a feed — but it links to one"
          : error ?? "Unreadable feed",
      discovered: discovered?.length ? discovered : undefined,
    };
  }
  const looked = feed.items.slice(0, READING_PER_FEED);
  return { ok: true, count: feed.items.length, title: feed.title, stories: { here: looked.filter((i) => i.full).length, of: looked.length } };
}
