"use client";

import { useEffect, useRef, useState } from "react";
import { usePolling } from "@/components/usePolling";
import { useNow } from "@/components/useNow";
import { useRedraw } from "@/components/useRedraw";
import { dayKeyAt } from "@/lib/calendar";

// The Media page left open, as on a wall tablet nobody reloads (#840's
// second try-out: Jellyfin's "can't be read just now" stayed after it was
// back, and "Today, 9:30 PM" went stale overnight), draws itself again:
// every MEDIA_REDRAW_MS while it's on show, and on coming back to it once
// that long has passed (usePolling: a background tab asks for nothing),
// and at the day's change in the site's zone, when what's listed by the
// day moves on. With the browser saving data, every SAVING_REDRAW_MS. A
// redraw keeps what's on screen where it is: the rows, their scroll and
// the focus are the same elements, given what's new.
export const MEDIA_REDRAW_MS = 2 * 60_000;
export const SAVING_REDRAW_MS = 10 * 60_000;

const savingData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export default function MediaRefresh({ zone, drawnAt }: { zone: string; drawnAt: number }) {
  const redraw = useRedraw();
  // Read once the page is up: the server can't know.
  const [every] = useState(() => (typeof navigator !== "undefined" && savingData() ? SAVING_REDRAW_MS : MEDIA_REDRAW_MS));
  usePolling(redraw, every, { immediate: false });

  // The site's day it was drawn on, and the one it's now: once they part,
  // one redraw for the new day, as the clock may say so a minute before
  // the server's does.
  const now = useNow(60_000);
  const drawnDay = dayKeyAt(drawnAt, zone);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const day = dayKeyAt(now, zone);
    if (day === drawnDay || asked.current === day) return;
    asked.current = day;
    redraw();
  }, [now, zone, drawnDay, redraw]);
  return null;
}
