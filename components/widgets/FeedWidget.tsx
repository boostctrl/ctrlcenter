import SectionTitle from "../SectionTitle";
import CardScroll from "./CardScroll";
import { SiteLink } from "../SiteHref";
import FeedStory from "./FeedStory";
import type { Feed, FeedItem } from "@/lib/feed";
import { readingKey } from "@/lib/reading";

// Home-page RSS/Atom feed section. Server-rendered (like CalendarWidget) with
// the items fetched in app/page.tsx; item text renders as plain React text and
// only http(s) links are ever linked (lib/feed.ts enforces both). Renders its
// empty/error state rather than nothing so a misconfigured feed stays
// discoverable; page.tsx passes null when the feature is off.

export default function FeedWidget({
  feed,
  titleOverride,
  showTitle = true,
  showSummaries = false,
  readingCard,
  pictureOf,
  pageOf,
}: {
  feed: Feed | null;
  titleOverride: string;
  // Show the section heading; the layout editor's label toggle turns it off.
  // Hiding it also drops the link to the reading page that lives in it.
  showTitle?: boolean;
  // Render each item's snippet under its headline (Settings → RSS feed).
  showSummaries?: boolean;
  // This card's id, for its link to the reading page; null for a card kept
  // off that page.
  readingCard: string | null;
  // This server's address for a story's picture, on a card that shows them
  // (#1228).
  pictureOf?: (image: string) => string;
  // A story's page here, for one that has something to read on it (#1431).
  pageOf?: (item: FeedItem) => string | undefined;
}) {
  const title = titleOverride.trim() || feed?.title.trim() || "Feed";
  // With no picture among its stories, a card keeps no room for them.
  const pictured = pictureOf !== undefined && !!feed?.items.some((i) => i.image);
  return (
    <section className="@container">
      {showTitle && (
        <SectionTitle
          action={
            // To the reading page (#1147), open on this card's feeds, as
            // Upcoming's heading links to the calendar: whoever is shown
            // this card can open it. Not from a card with no story to read
            // more of. A finger's 44px on a phone (#819).
            readingCard !== null && feed !== null && feed.items.length > 0 ? (
              <SiteLink
                href={`/reading?card=${encodeURIComponent(readingCard)}`}
                className="inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
              >
                More in Reading
              </SiteLink>
            ) : undefined
          }
        >
          {title}
        </SectionTitle>
      )}
      <div className="glass-card p-6">
        <CardScroll>
          {feed && feed.items.length > 0 ? (
            <ul className="divide-y divide-fg/10" data-rows>
              {feed.items.map((item, i) => (
                <FeedStory
                  key={`${item.url}-${i}`}
                  pictures={pictured}
                  story={{
                    key: readingKey(item),
                    title: item.title,
                    url: item.url,
                    page: pageOf?.(item),
                    source: item.source,
                    summary: showSummaries ? item.summary : undefined,
                    publishedAt: item.publishedAt,
                    picture: item.image && pictureOf?.(item.image),
                    video: item.video,
                  }}
                />
              ))}
            </ul>
          ) : (
            // As the calendar card says both. A feed that answers with no entries
            // was read (#883).
            <p className={`text-sm ${feed ? "text-ink-60" : "text-ink-70"}`}>{feed ? "Nothing in this feed yet." : "Couldn't load the feed right now."}</p>
          )}
        </CardScroll>
      </div>
    </section>
  );
}
