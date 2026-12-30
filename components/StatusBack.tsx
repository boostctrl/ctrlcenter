"use client";

import { BackLink } from "./kit/SitePage";
import { useRangeQuery } from "./useStatusRange";

// An app's status page's way back to the list (#917), over the range it's on.
export default function StatusBack() {
  return <BackLink href={`/status${useRangeQuery()}`}>Status</BackLink>;
}
