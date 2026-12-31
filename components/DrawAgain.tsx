"use client";

import { useLiveTiles } from "./useLiveTiles";
import { useRedraw } from "./useRedraw";

// Has the server draw the page again every so often while it's seen, for a
// page with something on it that only the server reads.
export default function DrawAgain({ every }: { every: number }) {
  useLiveTiles(every, useRedraw());
  return null;
}
