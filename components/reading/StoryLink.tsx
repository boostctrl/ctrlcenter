"use client";

import type { ReactNode } from "react";
import { SiteLink } from "@/components/SiteHref";
import { useStoryPlace } from "@/components/useAppLink";
import type { StoryPlaces } from "@/lib/open-apps";

// A story in a list, as a link to where it opens (#1431): its own page here,
// or its site. `onSite` is told of a press that leaves for the site, where
// nothing of ours can say the story was opened; its page here marks it read
// itself. `none` is what's drawn for a story with nowhere to go.
export default function StoryLink({ story, onSite, className, none, children }: { story: StoryPlaces; onSite?: () => void; className?: string; none: ReactNode; children: ReactNode }) {
  const place = useStoryPlace(story);
  if (place === null) return none;
  if ("page" in place) {
    return (
      // Not made ready ahead of a press: it cost two requests a story, for a
      // list of sixty, and a story opened no sooner for them.
      <SiteLink href={place.page} prefetch={false} className={className} data-story>
        {children}
      </SiteLink>
    );
  }
  const { site, ...how } = place;
  return (
    // The middle button opens it too; the right one, for the browser's menu,
    // doesn't.
    <a href={site} {...how} className={className} data-story onClick={onSite} onAuxClick={(e) => e.button === 1 && onSite?.()}>
      {children}
    </a>
  );
}
