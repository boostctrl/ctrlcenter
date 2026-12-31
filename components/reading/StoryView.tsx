"use client";

import { useCallback, useRef } from "react";
import { readingMinutes } from "@/lib/story-time";
import type { Story } from "@/lib/story";
import type { Beside } from "@/components/kit/SitePage";
import { ToastProvider, useToast } from "@/components/admin/Toast";
import { useViewingAs } from "@/components/SiteHref";
import StoryHeader from "./StoryHeader";
import StoryText from "./StoryText";
import { useStoryPlace } from "./useStoryPlace";

type Props = {
  story: Omit<Story, "newer" | "older" | "others">;
  // The original's site, by name.
  host: string;
  now: number;
  // The stories either side of it in its feed.
  beside: { previous?: Beside | null; next?: Beside | null };
};

// A story's title and its text, and what the two share: how long the text takes
// to read, and the place in it this device's reader had got to (#1433).
export default function StoryView(props: Props) {
  return (
    <ToastProvider>
      <View {...props} />
    </ToastProvider>
  );
}

function View({ story, host, now, beside }: Props) {
  const viewingAs = useViewingAs() !== null;
  const toast = useToast();
  const { text } = story;
  const heading = useRef<HTMLHeadingElement>(null);
  const article = useRef<HTMLElement>(null);
  const here = "article" in text ? text : null;
  // How long a part of a story takes says nothing of the story, and passes the
  // part off as all of it. A comic has no words to take time over.
  const isWhole = here && !here.start && !here.article.cut;
  const minutes = isWhole && here.article.nodes.some((n) => n.tag !== "figure") ? readingMinutes(here.article.nodes) : undefined;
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
      <StoryHeader story={story} lang={here?.lang ?? story.lang} minutes={minutes} original={here !== null} now={now} heading={heading} beside={beside} />
      <StoryText text={text} article={article} url={story.url} host={host} feed={story.feed} picture={story.picture} summary={story.summary} lang={story.lang} />
    </>
  );
}
