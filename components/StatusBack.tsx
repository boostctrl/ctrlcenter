"use client";

import { SiteLink } from "./SiteHref";
import { useRangeQuery } from "./useStatusRange";

// An app's status page's way back to the list (#917), over the range it's on:
// the bar's entry isn't on every screen, and View as has no bar.
export default function StatusBack() {
  const over = useRangeQuery();
  return (
    <SiteLink href={`/status${over}`} className="on-page -ml-0.5 inline-flex min-h-11 items-center gap-1.5 pr-2 text-sm text-ink-60 hover:text-ink-90 md:min-h-0">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
      Status
    </SiteLink>
  );
}
