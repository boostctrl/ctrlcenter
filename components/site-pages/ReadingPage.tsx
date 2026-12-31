import Link from "next/link";
import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { buttonClasses } from "@/lib/buttons";
import { feedTargets, fetchFeeds } from "@/lib/feed";
import { feedId } from "@/lib/feed-id";
import { pictureSrc } from "@/lib/feed-picture";
import { hostOf } from "@/lib/log";
import { activeFeeds, readingFeeds } from "@/lib/nav";
import { feedUrls } from "@/lib/schema";
import { READING_PER_FEED, READING_WAIT_MS, readingItems, type ReadingSource } from "@/lib/reading";
import { storyId, storyPage } from "@/lib/story";
import { storyHref } from "@/lib/story-href";
import { within } from "@/lib/widgets/load";
import ReadingList from "@/components/reading/ReadingList";
import SitePage, { PageHeader } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";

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
  const cards = new Map(widgets.map((w) => [w.id, w]));
  const reading = readingItems(
    sources,
    (widget, image) => (plain.has(widget) ? null : pictureSrc(widget, image)),
    now,
    (widget, item) => storyPage(cards.get(widget)!, item),
    (widget, item) => storyHref(widget, storyId(item))
  );

  return (
    <SitePage bar={bar}>
      <PageHeader title="Reading" intro={widgets.length > 0 ? "Every feed's stories together." : undefined} />

      {widgets.length === 0 ? (
        // Adding a feed is an admin's to do; anyone else is told only
        // that there's nothing here.
        <EmptyState
          title="There's nothing to read here yet"
          action={
            pub.isAdmin && (
              <Link href="/admin/boards" className={buttonClasses("primary", "sm")}>
                Open Boards &amp; widgets
              </Link>
            )
          }
        >
          {pub.isAdmin &&
            (activeFeeds(config, viewer).length > 0
              ? "Your boards' feed cards are all kept off this page. Change a card's On the Reading page setting."
              : "Put an RSS feed widget on a board, and its stories come here too.")}
        </EmptyState>
      ) : (
        <ReadingList reading={reading} now={now} admin={pub.isAdmin} />
      )}
    </SitePage>
  );
}
