import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { feedTargets, fetchFeeds } from "@/lib/feed";
import { feedId } from "@/lib/feed-id";
import { pictureSrc } from "@/lib/feed-picture";
import { hostOf } from "@/lib/log";
import { activeFeeds, readingFeeds } from "@/lib/nav";
import { feedUrls } from "@/lib/schema";
import { READING_PER_FEED, READING_WAIT_MS, readingItems, type ReadingSource } from "@/lib/reading";
import { within } from "@/lib/widgets/load";
import ReadingList from "@/components/reading/ReadingList";

// The reading page (#841), beside /weather and /calendar: every feed widget
// shown on a board this visitor can open, their stories together, newest
// first. A feed on a board closed to them is never read for them, and its
// stories and pictures never reach the page; nor does a card an admin kept
// off it, or its pictures when they kept those off (#1147). `bar` is the site bar, or
// View as's (#948) with `pub` read as the member. Opened from a feed
// card (/reading?card=<id>), it shows that card's feeds (ReadingList).
export default async function ReadingPage({ pub, bar }: { pub: PublicConfig; bar: ReactNode }) {
  const { config, viewer } = pub;
  const widgets = readingFeeds(config, viewer);
  const sources = await Promise.all(
    widgets.map(async (w): Promise<ReadingSource> => {
      const urls = feedUrls(w);
      // The card's list, as the picture route reads it, so each story's
      // picture is one that route will find.
      const answer = await within(fetchFeeds(urls, READING_PER_FEED).catch(() => null), READING_WAIT_MS);
      if (answer.late) return { id: w.id, title: w.title, feed: "late", parts: [] };
      // Then each of its feeds on its own (#1147), for which stories are
      // whose, which couldn't be read, and whether there's more than the
      // page shows. Only the addresses the card's own read took, so they're
      // read already and this asks the network nothing; each still waits no
      // longer than the card did.
      const parts = await Promise.all(
        feedTargets(urls).map(async (address) => {
          const part = await within(fetchFeeds([address], READING_PER_FEED + 1).catch(() => null), READING_WAIT_MS);
          return { id: feedId(address), host: hostOf(address), feed: part.late ? null : part.value };
        })
      );
      return { id: w.id, title: w.title, feed: answer.value, parts };
    })
  );
  const now = new Date().getTime();
  const plain = new Set(widgets.filter((w) => w.reading === "noPictures").map((w) => w.id));
  const reading = readingItems(
    sources,
    (widget, image) => (plain.has(widget) ? null : pictureSrc(widget, image)),
    now
  );

  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen w-full max-w-8xl flex-col gap-6 px-6 pt-12 pb-24 sm:gap-8 sm:px-10 md:pt-7">
        <div>
          <h1 className="on-page-plain mt-3 text-3xl font-bold">Reading</h1>
          {widgets.length > 0 && <p className="on-page mt-1 text-ink-60">Every feed&apos;s stories together.</p>}
        </div>

        {widgets.length === 0 ? (
          // Adding a feed is an admin's to do; anyone else is told only
          // that there's nothing here.
          <p className="text-ink-60">
            There&apos;s nothing to read here yet.
            {pub.isAdmin && (
              <>
                {" "}
                {activeFeeds(config, viewer).length > 0
                  ? "Your boards' feed cards are all kept off this page. Change a card's On the Reading page setting, in"
                  : "Put an RSS feed widget on a board, in"}{" "}
                <Link href="/admin/boards" className="underline hover:text-ink-80">
                  Boards &amp; widgets
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <ReadingList reading={reading} now={now} admin={pub.isAdmin} />
        )}
      </main>
    </>
  );
}
