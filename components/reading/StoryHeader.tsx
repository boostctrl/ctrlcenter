"use client";

import { useEffect, useState, type RefObject } from "react";
import { buttonClasses } from "@/lib/buttons";
import { leadTime } from "@/lib/reading";
import type { Story } from "@/lib/story";
import { PageHeader, type Beside } from "@/components/kit/SitePage";
import { useViewerZone } from "@/components/PrefsProvider";
import { useViewingAs } from "@/components/SiteHref";
import { StoryBack } from "./cameFrom";
import { ReadGlyph } from "./Story";
import { NextAtTop } from "./StoryHops";
import { markRead } from "./store";

// A story's page from its top to its text: the way back and on, the title, the
// feed, the time and who wrote it, and what can be done with it. Opening a
// story marks it read, as pressing it on the Reading page does; from here it
// can be left unread. Under View as (#786) nothing is marked. All it says of
// the story is the feed's, outside text, and shown as text.
export default function StoryHeader({
  story,
  lang,
  minutes,
  original,
  now,
  heading,
  beside,
}: {
  story: Pick<Story, "key" | "title" | "url" | "publishedAt" | "author" | "feed">;
  // The language its text is in, when that's known.
  lang?: string;
  // How long its text takes to read, once there is one.
  minutes?: number;
  // Whether the way to the original is here, and not under the story.
  original: boolean;
  now: number;
  heading: RefObject<HTMLHeadingElement | null>;
  // The stories either side of it in its feed.
  beside: { previous?: Beside | null; next?: Beside | null };
}) {
  const viewingAs = useViewingAs() !== null;
  const { timezone, timeFormat } = useViewerZone();
  const { key, title, url, publishedAt, author, feed } = story;
  useEffect(() => {
    if (!viewingAs) markRead([key], true);
  }, [key, viewingAs]);
  // The focus is on the title as a story opens (#1433), for a screen reader to
  // begin with it and the keyboard to go on from it: the link that was pressed
  // is gone, and the way through the site's own bar was the way in again. Not
  // from someone who has moved it since the page came.
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [heading]);
  // Read by being opened, so it says so from the first draw, which the
  // server makes without knowing what this device remembers.
  const [read, setRead] = useState(true);
  const mark = (on: boolean) => {
    markRead([key], on);
    setRead(on);
  };
  const small = `${buttonClasses("ghost", "sm", { onPage: true })} inline-flex items-center gap-1.5 pointer-coarse:min-h-11`;

  return (
    <PageHeader
      titleRef={heading}
      above={
        <div className="flex items-start justify-between gap-x-4">
          <StoryBack />
          <NextAtTop {...beside} />
        </div>
      }
      title={
        <span className="block text-balance" lang={lang} dir="auto">
          {title}
        </span>
      }
    >
      {/* Apart by space alone, as on the Reading page, where a mark between
          them began a line of its own on a phone. */}
      <p className="on-page mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-ink-60 [overflow-wrap:anywhere]">
        <span className="font-medium text-ink-80">{feed}</span>
        {publishedAt !== null && (
          <>
            <span className="sr-only">, </span>
            <time dateTime={new Date(publishedAt).toISOString()} className="even-figures" suppressHydrationWarning>
              {leadTime(publishedAt, now, timezone, timeFormat)}
            </time>
          </>
        )}
        {author && (
          <>
            <span className="sr-only">, </span>
            <span>By {author}</span>
          </>
        )}
        {minutes !== undefined && (
          <>
            <span className="sr-only">, </span>
            <span className="even-figures">{minutes} min read</span>
          </>
        )}
      </p>
      {((url && original) || !viewingAs) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {url && original && (
            <a href={url} target="_blank" rel="noreferrer" className={small}>
              Open the original
            </a>
          )}
          {!viewingAs && (
            <button type="button" className={small} onClick={() => mark(!read)}>
              <ReadGlyph read={read} />
              {read ? "Mark as unread" : "Mark as read"}
            </button>
          )}
        </div>
      )}
    </PageHeader>
  );
}
