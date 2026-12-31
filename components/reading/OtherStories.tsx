"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { leadTime } from "@/lib/reading";
import type { OtherStory, Story } from "@/lib/story";
import { useViewerZone } from "@/components/PrefsProvider";
import { useViewingAs } from "@/components/SiteHref";
import { useStoryPlace } from "@/components/useAppLink";
import { StoryHop } from "./cameFrom";
import StoryLink, { LeavesMark, VideoMark } from "./StoryLink";
import { markRead, useReadKeys } from "./store";

// The feed's other stories beside the one being read (#1430), on a screen wide
// enough that half of it was empty (from xl): the nearest to it, in the feed's
// own order, whichever list Next and Previous go through. That order is kept whether they're read
// or not, as it's what says where among them this one is.
//
// It stays in view as the story is read, so it's as many as the window has room
// for, the furthest left out first, and never a box that scrolls by itself.
// Where not even one fits, it scrolls away with the page. After the story in
// the page's order, for the keyboard and a screen reader to come to second.
export default function OtherStories({ others: { list, newer, older }, now }: { others: Story["others"]; now: number }) {
  const heading = useId();
  const nav = useRef<HTMLElement>(null);
  const before = newer.length;
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const fit = () => {
      const rows = [...el.querySelectorAll("li")];
      const nearestFirst = rows.map((row, n) => ({ row, far: n < before ? before - n : n - before + 0.5 })).sort((a, b) => a.far - b.far);
      for (const { row } of nearestFirst) row.hidden = false;
      // Between where it stands and what the page leaves under a story, which
      // would push it past the window's top at the story's end.
      const main = el.closest("main");
      const room = window.innerHeight - (parseFloat(getComputedStyle(el).top) || 0) - ((main && parseFloat(getComputedStyle(main).paddingBottom)) || 0);
      const past = () => el.offsetHeight > room;
      for (const { row } of nearestFirst.slice(1).reverse()) {
        if (!past()) break;
        row.hidden = true;
      }
      el.toggleAttribute("data-tall", past());
    };
    fit();
    window.addEventListener("resize", fit);
    // Larger text, or a font that came late.
    let due = 0;
    const sized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      cancelAnimationFrame(due);
      due = requestAnimationFrame(fit);
    });
    sized?.observe(el);
    return () => {
      cancelAnimationFrame(due);
      window.removeEventListener("resize", fit);
      sized?.disconnect();
    };
  }, [before, older.length]);
  const viewingAs = useViewingAs() !== null;
  if (newer.length + older.length === 0) return null;
  return (
    <nav
      ref={nav}
      aria-labelledby={heading}
      // Under View as's own bar, which stays at the top of the window.
      className={`sticky col-start-2 row-start-1 hidden w-full max-w-md self-start justify-self-end data-tall:static xl:block ${viewingAs ? "top-24" : "top-6"}`}
    >
      <div className="glass-card px-5 pt-4 pb-2 [--surface-lift:0px]">
        <h2 id={heading} className="line-clamp-2 pb-2 text-base font-semibold [overflow-wrap:anywhere]">
          More from {list}
        </h2>
        <ul>
          {[...newer, ...older].map((story) => (
            <Other key={story.key} story={story} now={now} viewingAs={viewingAs} />
          ))}
        </ul>
      </div>
    </nav>
  );
}

const LINK = "flex min-h-11 flex-col justify-center gap-0.5 py-2.5 hover:underline";

function Other({ story, now, viewingAs }: { story: OtherStory; now: number; viewingAs: boolean }) {
  const { timezone, timeFormat } = useViewerZone();
  const read = useReadKeys().includes(story.key) && !viewingAs;
  const place = useStoryPlace(story);
  const row = (
    <>
      <span className={`flex items-center gap-x-1.5 text-xs ${read ? "text-ink-50" : "text-ink-60"}`}>
        {story.publishedAt !== null && (
          <span className="shrink-0 even-figures" suppressHydrationWarning>
            {leadTime(story.publishedAt, now, timezone, timeFormat)}
          </span>
        )}
        {story.from && <span className="min-w-0 truncate">{story.from}</span>}
        {story.video && <VideoMark />}
        <LeavesMark story={story} />
      </span>
      {/* The column is the page's, whichever way a story is written. */}
      <span lang={story.lang} dir="auto" className={`line-clamp-3 text-left text-sm leading-snug [overflow-wrap:anywhere] ${read ? "text-ink-55" : "font-medium text-ink-90"}`}>
        {story.title}
      </span>
      {story.video && <span className="sr-only">, video</span>}
      {read && <span className="sr-only">, read</span>}
    </>
  );
  return (
    <li className="border-t border-fg/10">
      {place && "page" in place ? (
        <StoryHop href={place.page} prefetch={false} className={LINK}>
          {row}
        </StoryHop>
      ) : (
        <StoryLink story={story} onSite={viewingAs ? undefined : () => markRead([story.key], true)} className={LINK} none={<span className={LINK.replace(" hover:underline", "")}>{row}</span>}>
          {row}
        </StoryLink>
      )}
    </li>
  );
}
