"use client";

import { markRead, useReadKeys } from "@/components/reading/store";
import { Picture } from "@/components/reading/Story";
import StoryLink, { LeavesMark, VideoMark } from "@/components/reading/StoryLink";
import { useViewingAs } from "@/components/SiteHref";
import { useStoryPlace } from "@/components/useAppLink";
import FeedDate from "./FeedDate";

// One story on a feed card. Its text is the feed's, shown as text, never as
// HTML, and only an http(s) link is ever linked (lib/feed.ts enforces both).
export type CardStory = {
  // What the Reading page remembers it by (readingKey, in lib/reading.ts).
  key: string;
  title: string;
  url: string;
  // Its page here, where there's something to read on it (#1431).
  page?: string;
  source?: string;
  summary?: string;
  publishedAt: number | null;
  // This server's address for its picture, never the feed's own.
  picture?: string;
  // Its feed says it's a video, or has one with it (#1501).
  video?: true;
};

// A picture's place, while the list has one that came or may yet.
const PICTURE = "size-14 shrink-0 @max-md:hidden in-[ul:not(:has([data-picture]))]:hidden";

// Read is shared with the Reading page (#1228), on this device: a story
// opened from either is set back on both. Under View as, where nothing of
// the admin's is read or kept, every story is unread.
export default function FeedStory({ story, pictures }: { story: CardStory; pictures: boolean }) {
  const viewingAs = useViewingAs() !== null;
  const read = useReadKeys().includes(story.key) && !viewingAs;
  const open = viewingAs ? undefined : () => markRead([story.key], true);
  const opens = useStoryPlace(story) !== null;
  // Beside the date in either kind of row (see `line`): where they stand on
  // the title's line, the mark's middle is 2px above the date's.
  const mark = pictures ? "off-phone:not-pointer-coarse:@max-md:translate-y-0.5" : "off-phone:not-pointer-coarse:translate-y-0.5";
  const row = (
    <>
      <span className="min-w-0 flex-1">
        {/* `relative` holds the unseen word in the line: past a cut title's
            end it made the card scroll sideways. On a phone, and any screen
            that's touched, a headline takes two lines: half a tablet's width
            cut five of six to one (#1355), with no tooltip to read. */}
        <span className={`relative block truncate text-sm type-wrap on-phone:line-clamp-2 on-phone:whitespace-normal pointer-coarse:line-clamp-2 pointer-coarse:whitespace-normal ${pictures ? "@md:line-clamp-2 @md:whitespace-normal" : ""} ${read ? "text-ink-55" : "text-ink-80"}`}>
          {story.title}
          {story.video && <span className="sr-only">, video</span>}
          {read && <span className="sr-only">, read</span>}
        </span>
        {story.summary && <span className={`line-clamp-2 text-xs leading-snug ${read ? "text-ink-50" : "text-ink-60"}`}>{story.summary}</span>}
        {story.source && <span className="block truncate text-xs text-ink-40">{story.source}</span>}
      </span>
      {story.video && <VideoMark className={`${mark} text-ink-40`} />}
      <LeavesMark story={story} className={`${mark} text-ink-40`} />
      {story.publishedAt != null && <FeedDate ms={story.publishedAt} />}
      {/* Where the card is wide enough: half a large screen's board, and not
          a third of one. By the card's own width, borders and all (its section
          is the container): a third stood on the line, and a design with no
          border had pictures where the others had none (#1335). A
          story with none keeps the room, so the dates stand in a line and
          every row is as tall: one whose picture failed looks no different
          (#1228's try-out: a gap). Two lines of title and its feed fill it.
          Once every picture on the card has failed nothing keeps the room
          (#1257): it was a gap down the whole card. */}
      {pictures &&
        (story.picture ? (
          <Picture src={story.picture} dim={read} className={`${PICTURE} rounded-[var(--surface-radius-inner)]`} />
        ) : (
          <span aria-hidden className={PICTURE} />
        ))}
    </>
  );
  // From md, as a phone's row is centred in its 44px, and a tablet's.
  const line = pictures ? "flex items-center gap-3 off-phone:not-pointer-coarse:@max-md:items-baseline" : "flex items-baseline gap-3";
  return (
    // On a phone the link is the whole row, a finger's 44px at the least
    // (#819: 20px, the title's line), with the row's padding in it, and on
    // any screen that's touched (#1257: an upright tablet). An entry with no
    // link keeps the padding.
    <li className={`py-2 first:pt-0 last:pb-0 ${opens ? "on-phone:py-0 pointer-coarse:py-0" : ""}`}>
      <StoryLink
        story={story}
        onSite={open}
        className={`${line} relative transition-colors hover:text-fg on-phone:min-h-11 on-phone:items-center on-phone:py-1 on-phone:in-data-[text-size=large]:py-2 pointer-coarse:min-h-11 pointer-coarse:items-center pointer-coarse:py-1 pointer-coarse:in-data-[text-size=large]:py-2`}
        none={<span className={line}>{row}</span>}
      >
        {row}
      </StoryLink>
    </li>
  );
}
