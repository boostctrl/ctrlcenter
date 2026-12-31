import { createHash } from "node:crypto";
import type { PublicConfig } from "./api-auth";
import { readArticle, readPlainText, type Article, type ArticleElement, type ArticleNode } from "./article";
import { articlePage, failedLately, keptPage, type NoPage, type PageAnswer } from "./article-page";
import { fetchFeeds, storyText, type Feed, type FeedItem, type FeedText } from "./feed";
import { pictureId, pictureSrc } from "./feed-picture";
import { readingFeeds } from "./nav";
import { READING_PER_FEED, READING_WAIT_MS, readingKey, readingName } from "./reading";
import { feedUrls, type InstanceOf } from "./schema";
import { globalSingleton } from "./singleton";
import { storyHref } from "./story-href";
import { within } from "./within";

// One story, to read in the app: given a feed card and a story's id, what's
// known of the story and its text made safe to show, or why there's none.
// Server only. A caller first asks storyCard whether the card is this
// viewer's to read from; readStory takes that as settled.

type FeedCard = InstanceOf<"feed">;

// A story's id in its address on this server, from the key it's known by
// (lib/reading.ts's readingKey), saying nothing of where it's from.
export function storyId(item: Pick<FeedItem, "url" | "title" | "publishedAt">): string {
  return createHash("sha256").update(readingKey(item)).digest("base64url").slice(0, 22);
}
const STORY_ID = /^[\w-]{22}$/;

// The card by this id, for someone who may read its stories: the Reading page
// is theirs to open, and the card is on it and on a board they can open.
// Null otherwise, whichever it is, so an address says nothing of a card that
// isn't theirs.
export function storyCard({ config, viewer, access }: Pick<PublicConfig, "config" | "viewer" | "access">, card: string): FeedCard | null {
  if (!access.can.has("readingPage")) return null;
  return readingFeeds(config, viewer).find((w) => w.id === card) ?? null;
}

// Whether this viewer's opening a story of this card may fetch its article
// (#1437): the card is set to, and their permission set has it.
export const mayFetch = (card: FeedCard, access: PublicConfig["access"]): boolean => card.fullArticles && access.can.has("fullArticles");

// A story's page here, for a list to lead to (#1431): when its feed carries
// its text, or opening it may have its article fetched, and that didn't fail
// in the last while. For any other the page says no more than the list does,
// so there's none, and the list leads to its site. For a card on the Reading
// page of someone who may open it (storyCard). Asks nothing of anyone.
export function storyPage(card: FeedCard, item: FeedItem, access: PublicConfig["access"]): string | undefined {
  return pageOf(card, item, mayFetch(card, access));
}
const pageOf = (card: FeedCard, item: FeedItem, fetches: boolean): string | undefined =>
  (item.full === "picture" ? card.reading === "shown" : item.full) || (fetches && item.url !== "" && !failedLately(item.url)) ? storyHref(card.id, storyId(item)) : undefined;

// Why a story has no text here:
// - summaryOnly: its feed carries only a summary, or nothing that can be
//   shown, and there's no more to be had here;
// - canFetch: the same, and this viewer may have the article fetched, by
//   POST /api/feed/article (app/api/feed/article/route.ts);
// - or what came of fetching it lately (lib/article-page.ts's NoPage).
export type NoText = "summaryOnly" | "canFetch" | NoPage;
// `dir`: which way it's written, when its page or its language says. `start`:
// it's its feed's, and only the start of the story, or may be: the page says so.
export type Words = { article: Article; lang?: string; dir?: "ltr" | "rtl"; start?: "surely" | "maybe" };
// `own`: what its feed has of it, for when the article can't be had just now.
export type StoryText = Words | { none: NoText; own?: Words };

export type Story = {
  id: string;
  // What "read" is remembered by on a device (components/reading/store.ts).
  key: string;
  title: string;
  // Its own address, or "" when its feed gives none.
  url: string;
  publishedAt: number | null;
  author?: string;
  // The name of the feed it's from.
  feed: string;
  // Its lead picture, at this server's address, when its text shows none. Its
  // text's own are in the text, at addresses like it. None at all on a card
  // kept off Reading's pictures.
  picture?: string;
  // What its feed says of it, as the lists have it, for when there's no text.
  summary?: string;
  // The language its feed says it's in, for its title and that.
  lang?: string;
  text: StoryText;
  // The stories either side of it in its card's list, newest first.
  newer: { id: string; title: string } | null;
  older: { id: string; title: string } | null;
  // Others in that list, for a wide screen to have beside this one.
  others: { list: string; newer: OtherStory[]; older: OtherStory[] };
};
// As the lists know it: its page here, when there's something to read on it,
// its site, and the feed it's from on a card with several.
export type OtherStory = { key: string; title: string; url: string; page?: string; publishedAt: number | null; from?: string; lang?: string };

// `feed`: the card's feeds can't be read just now. `story`: they can, and it
// isn't in them, or no longer.
export type StoryAnswer = { story: Story } | { missing: "feed" | "story" };

// `fetches`: this viewer may have articles fetched (mayFetch). Nothing is
// fetched here all the same: an article fetched in the last day is shown, and
// for one that wasn't the text says canFetch, so that following a link to a
// story, or a browser getting it ready, never sends the server anywhere.
export async function readStory(card: FeedCard, id: string, fetches = false): Promise<StoryAnswer> {
  const found = await findStory(card, id);
  if ("missing" in found) return found;
  const { feed, at } = found;
  const item = feed.items[at];
  const text = textOf(card, item, id, fetches);
  const beside = (n: number) => (feed.items[n] ? { id: storyId(feed.items[n]), title: feed.items[n].title } : null);
  const from = nearest(feed.items.length, at);
  const others = feed.items.slice(from, from + OTHERS + 1).map((i): OtherStory | null => {
    if (i === item) return null;
    const page = pageOf(card, i, fetches);
    return { key: readingKey(i), title: i.title, url: i.url, publishedAt: i.publishedAt, ...(page ? { page } : {}), ...(i.source ? { from: i.source } : {}), ...(i.lang ? { lang: i.lang } : {}) };
  });
  const lead = item.image && card.reading === "shown" && !("article" in text && picturesIn(text.article.nodes).length > 0) ? pictureSrc(card.id, item.image) : null;
  return {
    story: {
      id,
      key: readingKey(item),
      title: item.title,
      url: item.url,
      publishedAt: item.publishedAt,
      ...(item.author ? { author: item.author } : {}),
      feed: item.source ?? readingName(card.title, feed),
      ...(lead ? { picture: lead } : {}),
      ...(item.summary ? { summary: item.summary } : {}),
      ...(item.lang ? { lang: item.lang } : {}),
      text,
      newer: beside(at - 1),
      older: beside(at + 1),
      others: { list: readingName(card.title, feed), newer: others.slice(0, at - from).filter((i) => i !== null), older: others.slice(at - from + 1).filter((i) => i !== null) },
    },
  };
}

// Where in a list of `count` to start for the OTHERS nearest to the one at
// `at`, as many before it as after, but for one near either end.
const OTHERS = 8;
const nearest = (count: number, at: number): number => Math.max(0, Math.min(at - OTHERS / 2, count - OTHERS - 1));

// A story's title alone, for the page's own, or null.
export async function storyTitle(card: FeedCard, id: string): Promise<string | null> {
  const found = await within(findStory(card, id), READING_WAIT_MS);
  return found.late || "missing" in found.value ? null : found.value.feed.items[found.value.at].title;
}

// A story's text with its article fetched, if that's what it takes (#1435),
// for someone who may (mayFetch) and has opened it. Null for a story that
// isn't there.
export async function fetchStory(card: FeedCard, id: string): Promise<StoryText | null> {
  const found = await findStory(card, id);
  if ("missing" in found) return null;
  const item = found.feed.items[found.at];
  const text = textOf(card, item, id, true);
  return "none" in text && text.none === "canFetch" ? textWith(card, item, id, await articlePage(item.url)) : text;
}

// The address of the picture `picture` names in a story's text, for the
// picture route, and the feed addresses that are trusted for it: the card's
// for what its feed says, none for what a page elsewhere does. Null when the
// story has none by that name, or its card shows none on the Reading page.
export async function storyPicture(card: FeedCard, id: string, picture: string, fetches = false): Promise<{ address: string; feeds: string[] } | null> {
  if (card.reading !== "shown") return null;
  const found = await findStory(card, id);
  if ("missing" in found) return null;
  const item = found.feed.items[found.at];
  const named = (article: Article | null) => article && picturesIn(article.nodes).find((src) => pictureId(src) === picture);
  const carried = articleIn(item);
  const inFeed = named(carried);
  if (inFeed) return { address: inFeed, feeds: feedUrls(card) };
  const page = fetches && asksPage(item) ? keptPage(item.url) : null;
  const onPage = named(page && "article" in page ? page.article : null);
  return onPage ? { address: onPage, feeds: [] } : null;
}

// The story by this id in the card's feeds, by where it is in their list.
async function findStory(card: FeedCard, id: string): Promise<{ feed: Feed; at: number } | { missing: "feed" | "story" }> {
  if (!STORY_ID.test(id)) return { missing: "story" };
  const urls = feedUrls(card);
  // The Reading page's list of stories, then the card's own: with several
  // feeds, one of them not newest first, the shorter isn't always the
  // longer's start.
  let read = false;
  for (const count of [READING_PER_FEED, card.count]) {
    const feed = await fetchFeeds(urls, count).catch(() => null);
    read ||= feed !== null;
    const at = feed?.items.findIndex((i) => storyId(i) === id) ?? -1;
    if (feed && at !== -1) return { feed, at };
  }
  return { missing: read ? "story" : "feed" };
}

// The text its feed carries, its pictures at the addresses they have
// elsewhere: not to be sent to a browser as it is.
function articleIn(item: FeedItem): Article | null {
  const text = storyText(item);
  return text && articleOf(text, item.url);
}

// A comic's pictures (#1430), each with what it says when it's pointed at under
// it, where a finger can have it too. Not the story's own title again.
function captioned({ nodes }: Article, title: string): Article {
  const pictures = (all: readonly ArticleNode[]): ArticleElement[] => all.flatMap((n) => (typeof n === "string" ? [] : n.src ? [n] : pictures(n.children ?? [])));
  return {
    nodes: pictures(nodes).map(({ title: said, alt, ...img }): ArticleElement => {
      const words = [said, alt].find((w) => w && w !== title);
      const caption: ArticleElement[] = words ? [{ tag: "figcaption", children: [words] }] : [];
      return { tag: "figure", children: [{ ...img, alt: alt === words ? "" : alt }, ...caption] };
    }),
  };
}

// Whether a story's page has more to say than its feed, or may have: where the
// feed has no text of it, or one that may be only its start, or a picture
// alone, which may be a comic or all that a feed has of an article.
const asksPage = (item: FeedItem): boolean => item.url !== "" && (!item.full || item.full === "picture" || storyText(item)?.start !== undefined);

// A story's text from what's here already, asking nothing of anyone.
function textOf(card: FeedCard, item: FeedItem, id: string, fetches: boolean): StoryText {
  // A story with no address has no page to fetch.
  if (!fetches || !card.fullArticles || !asksPage(item)) return ownText(card, item, id) ?? { none: "summaryOnly" };
  return textWith(card, item, id, keptPage(item.url));
}

// The text its feed carries, or null.
function ownText(card: FeedCard, item: FeedItem, id: string): Words | null {
  const carried = articleIn(item);
  if (!carried) return null;
  const { lang, start } = storyText(item) ?? {};
  const own = shown(card, id, { article: item.full === "picture" ? captioned(carried, item.title) : carried, ...(lang ? { lang, dir: RIGHT_TO_LEFT.test(lang) ? "rtl" : "ltr" } : {}) });
  return "none" in own ? null : { ...own, ...(start ? { start } : {}) };
}

// The same, with what came of asking for its page, or null for one not asked
// for lately. The page's article is shown where it has what the feed says and
// more. With no more than that, the feed had all of it. An article without it
// is something else on the page, and a page that can't be had says nothing: then
// it's the feed's, with what the feed's `start` has to be said of it.
function textWith(card: FeedCard, item: FeedItem, id: string, page: PageAnswer | null): StoryText {
  const own = ownText(card, item, id);
  const kept = own ? { own } : {};
  if (!page) return { none: "canFetch", ...kept };
  if ("none" in page) return own && page.none !== "busy" ? own : { ...page, ...kept };
  if (!own || item.full === "picture") return shown(card, id, page);
  const more = compared(own.article, page.article);
  if (more === "more") return shown(card, id, page);
  if (more === "other" || own.start === "surely" || page.article.partial || page.article.cut) return own;
  const { article, lang, dir } = own;
  return { article, ...(lang ? { lang } : {}), ...(dir ? { dir } : {}) };
}

// What a page's article is beside a feed's text: something other than it, the
// same and no more, or more. The feed's paragraphs are looked for by how each
// begins or ends, as either may have lost a word or a link on the way.
const A_PARAGRAPH = 40;
const letters = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
function compared(own: Article, page: Article): "other" | "same" | "more" {
  const [ours, all] = [blocksOf(own.nodes), letters(blocksOf(page.nodes).join(" "))];
  const paragraphs = ours.filter((t) => t.length >= A_PARAGRAPH).map(letters).filter(Boolean);
  const size = (list: string[]) => list.reduce((n, t) => n + t.length, 0);
  const found = paragraphs.filter((t) => all.includes(t.slice(0, 30)) || all.includes(t.slice(-30)));
  if (paragraphs.length === 0 || size(found) < size(paragraphs) * 0.6) return "other";
  return all.length > letters(ours.join(" ")).length * 1.1 ? "more" : "same";
}
// The words of each block, in order.
const INLINE = new Set(["a", "strong", "em", "s", "code", "sub", "sup", "q", "br"]);
function blocksOf(nodes: readonly ArticleNode[]): string[] {
  const blocks = [""];
  for (const n of nodes) {
    if (typeof n === "string") blocks[blocks.length - 1] += n;
    else if (INLINE.has(n.tag)) blocks[blocks.length - 1] += blocksOf(n.children ?? []).join(" ");
    else if (n.children) blocks.push(...blocksOf(n.children), "");
  }
  return blocks.map((t) => t.trim()).filter(Boolean);
}
const RIGHT_TO_LEFT = /^(?:ar|arc|ckb|dv|fa|he|iw|ks|ps|sd|syr|ug|ur|yi)(?:-|$)/i;

// A text as a page may have it: a browser asks this server for a picture
// (app/api/feed/picture), and is never told where it's from.
function shown(card: FeedCard, id: string, text: PageAnswer): StoryText {
  if ("none" in text) return text;
  const article = withPictures(text.article, (address) => (card.reading === "shown" ? pictureSrc(card.id, address, id) : null));
  return article.nodes.length === 0 ? { none: "summaryOnly" } : { ...text, article };
}

const picturesIn = (nodes: readonly ArticleNode[]): string[] => nodes.flatMap((n) => (typeof n === "string" ? [] : n.src ? [n.src] : picturesIn(n.children ?? [])));

// The last few read, as a page and then each of its pictures asks for the
// same one. By the text itself, so a feed read again is a story read again.
const KEEP = 8;
const recent = globalSingleton("__ctrlcenterStoryArticles", () => new Map<FeedText, Article>());
function articleOf(text: FeedText, base: string): Article {
  const kept = recent.get(text);
  if (kept) return kept;
  // The end of a character cut in two is left out.
  const words = new TextDecoder().decode(text.body, { stream: true });
  const read = text.html ? readArticle(words, base) : readPlainText(words);
  const article = text.cut ? { ...read, cut: true as const } : read;
  recent.set(text, article);
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!);
  return article;
}

// An article with each picture at the address `srcOf` gives for it, or
// without it. A figure goes with its picture: a caption says nothing alone.
export function withPictures(article: Article, srcOf: (address: string) => string | null): Article {
  const walk = (nodes: readonly ArticleNode[]): ArticleNode[] =>
    nodes.flatMap((node): ArticleNode[] => {
      if (typeof node === "string") return [node];
      if (node.tag === "img") {
        const src = srcOf(node.src ?? "");
        return src ? [{ ...node, src }] : [];
      }
      if (!node.children) return [node];
      const children = walk(node.children);
      const lost = children.length < node.children.length;
      if (lost && (children.length === 0 || (node.tag === "figure" && !children.some(shows)))) return [];
      return [{ ...node, children }];
    });
  return { ...article, nodes: walk(article.nodes) as ArticleElement[] };
}
const shows = (node: ArticleNode) => (typeof node === "string" ? node.trim() !== "" : node.tag !== "figcaption");
