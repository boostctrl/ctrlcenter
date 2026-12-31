"use client";

import type { ReactNode } from "react";
import { SiteLink } from "@/components/SiteHref";
import { useStoryLeaves, useStoryPlace } from "@/components/useAppLink";
import type { StoryPlaces } from "@/lib/open-apps";
import { useSetsOff } from "./cameFrom";
import OnItsWay from "./OnItsWay";

// A story in a list, as a link to where it opens (#1431): its own page here,
// or its site. `onSite` is told of a press that leaves for the site, where
// nothing of ours can say the story was opened; its page here marks it read
// itself. `none` is what's drawn for a story with nowhere to go.
export default function StoryLink({ story, onSite, className, none, children }: { story: StoryPlaces; onSite?: () => void; className?: string; none: ReactNode; children: ReactNode }) {
  const place = useStoryPlace(story);
  const leaves = useStoryLeaves(story);
  const setsOff = useSetsOff(story.page);
  if (place === null) return none;
  if ("page" in place) {
    return (
      // Not made ready ahead of a press: it cost two requests a story, for a
      // list of sixty, and a story opened no sooner for them.
      <SiteLink href={place.page} prefetch={false} className={className} data-story {...setsOff}>
        {children}
        <OnItsWay />
      </SiteLink>
    );
  }
  const { site, ...how } = place;
  return (
    // The middle button opens it too; the right one, for the browser's menu,
    // doesn't.
    <a href={site} {...how} className={className} data-story onClick={onSite} onAuxClick={(e) => e.button === 1 && onSite?.()}>
      {children}
      {leaves && (
        <>
          {" "}
          <span className="sr-only">(opens in a new tab)</span>
        </>
      )}
    </a>
  );
}

// Beside a story that opens on its site, among others that open here (#1431).
// The words for it are the link's.
export function LeavesMark({ story, className = "" }: { story: StoryPlaces; className?: string }) {
  return useStoryLeaves(story) ? (
    <svg data-leaves width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}>
      <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
    </svg>
  ) : null;
}

// Beside a story that's a video, or has one, by what its feed says of it
// (#1501). The words for it are the list's.
export function VideoMark({ className = "" }: { className?: string }) {
  return (
    <svg data-video width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}>
      <rect x="2" y="4.5" width="20" height="15" rx="3.5" />
      <path d="m10 9 5 3-5 3z" fill="currentColor" />
    </svg>
  );
}
