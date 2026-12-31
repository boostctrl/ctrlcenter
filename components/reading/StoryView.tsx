"use client";

import { useCallback, useRef } from "react";
import { readingMinutes } from "@/lib/story-time";
import type { Story } from "@/lib/story";
import { ToastProvider, useToast } from "@/components/admin/Toast";
import { useViewingAs } from "@/components/SiteHref";
import StoryHeader from "./StoryHeader";
import StoryText, { useStoryText, wordsIn } from "./StoryText";
import { useStoryPlace } from "./useStoryPlace";

type Props = {
  // The feed card it's read from.
  card: string;
  story: Omit<Story, "newer" | "older" | "others">;
  // The original's site, by name.
  host: string;
  now: number;
};

// A story's title and its text, and what the two share: the text itself, which
// may come once the page is open, how long it takes to read, and the place in
// it this device's reader had got to (#1433).
export default function StoryView(props: Props) {
  return (
    <ToastProvider>
      <View {...props} />
    </ToastProvider>
  );
}

function View({ card, story, host, now }: Props) {
  const viewingAs = useViewingAs() !== null;
  const toast = useToast();
  const [text, again] = useStoryText(card, story.id, story.text);
  const heading = useRef<HTMLHeadingElement>(null);
  const article = useRef<HTMLElement>(null);
  const here = wordsIn(text);
  // How long a part of a story takes says nothing of the story, and passes the
  // part off as all of it. A comic has no words to take time over.
  const isWhole = here && !here.start && !here.article.cut && !here.article.partial;
  const minutes = isWhole && here.article.nodes.some((n) => n.tag !== "figure") ? readingMinutes(here.article.nodes) : undefined;
  // With no text here the way to the original is under what there is, and one
  // such button is enough. But for a page that's gone.
  const below = here === null && text !== null && "none" in text && text.none !== "gone";
  const onBack = useCallback(() => {
    toast("Back where you left off", "success", {
      label: "Start from the top",
      onClick: () => {
        window.scrollTo({ top: 0, behavior: "instant" });
        heading.current?.focus({ preventScroll: true });
      },
    });
  }, [toast]);
  useStoryPlace(article, story.key, here !== null && !viewingAs, onBack);
  return (
    <>
      <StoryHeader story={story} lang={here?.lang ?? story.lang} minutes={minutes} original={!below} now={now} heading={heading} />
      <StoryText text={text} onAgain={again} article={article} url={story.url} host={host} feed={story.feed} picture={story.picture} summary={story.summary} lang={story.lang} />
    </>
  );
}
