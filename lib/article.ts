import { Parser } from "htmlparser2";
import { markHeaders } from "./article-headers";

// A story's text made safe to show (#1429). A feed's HTML, or a page's, is
// outside text: whoever wrote it could put anything in it. Nothing here cleans
// it and passes it on. It's read once, and what's wanted of it is built anew:
// a tree of the few elements below, each with the few attributes it needs,
// which components/reading/ArticleBody.tsx draws as React elements. No HTML
// comes out of this module, and none goes into a page, so there's nothing for
// a browser to read differently from how it was read here.
//
// - An element that isn't on the list is dropped, and its words stay. One
//   whose words aren't for reading (a script, a style, a form's buttons, a
//   drawing) goes with all that's in it.
// - A link and a picture are kept by their address alone: http(s), made
//   absolute against the story's own, with no sign-in in it.
// - A frame or a video becomes a link to the story where it was published.
// - Elements stand only where HTML lets them (a list holds items, a paragraph
//   no blocks), so the browser that reads the page builds the same tree.
// - Its size and its depth are capped: what's past them is cut, and says so.

export type ArticleTag =
  | "p" | "h2" | "h3" | "h4" | "blockquote" | "pre" | "hr" | "br"
  | "ul" | "ol" | "li"
  | "figure" | "figcaption" | "img"
  | "table" | "caption" | "thead" | "tbody" | "tfoot" | "tr" | "th" | "td"
  | "a" | "strong" | "em" | "s" | "code" | "sub" | "sup" | "q";

export type ArticleNode = string | ArticleElement;
export type ArticleElement = {
  tag: ArticleTag;
  // None on an `img`, a `br` or an `hr`.
  children?: ArticleNode[];
  // A link's address.
  href?: string;
  // A picture's address, its words, and the room to keep for it.
  src?: string;
  alt?: string;
  width?: number;
  height?: number;
  // What a link or a picture says of itself besides.
  title?: string;
  // A table's cell.
  colSpan?: number;
  rowSpan?: number;
  // What a header is the header of (lib/article-headers.ts).
  scope?: "col" | "row";
};
// Its blocks, in order. `cut`: there was more than is kept. `partial`: it's
// from a page, and some of what the page has as its article may not be in it.
export type Article = { nodes: ArticleElement[]; cut?: true; partial?: true };

// What's built, and what's read to build it. A long article has some hundreds
// of elements and tens of thousands of characters. Past the last two the
// source is no article, and reading stops before it costs anything. Exported
// for the tests.
export const MAX_ELEMENTS = 4_000;
export const MAX_CHARS = 300_000;
export const MAX_PICTURES = 100;
// How deep a list, a quote or a table may begin. With the parts of one, a
// paragraph and what's inline in it, nothing is deeper than MAX_DEPTH.
const MAX_BLOCKS = 14;
export const MAX_DEPTH = 28;
const MAX_SOURCE_TAGS = 60_000;
const MAX_SOURCE_DEPTH = 256;
// What building it may take, in the elements walked from where one thing goes
// to where the next does. An article's few thousand things take a few of them
// each, however deep they are.
export const MAX_STEPS = 1_000_000;

const MAX_ADDRESS = 2_048;
const MAX_WORDS = 500;

// What each source element becomes.
const BLOCKS: Record<string, ArticleTag> = {
  p: "p", dt: "p", dd: "p",
  h1: "h2", h2: "h2", h3: "h3", h4: "h4", h5: "h4", h6: "h4",
  pre: "pre", listing: "pre",
  blockquote: "blockquote",
  ul: "ul", menu: "ul", dir: "ul", ol: "ol", li: "li",
  figure: "figure", figcaption: "figcaption",
  table: "table", caption: "caption", thead: "thead", tbody: "tbody", tfoot: "tfoot", tr: "tr", th: "th", td: "td",
};
const INLINE: Record<string, ArticleTag> = {
  a: "a",
  strong: "strong", b: "strong",
  em: "em", i: "em", cite: "em", var: "em", dfn: "em",
  s: "s", strike: "s", del: "s",
  code: "code", kbd: "code", samp: "code", tt: "code",
  sub: "sub", sup: "sup", q: "q",
};
// Not kept, but what's in them is a paragraph of its own.
const DIVIDES = new Set([
  "address", "article", "aside", "body", "center", "details", "dialog", "div", "dl", "fieldset", "footer", "form", "head", "header",
  "hgroup", "html", "legend", "main", "nav", "search", "section", "summary",
]);
// Gone with what's in them: code, drawings, what a form is worked by, and
// what a browser shows only in place of something else.
const GONE = new Set([
  "script", "style", "template", "title", "svg", "math", "canvas", "applet", "map", "noframes", "noembed", "frameset", "xmp", "plaintext",
  "button", "select", "option", "optgroup", "datalist", "textarea", "output", "progress", "meter", "rt", "rp",
]);
// What plays or shows something from elsewhere.
const EMBEDS: Record<string, "video" | "audio" | "other"> = { iframe: "other", frame: "other", object: "other", embed: "other", portal: "other", video: "video", audio: "audio", "lite-youtube": "video", "amp-youtube": "video", "lite-vimeo": "video", "amp-vimeo": "video" };
// Where a video in a player's frame is watched, by its own page there: its
// player alone says nothing, or refuses to play, in a tab of its own. `key`: an
// unlisted video's page needs what this parameter of its player's says too.
const PLAYERS: { host: RegExp; path: RegExp; page: string; name: string; key?: string }[] = [
  { host: /(?:^|\.)youtube(?:-nocookie)?\.com$/, path: /^\/embed\/(?!videoseries)([\w-]{6,20})\/?$/, page: "https://www.youtube.com/watch?v=", name: "YouTube" },
  { host: /^player\.vimeo\.com$/, path: /^\/video\/(\d{1,15})\/?$/, page: "https://vimeo.com/", name: "Vimeo", key: "h" },
  { host: /(?:^|\.)dailymotion\.com$/, path: /^\/embed\/video\/(\w{1,20})\/?$/, page: "https://www.dailymotion.com/video/", name: "Dailymotion" },
];
function watchedAt(src: string): { href: string; on: string } | null {
  if (!src) return null;
  const { hostname, pathname, searchParams } = new URL(src);
  for (const { host, path, page, name, key } of PLAYERS) {
    const id = host.test(hostname) && path.exec(pathname)?.[1];
    const said = (key && searchParams.get(key)) ?? "";
    if (id) return { href: `${page}${id}${/^\w{1,40}$/.test(said) ? `/${said}` : ""}`, on: name };
  }
  return null;
}
// Elements that stand for one of those players until a script or a press on
// them has it: whose, from the video's number alone.
const LITE = /^(?:lite|amp)-(youtube|vimeo)$/;
const LITE_AT: Record<string, string> = { youtube: "https://www.youtube.com/embed/", vimeo: "https://player.vimeo.com/video/" };
const VIDEO_HOSTS = /(?:^|\.)(?:youtube(?:-nocookie)?\.com|youtu\.be|vimeo\.com|dailymotion\.com|twitch\.tv)$/;

// A formula, in the words it was written in. A page shows it as a drawing or
// as math of the browser's, and neither can be had here, so its source stands
// in its place, in the line it's in: "x", or x^2 as code. `asMath` takes one
// that says it's one: \\(x\\), $x$, or as Wikipedia has them.
const AS_MATH = /^\s*(?:\\\(([\s\S]+)\\\)|\\\[([\s\S]+)\\\]|\$\$?([^$]+)\$?\$|\{\\(?:display|text)style ([\s\S]+)\})\s*$/;
function asMath(said: string): string | null {
  const found = AS_MATH.exec(said);
  return found ? (found[1] ?? found[2] ?? found[3] ?? found[4] ?? "").trim() : null;
}
// What a drawing is by its address, when nothing else says.
const isDrawing = (type: string | undefined, address: string | undefined): boolean => /^image\//i.test(type?.trim() ?? "") || /^[^?#]*\.(?:svg|png|gif|jpe?g|webp)(?:[?#]|$)/i.test(address ?? "");
const MAX_FORMULA = 2_000;
const MATH_CLASS = /(?:^|[\s_-])(?:math|latex|tex|equation|formula|katex|mathjax)(?:$|[\s_-])/i;
// Math whose parts say nothing in a row: a fraction, a power, a root.
const IN_PARTS = new Set(["mfrac", "msup", "msub", "msubsup", "munder", "mover", "munderover", "mroot", "msqrt", "mtable", "mmultiscripts"]);
// What's written in an element that's a formula or a picture, until it ends.
type Written = { of: Open; has: (key: string) => string | undefined; words: string; tex: string; into: "words" | "tex" | null; parts: boolean };

// Where words may stand as they are, and where only in a paragraph.
const isText = (tag: ArticleTag) => tag === "p" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "pre";
const HOLDS_WORDS = new Set<ArticleTag>(["li", "th", "td", "caption", "figcaption"]);
const HOLDS_BLOCKS = new Set<ArticleTag>(["blockquote", "figure", "li", "th", "td", "figcaption"]);
const OPENS: ReadonlySet<ArticleTag> = new Set(["blockquote", "ul", "ol", "figure", "table"]);
const TABLE_PART = new Set<ArticleTag>(["thead", "tbody", "tfoot"]);
const INLINE_TAGS: ReadonlySet<ArticleTag> = new Set(Object.values(INLINE));
// Whether words go straight in: a paragraph, an item, or bold in either.
const takesWords = (tag: ArticleTag) => isText(tag) || HOLDS_WORDS.has(tag) || INLINE_TAGS.has(tag);
const own = (map: Record<string, ArticleTag>, name: string): ArticleTag | undefined => (Object.hasOwn(map, name) ? map[name] : undefined);

// --- What an attribute may say ---

// An address someone else wrote, as it would be asked for, or "" when it isn't
// one to follow: http(s) alone, whatever it was hidden behind (the URL is
// parsed as a browser parses it, and only what came of that is kept), and
// never with a sign-in, which mostly makes one site's address look like
// another's.
export function webAddress(raw: string | undefined, base: string): string {
  if (!raw || raw.length > MAX_ADDRESS) return "";
  try {
    const url = new URL(raw, base || undefined);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return "";
    return url.href.length > MAX_ADDRESS ? "" : url.href;
  } catch {
    return "";
  }
}

const words = (raw: string | undefined): string => clean(raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_WORDS);
const whole = (raw: string | undefined, max: number): number | undefined => {
  const m = /^\s*(\d{1,6})(?:\.\d{1,20})?(?:px)?\s*$/i.exec(raw ?? "");
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= max ? n : undefined;
};
// Control characters, and the two that turn what follows them back to front.
const clean = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f\u202d\u202e\ufffe\uffff]/g, "");

// The picture a `srcset` has for a column of text: the narrowest that's still
// sharp there on a dense screen, else the widest; by density, the best up to
// twice. "" when it has none that can be used.
const SHARP_WIDTH = 1_200;
const MAX_CANDIDATES = 40;
export function pickSize(srcset: string | undefined, base: string): string {
  const s = srcset ?? "";
  let best = { url: "", size: 0, by: "" };
  const better = (size: number, by: string) => {
    if (!best.url) return true;
    const enough = by === "w" ? SHARP_WIDTH : 2;
    return by === best.by && (best.size < enough ? size > best.size : size >= enough && size < best.size);
  };
  let at = 0;
  for (let n = 0; n < MAX_CANDIDATES && at < s.length; n++) {
    while (at < s.length && /[\s,]/.test(s[at])) at++;
    const from = at;
    while (at < s.length && !/\s/.test(s[at])) at++;
    let raw = s.slice(from, at);
    // An address with a comma at its end has nothing said of its size.
    let said = "";
    if (raw.endsWith(",")) raw = raw.replace(/,{1,9}$/, "");
    else {
      const comma = s.indexOf(",", at);
      said = s.slice(at, comma === -1 ? s.length : comma).trim();
      at = comma === -1 ? s.length : comma + 1;
    }
    const m = /^(\d{1,6}(?:\.\d{1,6})?)([wx])$/.exec(said);
    const [size, by] = m ? [Number(m[1]), m[2]] : [1, "x"];
    if (said && !m) continue;
    const url = webAddress(raw, base);
    if (url && better(size, by)) best = { url, size, by };
  }
  return best.url;
}

// --- The tree ---

// An element of the source that's open. `at` is what it is there; a `gone` one
// takes all that's in it with it.
type Open = { name: string; at: ArticleTag | null; kind: "block" | "inline" | "divides" | "through"; gone: boolean; attrs?: Partial<ArticleElement> };
// One step of the way to where something is put. The same `of` and tag are
// the same element, for as long as it's the last one open.
type Step = { of: object; tag: ArticleTag; attrs?: Partial<ArticleElement> };
type Placed = Step & { node: ArticleElement & { children: ArticleNode[] } };
// Where something goes with these open: the way through the blocks and through
// what's inline, and the last element that divides it from the rest. Each is
// worked out once, from the one before it, when an element opens. `words` and
// `picture` are the whole way for one of those, once it was asked for.
type Place = { readonly blocks: readonly Step[]; readonly inline: readonly Step[]; readonly divided: Open | null; words?: readonly Step[]; picture?: readonly Step[] };

class Full extends Error {}

class Builder {
  readonly nodes: ArticleElement[] = [];
  private readonly open: { of: Open; place: Place }[] = [];
  private gone = 0;
  private placed: Placed[] = [];
  private elements = 0;
  private chars = 0;
  private pictures = 0;
  // More pictures than are kept, though all of its words are here.
  isShort = false;
  private tags = 0;
  steps = 0;
  private lastEmbed = "";
  private lastPicture = "";
  private written: Written | null = null;
  private wasMath = false;
  private readonly root = {};
  private readonly bottom: Place = { blocks: [], inline: [], divided: null };

  constructor(private readonly base: string) {}

  start(name: string, attrs: Record<string, string>): void {
    if (++this.tags > MAX_SOURCE_TAGS || this.open.length >= MAX_SOURCE_DEPTH) throw new Full();
    const has = (key: string): string | undefined => (Object.hasOwn(attrs, key) ? attrs[key] : undefined);
    const embed = Object.hasOwn(EMBEDS, name) ? EMBEDS[name] : null;
    // What its author doesn't show isn't shown here.
    // Nor is a formula's drawing in letters, over the formula.
    const hidden = has("hidden") !== undefined || /display\s{0,9}:\s{0,9}none/i.test((has("style") ?? "").slice(0, 2_000)) || (this.wasMath && /(?:^|\s)katex-html(?:\s|$)/.test(has("class") ?? ""));
    const isPicture = name === "object" && isDrawing(has("type"), has("data"));
    const open: Open = { name, at: null, kind: "through", gone: GONE.has(name) || embed !== null || hidden };
    const block = own(BLOCKS, name);
    const inline = own(INLINE, name);
    if (block) [open.at, open.kind] = [block, "block"];
    else if (inline) [open.at, open.kind] = [inline, "inline"];
    else if (DIVIDES.has(name)) open.kind = "divides";
    if (open.gone && ++this.gone === 1 && !hidden) {
      if (name === "math" || isPicture) this.written = { of: open, has, words: "", tex: "", into: "words", parts: false };
      else if (embed) this.embed(embed, name, has);
    } else if (this.written) {
      if (IN_PARTS.has(name)) this.written.parts = true;
      if (/^annotation/.test(name)) this.written.into = /tex/i.test(has("encoding") ?? "") ? "tex" : null;
    }
    if (this.gone > 0) return this.enter(open);
    if (name === "a") {
      const href = webAddress(has("href"), this.base);
      const title = words(has("title"));
      if (href) open.attrs = { href, ...(title ? { title } : {}) };
      else open.kind = "through";
    } else if (block === "td" || block === "th") {
      const [colSpan, rowSpan] = [whole(has("colspan"), 50), whole(has("rowspan"), 200)];
      open.attrs = { ...(colSpan && colSpan > 1 ? { colSpan } : {}), ...(rowSpan && rowSpan > 1 ? { rowSpan } : {}) };
    }
    this.enter(open);
    if (name === "dt") this.enter({ name: "", at: "strong", kind: "inline", gone: false });
    // An empty cell still keeps the others in their columns.
    else if (block === "td" || block === "th") this.goTo(this.place.blocks);
    else if (name === "br") this.lineBreak();
    else if (name === "hr") {
      const way = this.place.blocks.filter((s) => !isText(s.tag));
      fillIn(way);
      if (this.nodes.length > 0) this.put(way, { tag: "hr" });
    } else if (name === "img") this.picture(has);
  }

  end(name: string): void {
    const last = this.open.findLastIndex((o) => o.of.name === name);
    this.step(this.open.length - Math.max(last, 0));
    if (last === -1) return;
    const ended = this.open.splice(last);
    for (const o of ended) if (o.of.gone) this.gone--;
    const written = this.written;
    if (!written) return;
    if (name.startsWith("annotation")) written.into = "words";
    if (!ended.some((o) => o.of === written.of)) return;
    this.written = null;
    if (written.of.name === "math") this.math(written);
    else this.drawing(written);
  }

  // A formula that was math of the browser's: as it was written, or its
  // letters where they say it, or that there was one.
  private math({ has, words: said, tex, parts }: Written): void {
    const source = (has("alttext") || tex).trim();
    if (source) this.formula(asMath(source) ?? source);
    else if (parts) this.text("[formula]");
    else this.text(said.replace(/\s+/g, ""));
    this.wasMath = true;
  }

  // An <object> that's a picture, with what's written in it for who can't see
  // it. One in a line, or marked as such, is a formula.
  private drawing({ has, words: said }: Written): void {
    const alt = words(said) || words(has("aria-label")) || words(has("title"));
    const math = asMath(alt) ?? (alt && MATH_CLASS.test(has("class") ?? "") ? alt : null);
    if (math) return this.formula(math);
    this.picture((key) => (key === "src" ? has("data") : key === "alt" ? alt : key === "srcset" ? undefined : has(key)));
  }

  private formula(source: string): void {
    const said = clean(source).replace(/\s+/g, " ").trim();
    if (said.length > MAX_FORMULA) return this.text("[formula]");
    if (!/[\\^_{}]/.test(said)) return this.text(said);
    this.enter({ name: "", at: "code", kind: "inline", gone: false });
    this.text(said);
    this.open.pop();
  }

  text(raw: string): void {
    const written = this.written;
    if (written?.into && written[written.into].length <= MAX_FORMULA) written[written.into] += raw;
    if (this.gone > 0 || raw === "") return;
    this.wasMath = false;
    let text = clean(raw);
    const way = this.way("words");
    const pre = way.some((s) => s.tag === "pre");
    text = pre ? text.replace(/\r\n?/g, "\n") : text.replace(/[ \t\n\r\f]+/g, " ");
    if (text === "") return;
    if (text === " " && !pre) return this.space(way);
    // The rest of what there's room for, and no more is read.
    const room = MAX_CHARS - this.chars;
    const into = this.goTo(way);
    // A browser leaves out the line's end a <pre> opens with, so none does.
    if (into.length === 0 && !INLINE_TAGS.has(way.at(-1)!.tag)) text = pre ? text.replace(/^\n+/, "") : text.trimStart();
    this.append(into, text.slice(0, room));
    if (text.length > room) throw new Full();
  }

  // Everything that was put somewhere, less what came to nothing.
  finish(): ArticleElement[] {
    return this.nodes.filter(hasContent);
  }

  private step(walked: number): void {
    if ((this.steps += 1 + walked) > MAX_STEPS) throw new Full();
  }

  private get place(): Place {
    return this.open.at(-1)?.place ?? this.bottom;
  }

  private enter(open: Open): void {
    let place = this.place;
    const { blocks, inline, divided } = place;
    this.step(0);
    if (open.kind === "block" && open.at) {
      this.step(blocks.length);
      place = { blocks: wayInto(blocks, open, open.at), inline, divided: open };
    } else if (open.kind === "divides") place = { blocks, inline, divided: open };
    // A link in a link is the inner one; bold in bold is bold.
    else if (open.kind === "inline" && open.at && (open.at === "a" || !inline.some((s) => s.tag === open.at))) {
      this.step(inline.length);
      place = { blocks, inline: [...inline.filter((s) => s.tag !== open.at), { of: open, tag: open.at, ...(open.attrs ? { attrs: open.attrs } : {}) }], divided };
    }
    this.open.push({ of: open, place });
  }

  // The whole way to where words or a picture go: the blocks, a paragraph
  // where they need one, and then what's inline, whatever was in what.
  private way(what: "words" | "picture"): readonly Step[] {
    const place = this.place;
    const known = place[what];
    if (known) return known;
    const { blocks, inline, divided } = place;
    const way = [...blocks];
    if (!way.length || !isText(way.at(-1)!.tag)) {
      fillIn(way);
      const holder = way.at(-1);
      const asItIs = holder && (HOLDS_WORDS.has(holder.tag) ? divided === holder.of || divided?.kind !== "divides" : what === "picture" && holder.tag === "figure");
      if (!asItIs) way.push({ of: divided ?? this.root, tag: "p" });
    }
    return (place[what] = [...way, ...inline]);
  }

  // How much of `way` is still open, from the top.
  private shared(way: readonly Step[]): number {
    let n = 0;
    while (n < way.length && n < this.placed.length && way[n].of === this.placed[n].of && way[n].tag === this.placed[n].tag) n++;
    this.step(n);
    return n;
  }

  // The children of the element at the end of `way`, which is opened as far
  // as it isn't.
  private goTo(way: readonly Step[]): ArticleNode[] {
    this.placed.length = this.shared(way);
    for (let n = this.placed.length; n < way.length; n++) {
      const step = way[n];
      // A list straight in a list is the last item's.
      const before = this.placed.at(-1)?.node.children.at(-1);
      const nested = way[n + 1]?.tag === "ul" || way[n + 1]?.tag === "ol";
      if (step.tag === "li" && step.of === way[n - 1]?.of && nested && typeof before === "object" && before.tag === "li" && before.children) {
        this.placed.push({ ...step, node: { ...before, children: before.children } });
        continue;
      }
      const node = { tag: step.tag, ...step.attrs, children: [] };
      this.add(node);
      this.placed.push({ ...step, node });
    }
    this.lastEmbed = "";
    return this.placed.at(-1)?.node.children ?? this.nodes;
  }

  private add(node: ArticleElement): void {
    if (++this.elements > MAX_ELEMENTS) throw new Full();
    const into: ArticleNode[] = this.placed.at(-1)?.node.children ?? this.nodes;
    into.push(node);
  }

  private put(way: readonly Step[], node: ArticleElement): void {
    this.goTo(way);
    this.add(node);
  }

  private append(into: ArticleNode[], text: string): void {
    const last = into.length - 1;
    this.chars += text.length;
    if (typeof into[last] === "string") into[last] += text;
    else if (text) into.push(text);
  }

  // A space on its own goes in what's open and never opens anything: between
  // two blocks it's only how the source was laid out.
  private space(way: readonly Step[]): void {
    const shared = this.shared(way);
    const into = this.placed[shared - 1];
    const last = into?.node.children.at(-1);
    if (!into || !takesWords(into.tag) || last === undefined || (typeof last === "string" ? last.endsWith(" ") : !INLINE_TAGS.has(last.tag) && last.tag !== "img")) return;
    this.placed.length = shared;
    this.append(into.node.children, " ");
  }

  // A line's end, in what's open. Two together end the paragraph, as old
  // pages have it.
  private lineBreak(): void {
    const way = this.way("words");
    if (way.some((s) => s.tag === "pre")) return this.text("\n");
    const shared = this.shared(way);
    const into = this.placed[shared - 1];
    const last = into?.node.children.at(-1);
    if (!into || !takesWords(into.tag) || last === undefined) return;
    if (typeof last === "object" && last.tag === "br") {
      const paragraph = this.placed.findIndex((s) => s.tag === "p");
      if (paragraph === -1) return;
      into.node.children.pop();
      this.placed.length = paragraph;
      return;
    }
    this.placed.length = shared;
    this.add({ tag: "br" });
  }

  private picture(has: (key: string) => string | undefined): void {
    const [width, height] = [whole(has("width"), 10_000), whole(has("height"), 10_000)];
    // A counter's pixel, never a picture.
    if ([has("width"), has("height")].some((v) => /^\s*[0-2](?:px)?\s*$/i.test(v ?? ""))) return;
    const alt = words(has("alt"));
    // An emoji a site draws as a picture is the emoji.
    if (alt.length <= 16 && /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]*$/u.test(alt)) return this.text(alt);
    const math = asMath(alt);
    if (math) return this.formula(math);
    const src = pickSize(has("srcset"), this.base) || webAddress(has("src"), this.base);
    // Once more for a browser without scripts, it's the same picture.
    if (!src || src === this.lastPicture) return;
    this.lastPicture = src;
    if (++this.pictures > MAX_PICTURES) {
      this.isShort = true;
      return;
    }
    const title = words(has("title"));
    this.put(this.way("picture"), { tag: "img", src, alt, ...(width ? { width } : {}), ...(height ? { height } : {}), ...(title && title !== alt ? { title } : {}) });
  }

  // A frame or a player: a line that leads to the story where it can be seen.
  private embed(kind: "video" | "audio" | "other", name: string, has: (key: string) => string | undefined): void {
    if ([has("width"), has("height")].some((v) => /^\s*[0-2](?:px)?\s*$/i.test(v ?? ""))) return;
    const lite = LITE.exec(name)?.[1];
    const src = webAddress(lite ? LITE_AT[lite] + encodeURIComponent(has("videoid") ?? has("data-videoid") ?? "") : (has("src") ?? has("data")), this.base);
    if (kind === "other" && !src) return;
    const watched = watchedAt(src);
    const href = watched?.href ?? webAddress(this.base, "");
    if (!href) return;
    const site = watched?.on ?? new URL(href).hostname.replace(/^www\./, "");
    const video = kind === "video" || (src !== "" && VIDEO_HOSTS.test(new URL(src).hostname));
    const says = video ? `Watch the video on ${site}` : kind === "audio" ? `Listen to it on ${site}` : `See what\u2019s shown here on ${site}`;
    if (says + href === this.lastEmbed) return;
    const way = this.place.blocks.filter((s) => !isText(s.tag));
    fillIn(way);
    this.put([...way, { of: {}, tag: "p" }], { tag: "a", href, children: [says] });
    this.placed.length = way.length;
    this.lastEmbed = says + href;
  }
}

// The way through the blocks with one more open, as HTML would have them: a
// paragraph ends where a block begins, and a list's or a table's missing parts
// are there.
function wayInto(blocks: readonly Step[], open: Open, tag: ArticleTag): readonly Step[] {
  const step: Step = { of: open, tag, ...(open.attrs ? { attrs: open.attrs } : {}) };
  const within = blocks.at(-1)?.tag;
  // A paragraph in a heading is it, and any other block ends one.
  if (tag === "p" && within && isText(within)) return blocks;
  const way = within && isText(within) ? blocks.slice(0, -1) : [...blocks];
  if (isText(tag)) {
    fillIn(way);
    return [...way, step];
  }
  const parent = way.at(-1);
  if (tag === "li") {
    if (parent?.tag === "ul" || parent?.tag === "ol") way.push(step);
  } else if (tag === "figcaption") {
    if (parent?.tag === "figure") way.push(step);
  } else if (tag === "caption" || TABLE_PART.has(tag)) {
    if (parent?.tag === "table") way.push(step);
  } else if (tag === "tr") {
    if (parent?.tag === "table") way.push({ of: parent.of, tag: "tbody" }, step);
    else if (parent && TABLE_PART.has(parent.tag)) way.push(step);
  } else if (tag === "td" || tag === "th") {
    if (parent?.tag === "table") way.push({ of: parent.of, tag: "tbody" }, { of: parent.of, tag: "tr" }, step);
    else if (parent && TABLE_PART.has(parent.tag)) way.push({ of: parent.of, tag: "tr" }, step);
    else if (parent?.tag === "tr") way.push(step);
  } else if (OPENS.has(tag)) {
    const before = way.length;
    fillIn(way);
    if (way.length < MAX_BLOCKS) way.push(step);
    else way.length = before;
  }
  return way;
}

// The parts a list or a table needs before a block or words can stand in it.
function fillIn(way: Step[]): void {
  for (;;) {
    const last = way.at(-1);
    if (!last || HOLDS_BLOCKS.has(last.tag) || HOLDS_WORDS.has(last.tag)) return;
    const missing: ArticleTag | null = last.tag === "ul" || last.tag === "ol" ? "li" : last.tag === "table" ? "tbody" : TABLE_PART.has(last.tag) ? "tr" : last.tag === "tr" ? "td" : null;
    if (!missing) return;
    way.push({ of: last.of, tag: missing });
  }
}

// Whether there's anything in it to read or see.
function hasContent(node: ArticleNode): boolean {
  if (typeof node === "string") return node.trim() !== "";
  return node.tag === "img" || node.tag === "hr" || (node.children?.some(hasContent) ?? false);
}

// A story's HTML as a tree that's safe to show. `base` is the story's own
// address, which its links are relative to, or "" when it has none.
export const readArticle = (html: string, base: string): Article => buildArticle(html, base).article;

// The same, with the steps it took, for the tests.
export function buildArticle(html: string, base: string): { article: Article; steps: number } {
  const builder = new Builder(base);
  const parser = new Parser(
    {
      onopentag: (name, attrs) => builder.start(name, attrs),
      onclosetag: (name) => builder.end(name),
      ontext: (text) => builder.text(text),
    },
    // <p/> closes itself in the XHTML an Atom feed carries.
    { decodeEntities: true, recognizeSelfClosing: true }
  );
  let cut = false;
  try {
    parser.end(html);
  } catch (e) {
    if (!(e instanceof Full)) throw e;
    cut = true;
  }
  cut ||= builder.isShort;
  const nodes = builder.finish();
  markHeaders(nodes);
  return { article: { nodes, ...(cut ? { cut } : {}) }, steps: builder.steps };
}

// A story carried as plain text: its paragraphs, by the empty lines between
// them, with its line ends kept.
export function readPlainText(text: string): Article {
  const builder = new Builder("");
  let cut = false;
  try {
    for (const paragraph of text.split(/\n[ \t\r]*\n/)) {
      builder.start("p", {});
      for (const [n, line] of paragraph.split("\n").entries()) {
        if (n > 0) {
          builder.start("br", {});
          builder.end("br");
        }
        builder.text(line);
      }
      builder.end("p");
    }
  } catch (e) {
    if (!(e instanceof Full)) throw e;
    cut = true;
  }
  return { nodes: builder.finish(), ...(cut ? { cut } : {}) };
}
