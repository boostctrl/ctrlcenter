"use client";

import { useLinkStatus } from "next/link";

// In a link to a story: that it was pressed, from the press until the story is
// here (#1431). On a slow connection nothing on the screen changed. What shows
// it is a wash over the whole of what was pressed (globals.css).
export default function OnItsWay() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span data-going role="status" className="sr-only">
      , opening
    </span>
  ) : null;
}
