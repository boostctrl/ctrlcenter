import { createHash } from "node:crypto";
import type { PublicConfig } from "./api-auth";
import { readArticle, readPlainText, type Article, type ArticleElement, type ArticleNode } from "./article";
import { fetchFeeds, storyText, type FeedItem, type FeedText } from "./feed";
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
  text: StoryText;
  // The stories either side of it in its card's list, newest first.
  newer: { id: string; title: string } | null;
  older: { id: string; title: string } | null;
};

// `feed`: the card's feeds can't be read just now. `story`: they can, and it
// isn't in them, or no longer.
export type StoryAnswer = { story: Story } | { missing: "feed" | "story" };

export async function readStory(card: FeedCard, id: string): Promise<StoryAnswer> {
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
    if (!feed || at === -1) continue;
    const item = feed.items[at];
    const beside = (n: number) => (feed.items[n] ? { id: storyId(feed.items[n]), title: feed.items[n].title } : null);
    return {
      story: {
        id,
        key: readingKey(item),
        title: item.title,
        url: item.url,
        publishedAt: item.publishedAt,
        ...(item.author ? { author: item.author } : {}),
        feed: item.source ?? readingName(card.title, feed),
        text: carriedText(urls, item),
        newer: beside(at - 1),
        older: beside(at + 1),
      },
    };
  }
  return { missing: read ? "story" : "feed" };
}

// The text its feed carries. No picture's address is in it: a browser asks
// this server for a picture, never the host it's on.
function carriedText(urls: readonly string[], item: FeedItem): StoryText {
  const text = storyText(urls, readingKey(item));
  if (!text) return { none: "summaryOnly" };
  const article = withPictures(articleOf(text, item.url), () => null);
  return article.nodes.length === 0 ? { none: "summaryOnly" } : { article, ...(text.lang ? { lang: text.lang } : {}) };
}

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
