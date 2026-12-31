"use client";

import { useEffect } from "react";

// The save lines that stick, each with the room it takes at the foot of the
// screen: its height, and above a phone's bottom bar, that too. The page's
// scroll padding is the most of them, so a control the keyboard reaches is
// scrolled clear of the line, not left under it (WCAG 2.4.11): on Your
// dashboard, 14 of 53 Tab stops ended partly under it, and 6 entirely.
const stuckBars = new Set<HTMLElement>();
// The ones the others stand on (#937): the height of the one in sight is
// --stuck-line, so the theme editor's changes sit above My account's word on
// saving, not under it. Each section has one of its own. On a phone the
// section's is there unseen, for the room it takes, and lifts nothing (#1347).
const lifting = new Set<HTMLElement>();
// And the messages (#1527), which stand over a phone's bottom bar for a few
// seconds. On a larger screen they're at the top, and take no room here.
const messages = new Set<HTMLElement>();
function messageRoom(): number {
  return Math.max(0, ...[...messages].map((el) => el.getBoundingClientRect()).map((box) => (box.height > 0 && box.bottom > window.innerHeight / 2 ? window.innerHeight - box.top : 0)));
}
function padForStuckBars() {
  const root = document.documentElement.style;
  // One that has given way to another stays where the page has it, and
  // holds no room (#1371).
  const gaveWay = (el: HTMLElement) => getComputedStyle(el).position === "static";
  const under = Math.max(0, ...[...lifting].map((el) => (getComputedStyle(el).visibility === "hidden" || gaveWay(el) ? 0 : el.getBoundingClientRect().height)));
  if (under > 0) root.setProperty("--stuck-line", `${Math.ceil(under)}px`);
  else root.removeProperty("--stuck-line");
  // A section out of sight has a line of no height.
  const room = Math.max(
    messageRoom(),
    ...[...stuckBars].map((el) => {
      const height = gaveWay(el) ? 0 : el.getBoundingClientRect().height;
      return height > 0 ? height + (parseFloat(getComputedStyle(el).bottom) || 0) : 0;
    })
  );
  if (room > 0) root.setProperty("scroll-padding-bottom", `${Math.ceil(room) + 8}px`);
  else root.removeProperty("scroll-padding-bottom");
}

// `lifts`: a line the others stand on. `givesWay`: it may give way to one of
// them, so what changes that measures them again.
export function useClearOfFocus(ref: { current: HTMLElement | null }, sticks: boolean, lifts = false, givesWay = false) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !sticks) return;
    stuckBars.add(el);
    if (lifts) lifting.add(el);
    padForStuckBars();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(padForStuckBars);
    watch?.observe(el);
    window.addEventListener("resize", padForStuckBars);
    return () => {
      watch?.disconnect();
      window.removeEventListener("resize", padForStuckBars);
      stuckBars.delete(el);
      lifting.delete(el);
      padForStuckBars();
    };
  }, [ref, sticks, lifts, givesWay]);
}

// What has the keyboard, out from under a message: one that comes up over it,
// and what a key goes to while it's there, down to the last thing on the page,
// which has room added under it for that. Not for a finger or a mouse, whose
// page would move as they press.
const END_ROOM = "--message-room";
function clearOfMessages() {
  padForStuckBars();
  const room = messageRoom();
  const at = document.activeElement;
  if (room === 0 || !(at instanceof HTMLElement) || at === document.body || !at.matches(":focus-visible")) return;
  // What stays put on the screen itself, as the bottom bar and a dialog do.
  for (let el: HTMLElement | null = at; el; el = el.parentElement) if (stuckBars.has(el) || getComputedStyle(el).position === "fixed") return;
  // Nor what there's no room to show whole.
  if (at.offsetHeight > window.innerHeight - room - 96) return;
  const margin = parseFloat(getComputedStyle(at).scrollMarginBottom) || 0;
  const under = () => {
    const box = at.getBoundingClientRect();
    return box.top < window.innerHeight ? Math.ceil(box.bottom + margin + room - window.innerHeight) : 0;
  };
  if (under() <= 0) return;
  at.scrollIntoView({ block: "nearest", behavior: "instant" });
  const short = under();
  if (short <= 0) return;
  const root = document.documentElement.style;
  root.setProperty(END_ROOM, `${(parseFloat(root.getPropertyValue(END_ROOM)) || 0) + short + 8}px`);
  at.scrollIntoView({ block: "nearest", behavior: "instant" });
}

// `count`: how many messages are up in `ref`.
export function useMessagesClearOfFocus(ref: { current: HTMLElement | null }, count: number) {
  useEffect(() => {
    const el = ref.current;
    if (!el || count === 0) return;
    messages.add(el);
    clearOfMessages();
    // After the browser has scrolled to it itself.
    const moved = () => requestAnimationFrame(clearOfMessages);
    document.addEventListener("focusin", moved);
    window.addEventListener("resize", clearOfMessages);
    return () => {
      document.removeEventListener("focusin", moved);
      window.removeEventListener("resize", clearOfMessages);
      messages.delete(el);
      document.documentElement.style.removeProperty(END_ROOM);
      padForStuckBars();
    };
  }, [ref, count]);
}
