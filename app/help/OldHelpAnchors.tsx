"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { OLD_HELP_ANCHORS } from "@/lib/help-topics";

// A link to the old one-page help (/help#alerts, from a README, an issue or
// a bookmark) opens the topic and part it became. The part after # never
// reaches the server, so this is the one script the help pages run.
export default function OldHelpAnchors() {
  const router = useRouter();
  useEffect(() => {
    const to = OLD_HELP_ANCHORS[window.location.hash.slice(1)];
    if (to) router.replace(`/help/${to.topic}#${to.section}`);
  }, [router]);
  return null;
}
