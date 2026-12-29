"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

const ASK_MS = 10_000;

// Whether CtrlCenter is there to draw a page. Not while it restarts, nor with
// the network gone, nor when a reverse proxy answers for it that it's out (a
// 502, or Traefik's 404). A sign-in of the proxy's own is an answer: the page
// goes there, for someone to sign in again.
export async function serverAnswers(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(ASK_MS) });
    return res.ok || res.type === "opaqueredirect" || res.status === 401 || res.status === 403;
  } catch {
    return false;
  }
}

// Has the server draw this page again, for what does so by itself: a board
// with live cards, a kiosk, the Media page, a calendar that was late. Next
// answers a redraw that fails by loading the page, so one left open went to
// the browser's own error page as CtrlCenter restarted or the Wi-Fi dropped,
// and a wall tablet stayed there (#1488). What's on screen stays instead, and
// the next redraw asks again.
export function useRedraw(): () => void {
  const router = useRouter();
  return useCallback(() => void serverAnswers().then((there) => there && router.refresh()), [router]);
}
