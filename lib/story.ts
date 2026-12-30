import { createHash } from "node:crypto";
import type { PublicConfig } from "./api-auth";
import { readArticle, readPlainText, type Article, type ArticleElement, type ArticleNode } from "./article";
import { fetchFeeds, storyText, type Feed, type FeedItem, type FeedText } from "./feed";
import { pictureId, pictureSrc } from "./feed-picture";
import { readingFeeds } from "./nav";
import { READING_PER_FEED, readingKey, readingName } from "./reading";
import { feedUrls, type InstanceOf } from "./schema";
import { globalSingleton } from "./singleton";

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

// Why a story has no text here:
// - summaryOnly: its feed carries only a summary, or nothing that can be shown.
export type NoText = "summaryOnly";
export type StoryText = { article: Article; lang?: string } | { none: NoText };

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
  text: StoryText;
  // The stories either side of it in its card's list, newest first.
  newer: { id: string; title: string } | null;
  older: { id: string; title: string } | null;
};

// `feed`: the card's feeds can't be read just now. `story`: they can, and it
// isn't in them, or no longer.
export type StoryAnswer = { story: Story } | { missing: "feed" | "story" };

export async function readStory(card: FeedCard, id: string): Promise<StoryAnswer> {
  const found = await findStory(card, id);
  if ("missing" in found) return found;
  const { feed, at } = found;
  const item = feed.items[at];
  const text = await textOf(card, item, id);
  const beside = (n: number) => (feed.items[n] ? { id: storyId(feed.items[n]), title: feed.items[n].title } : null);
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
      text,
      newer: beside(at - 1),
      older: beside(at + 1),
    },
  };
}

// The address of the picture `picture` names in a story's text, for the
// picture route. Null when the story has none by that name, or its card shows
// none on the Reading page.
export async function storyPicture(card: FeedCard, id: string, picture: string): Promise<string | null> {
  if (card.reading !== "shown") return null;
  const found = await findStory(card, id);
  if ("missing" in found) return null;
  const article = articleIn(card, found.feed.items[found.at]);
  return picturesIn(article?.nodes ?? []).find((src) => pictureId(src) === picture) ?? null;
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
function articleIn(card: FeedCard, item: FeedItem): Article | null {
  const text = storyText(feedUrls(card), readingKey(item));
  return text && articleOf(text, item.url);
}

// The same as a page may have it: a browser asks this server for a picture
// (app/api/feed/picture), and is never told where it's from.
async function textOf(card: FeedCard, item: FeedItem, id: string): Promise<StoryText> {
  const carried = articleIn(card, item);
  if (!carried) return { none: "summaryOnly" };
  const article = withPictures(carried, (address) => (card.reading === "shown" ? pictureSrc(card.id, address, id) : null));
  const lang = storyText(feedUrls(card), readingKey(item))?.lang;
  return article.nodes.length === 0 ? { none: "summaryOnly" } : { article, ...(lang ? { lang } : {}) };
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
