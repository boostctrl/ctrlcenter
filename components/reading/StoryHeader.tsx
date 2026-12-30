"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { leadTime } from "@/lib/reading";
import { BackLink, PageHeader } from "@/components/kit/SitePage";
import { useViewerZone } from "@/components/PrefsProvider";
import { useViewingAs } from "@/components/SiteHref";
import { ReadGlyph } from "./Story";
import { markRead } from "./store";

// What the page says of a story beside its text (#1430). All of it is the
// feed's, outside text, and shown as text.
export type StoryHead = {
  // What it's remembered by as read on the device (./store.ts).
  key: string;
  title: string;
  // Its own address, or "" when its feed gives none.
  url: string;
  publishedAt: number | null;
  author?: string;
  // The name of the feed it's from.
  feed: string;
};

// A story's page from its top to its text: back to Reading, the title, the
// feed, the time and who wrote it, and what can be done with it. Opening a
// story marks it read, as pressing it on the Reading page does; from here it
// can be left unread. Under View as (#786) nothing is marked.
//
// `whole`: its text is on the page. With none the page leads to the original
// where the text would be, and there's no second button for it here.
export default function StoryHeader({ story, lang, now, whole }: { story: StoryHead; lang?: string; now: number; whole: boolean }) {
  const viewingAs = useViewingAs() !== null;
  const { timezone, timeFormat } = useViewerZone();
  const { key, title, url, publishedAt, author, feed } = story;
  useEffect(() => {
    if (!viewingAs) markRead([key], true);
  }, [key, viewingAs]);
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
      above={<BackLink href="/reading">Reading</BackLink>}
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
      </p>
      {((whole && url) || !viewingAs) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {whole && url && (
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
