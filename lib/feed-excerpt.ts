// What a feed carries of a story: all of it, or only its start (#1430). Many
// feeds send two sentences and "Continue reading" in the very element that's
// for the whole text, and some send the two sentences with nothing to say so.
// So a text is one of four things:
//
// - "excerpt": the start and little of it, told by how it ends. A page of its
//   own for that is a dead end;
// - "start": the start, told the same way, with enough in it to read;
// - "maybe": not long, and nothing tells. The page has to say so, in words that
//   are true either way: a short story that's all there reads the same;
// - "whole": longer than any feed's openings are.
//
// No input makes this slow: it looks at no more than a few thousand characters,
// from the end.
export type Carried = "excerpt" | "start" | "maybe" | "whole";

// Past this a text is worth a page of its own, however it ends. A bare "..."
// is also how a story may end, so that counts in a shorter one.
const SHORT = 2_000;
const SHORT_WITH_DOTS = 1_000;
// Openings run to some 1,600 characters, five paragraphs and the way on. This
// is well past that: about 650 words, three minutes' reading.
const PLAINLY_WHOLE = 4_000;
// And a single paragraph over "The post … appeared first on …" is one of an
// excerpt when it's no longer than those are.
const EXCERPT = 500;

// What some software puts under each story, whole or not: a line of its own,
// the last.
const FOOTER =
  /^(?:The post|La entrada|Der Beitrag|L[\u2019']article|O post|L[\u2019']articolo|Il post|Het bericht)\s.{1,400}?\s(?:appeared first on|(?:se public\u00f3|apareci\u00f3) primero en|erschien zuerst auf|est apparu en premier sur|apareceu primeiro em|(?:proviene da|sembra essere il primo su)|verscheen eerst op)\s.{1,200}$/iu;

// The words of a way to the rest.
const ON =
  /^[\s[(\u00ab]*(?:(?:continue|keep) reading|read (?:more|on|full|the (?:rest|full|whole|entire|complete))|(?:view|see) (?:the )?(?:full|whole|entire|rest)|full (?:story|article|post)|(?:more|mehr|m[a\u00e1]s|(?:la )?suite|altro|meer|mais|mere?|wi\u0119cej)[\s\u2026\])\u2192\u00bb]*$|weiterlesen|mehr lesen|(?:zum|ganzen) (?:artikel|beitrag)|lire la suite|en savoir plus|leer m[a\u00e1]s|(?:seguir|continuar) leyendo|l[e\u00ea]ia mais|continue (?:lendo|a ler)|leggi tutto|continua a leggere|lees (?:meer|verder)|l[a\u00e4]s mer|les mer|l\u00e6s mere|lue lis\u00e4\u00e4|czytaj (?:dalej|wi\u0119cej)|\u010d\u00edst (?:d\u00e1l|v\u00edce)|\u0447\u0438\u0442\u0430\u0442\u044c (?:\u0434\u0430\u043b\u0435\u0435|\u0434\u0430\u043b\u044c\u0448\u0435|\u043f\u043e\u043b\u043d\u043e\u0441\u0442\u044c\u044e)|\u7d9a\u304d\u3092\u8aad\u3080|\u9605\u8bfb(?:\u5168\u6587|\u66f4\u591a)|\u95b1\u8b80(?:\u5168\u6587|\u66f4\u591a)|\ub354 \ubcf4\uae30)/iu;
const DOTS = /(?:\u2026|\.\.\.)\s*$/;
const CUT = /(?:[[(]\s*(?:\u2026|\.\.\.)\s*[\])]|(?:\u2026|\.\.\.)\s*(?:read|continue|see) [^.]{0,60})\s*[\u2192\u00bb\u203a>]*\s*$/i;

// `text`: as the feed has it, `html` or plain, and `words` what it says.
// `link`: the story's own address, or "". `wordsOf` is lib/feed.ts's own way
// from HTML to words.
export function carriedAs({ text, html }: { text: string; html: boolean }, words: string, link: string, wordsOf: (html: string) => string): Carried {
  const body = withoutFooter(text, html);
  const underneath = body.length < text.length;
  const said = !underneath ? words : html ? wordsOf(body) : body.trim();
  if (CUT.test(said.slice(-200)) || (html ? leadsOn(body, link) : endsWithOn(said))) return said.length > SHORT ? "start" : "excerpt";
  if (said.length <= SHORT_WITH_DOTS && DOTS.test(said)) return "excerpt";
  const parts = html ? body.match(/<p[\s>]|<br\s*\/?>\s*<br/gi) : said.match(/\n\s*\n/g);
  if (underneath && said.length <= EXCERPT && (parts ?? []).length <= (html ? 1 : 0)) return "excerpt";
  return said.length > PLAINLY_WHOLE && !DOTS.test(said) ? "whole" : "maybe";
}

// What a feed's stories have in common tells too. Where not one of them says
// more than this in the element that's for the whole text, the feed uses that
// for its summaries, however they end. `lengths` are those of its words, for
// each story that has one.
const ALL_SHORT = 500;
const ENOUGH_TO_TELL = 5;
export const sendsSummaries = (lengths: readonly number[]): boolean => lengths.length >= ENOUGH_TO_TELL && lengths.every((n) => n <= ALL_SHORT);

// A plain text's last sentence, when it's a way to the rest.
function endsWithOn(text: string): boolean {
  const at = [...text.slice(-200, -1).matchAll(/[.!?\u2026\])"\u201d\u2019]\s+|\n/g)].at(-1);
  return at !== undefined && ON.test(text.slice(-200).slice(at.index + at[0].length));
}

function withoutFooter(text: string, html: boolean): string {
  const at = html ? text.toLowerCase().lastIndexOf("<p") : text.lastIndexOf("\n") + 1;
  if (at === -1 || text.length - at > 3_000) return text;
  const last = text.slice(at);
  return FOOTER.test((html ? untagged(last) : last).replace(/\s+/g, " ").trim()) ? text.slice(0, at) : text;
}

const untagged = (html: string): string => html.replace(/<[^<>]{0,1000}>/g, " ").replace(/&(?:nbsp|#160|#xa0);/gi, " ").replace(/&(?:hellip|#8230|#x2026);/gi, "\u2026");

const STARTS_BLOCK = /<\/?(?:p|div|br|li|h[1-6]|blockquote)\b[^<>]{0,300}>\s*(?:<[a-z]{1,10}\b[^<>]{0,300}>\s*)*$/i;

// Whether a text ends in a link to the rest of its story: one with those
// words, on its story's own site. A short post that ends in a link elsewhere
// is all there, as is one that ends in its own date or a "#". Under the link to
// the rest there may be others, to the comments or to share it by: then it has
// to lead to the story itself.
const LINKS_UNDER = 12;
function leadsOn(html: string, link: string): boolean {
  const lower = html.toLowerCase();
  let end = html.length;
  for (let n = 0; n <= LINKS_UNDER; n++) {
    const at = end > 0 ? lower.lastIndexOf("<a ", end - 1) : -1;
    const open = at === -1 ? -1 : lower.indexOf(">", at);
    const close = open === -1 ? -1 : lower.indexOf("</a", open);
    if (close === -1 || close > end || close - open > 1_000 || end - close > 1_000) return false;
    // With nothing between it and what's after it but an arrow or a bracket.
    if (untagged(html.slice(close, end)).replace(/&(?:[rl]arr|raquo|rsaquo|gt|#\d+|#x[\da-f]+);/gi, "").replace(/[\s\])\u2192\u00bb\u203a>\u2026.|\u00b7\u2022]/g, "") !== "") return false;
    const label = untagged(html.slice(open + 1, close)).trim();
    const href = (/\shref\s*=\s*["']?([^"'\s>]{1,2000})/i.exec(html.slice(at, open + 1))?.[1] ?? "").replaceAll("&amp;", "&");
    if (ON.test(label) && isLabel(label, html.slice(Math.max(0, at - 1_000), at))) {
      if (link === "" || (n === 0 && /^\W*continue reading/i.test(label))) return true;
      return n === 0 ? siteOf(href, link) === siteOf(link, link) : pageOf(href, link) === pageOf(link, link);
    }
    if (label.length > 60) return false;
    end = at;
  }
  return false;
}

// "Read more" is a label, and "you can read more" the end of a sentence.
const isLabel = (label: string, before: string): boolean => !/^[a-z]/.test(label) || STARTS_BLOCK.test(before) || /(?:^|[.!?:;\u2026[(\])"\u201d\u2019>])$/.test(untagged(before).trimEnd());

function siteOf(address: string, base: string): string {
  try {
    return new URL(address, base).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// The page an address leads to, whichever part of it, and whoever counts who
// comes by it.
function pageOf(address: string, base: string): string {
  try {
    const { hostname, pathname } = new URL(address, base);
    return hostname.replace(/^www\./, "") + pathname.replace(/\/$/, "");
  } catch {
    return "";
  }
}
