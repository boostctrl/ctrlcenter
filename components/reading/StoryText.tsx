"use client";

import { useEffect, useState, type RefObject } from "react";
import { buttonClasses } from "@/lib/buttons";
import type { NoText, StoryText as Text } from "@/lib/story";
import { EmptyState, Loading } from "@/components/kit/states";
import { useViewingAs } from "@/components/SiteHref";
import ArticleBody from "./ArticleBody";
import { Picture } from "./Story";

// A story's text on its page (#1430), its lead picture over it, or why there's
// none and the way to the original.

export type Answer = Text | { none: "failed" | "often" | "theirs" };
// The last three can be otherwise next time.
const WHY: Record<Exclude<NoText, "canFetch"> | "failed" | "often" | "theirs", [title: string, line: string]> = {
  summaryOnly: ["This is all its feed has", "The rest is on its site."],
  theirs: ["Its text is fetched when they open it", "The feed has only a summary of it."],
  paywalled: ["This one isn't free to read", "Its site asks readers to pay or to sign in."],
  refused: ["Its site turned this server away", "It doesn't give its pages to a server like this one."],
  notPublic: ["Its page isn't one this server fetches", "Only pages at public addresses are."],
  gone: ["Its page isn't there any more", "Its site has nothing at the address its feed gives."],
  unreadable: ["Its page couldn't be made readable here", "It has no text that could be told from the rest of it."],
  unreachable: ["Its site didn't answer", "It may be down for a while."],
  busy: ["Its text couldn't be fetched just now", "Too many are being fetched at once."],
  often: ["Its text couldn't be fetched just now", "A lot of stories were fetched from here in the last few minutes."],
  failed: ["Its text couldn't be fetched just now", "This server didn't answer."],
};
const AGAIN = new Set<string>(["busy", "often", "failed"]);

async function ask(feed: string, story: string): Promise<Answer> {
  try {
    const res = await fetch("/api/feed/article", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feed, story }) });
    if (res.ok) return (await res.json()) as Text;
    return { none: res.status === 429 ? "often" : res.status === 404 ? "summaryOnly" : "failed" };
  } catch {
    return { none: "failed" };
  }
}

const pictured = (nodes: readonly unknown[]): boolean =>
  nodes.some((n) => typeof n === "object" && n !== null && ((n as { tag: string }).tag === "img" || pictured((n as { children?: unknown[] }).children ?? [])));

// A story's text, and a way to ask again for one that couldn't be had just
// now. Null while it's on its way. Where its feed has only a summary and this
// reader may have the article (#1437), opening the story asks this server for
// it: from here and not as the page is drawn, so a link made ready ahead of
// time never does. Not under View as (#786), where the admin only looks.
export function useStoryText(card: string, id: string, given: Text): [text: Answer | null, again: () => void] {
  const viewingAs = useViewingAs() !== null;
  const canFetch = "none" in given && given.none === "canFetch";
  const [fetched, setFetched] = useState<Answer | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!canFetch || viewingAs) return;
    let left = false;
    void ask(card, id).then((answer) => {
      if (!left) setFetched(answer);
    });
    return () => {
      left = true;
    };
  }, [canFetch, viewingAs, card, id, tries]);
  const again = () => {
    setFetched(null);
    setTries((n) => n + 1);
  };
  return [!canFetch ? given : viewingAs ? { none: "theirs" } : fetched, again];
}

export default function StoryText({
  text,
  onAgain,
  article,
  url,
  host,
  feed,
  picture,
  summary,
  lang,
}: {
  // Null while it's on its way.
  text: Answer | null;
  onAgain: () => void;
  // The text's own element, for who measures it.
  article: RefObject<HTMLElement | null>;
  url: string;
  // The original's site, by name.
  host: string;
  feed: string;
  picture?: string;
  summary?: string;
  // The language of the summary, when its feed says.
  lang?: string;
}) {
  const original = (label: string) => (
    <a href={url} target="_blank" rel="noreferrer" className={buttonClasses("primary", "sm")}>
      {label}
    </a>
  );
  const lead = picture && !(text && "article" in text && pictured(text.article.nodes)) && (
    <Picture src={picture} dim={false} lead={{ big: true, from: feed }} eager className="aspect-[2/1] w-full rounded-[var(--surface-radius-inner)]" />
  );
  if (text && "article" in text) {
    // One thing is said when both are so, the one that's certain.
    const { cut, partial } = text.article;
    const missing = cut
      ? { above: "This isn't the whole story. The original has the rest.", title: "There's more of this story", line: "It's longer than what's kept here.", label: `Read the rest on ${host}` }
      : partial && { above: "This may not be the whole article. The original has all of it.", title: "This may not be the whole article", line: "Some of its page couldn't be told from the rest of it.", label: `Read it on ${host}` };
    return (
      <>
        {/* Under the button for the original (StoryHeader). */}
        {missing && url && (
          <p data-missing className="on-page -my-2 text-sm text-ink-70 sm:-my-4">
            {missing.above}
          </p>
        )}
        {lead}
        <article ref={article} className="page-sheet story-text" lang={text.lang} dir={text.dir ?? "auto"}>
          <ArticleBody nodes={text.article.nodes} />
        </article>
        {missing && (
          <EmptyState title={missing.title} action={url && original(missing.label)}>
            {missing.line}
          </EmptyState>
        )}
      </>
    );
  }
  const why = text && WHY[text.none as keyof typeof WHY];
  return (
    <>
      {lead}
      {summary && (
        <p className="page-sheet story-text" lang={lang} dir="auto">
          {summary}
        </p>
      )}
      {why ? (
        <EmptyState
          title={why[0]}
          action={
            // Not to a page that's gone: the way to it is still at the top.
            ((url && text.none !== "gone") || AGAIN.has(text.none)) && (
              <>
                {AGAIN.has(text.none) && (
                  <button type="button" className={buttonClasses("ghost", "sm")} onClick={onAgain}>
                    Try again
                  </button>
                )}
                {url && text.none !== "gone" && original(`Read it on ${host}`)}
              </>
            )
          }
        >
          {why[1]}
        </EmptyState>
      ) : (
        <div className="page-sheet">
          <Loading what="the story" rows={8} />
        </div>
      )}
    </>
  );
}
