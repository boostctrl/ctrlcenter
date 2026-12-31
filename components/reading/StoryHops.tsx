"use client";

import { PrevNext, type Beside } from "@/components/kit/SitePage";
import { StoryHop, useBeside } from "./cameFrom";

// The stories before and after this one (#1430), at its foot: in the list it
// was opened from, when that was Reading's, and else in its feed, as given.
export default function StoryHops(feed: { previous?: Beside | null; next?: Beside | null }) {
  return <PrevNext label="Next and previous stories" {...useBeside(feed)} as={StoryHop} />;
}
