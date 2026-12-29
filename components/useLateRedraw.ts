"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useRouter } from "next/navigation";

// A source that hadn't answered when the page was drawn is still being read
// on the server: the page is drawn again a few seconds on to show it, a few
// times at most for the same ones late (a calendar that hangs is given up on
// after twelve). Others late later, such as one just added, get as many.
export const LATE_REDRAW_MS = 3_000;
const LATE_REDRAWS = 4;

// `late` names them, "" when there are none, and `drawnAt` is when the page
// was. `mark` is something in the card it's for: one that's being arranged
// (the editors make it inert) waits for its board's own redraw.
export function useLateRedraw(late: string, drawnAt: number, mark?: RefObject<HTMLElement | null>): void {
  const router = useRouter();
  const redraws = useRef({ late: "", count: 0 });
  useEffect(() => {
    if (redraws.current.late !== late) redraws.current = { late, count: 0 };
    if (!late || redraws.current.count >= LATE_REDRAWS) return;
    const timer = setTimeout(() => {
      if (mark?.current?.closest("[inert]")) return;
      redraws.current.count += 1;
      router.refresh();
    }, LATE_REDRAW_MS);
    return () => clearTimeout(timer);
  }, [late, drawnAt, mark, router]);
}
