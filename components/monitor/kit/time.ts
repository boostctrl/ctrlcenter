"use client";

import { useSyncExternalStore } from "react";
import { daysBetween, formatInZone, normalizeIntlSpaces, timeOpts, withZone, type TimeFormat } from "@/lib/datetime";

// Labels that depend on the viewer's clock and time zone render only after
// mount (the server has neither), so they can't mismatch on hydration.
const subscribeNever = () => () => {};
export function useMounted(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  );
}

// Whole calendar days from `now` to `at` in the viewer's zone (#752): 0
// today, 1 tomorrow, -1 yesterday.
export function daysFrom(at: number, now: number, timeZone: string): number {
  return daysBetween(now, at, timeZone);
}

// "5m ago", "3h ago", "2d ago".
export function ago(at: number, now: number): string {
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 14 ? `${days}d ago` : `${Math.round(days / 7)}w ago`;
}

// "Today", "Tomorrow", a weekday within the week, else "Nov 21", by the
// viewer's zone (#752). `dated`: beside a DateBadge, which has the date, so the
// weekday past the week too ("Jan 6" stood there twice, #1487).
export function dayName(at: number, now: number, timeZone: string, dated = false): string {
  const days = daysFrom(at, now, timeZone);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  const d = new Date(at);
  if (days > 1 && (days < 7 || dated)) return formatInZone(d, timeZone, { weekday: "long" });
  return formatInZone(d, timeZone, { month: "short", day: "numeric" });
}

// "9:00 PM" in the viewer's zone, with its name where it isn't the site's
// ("9:00 PM Berlin", #752): `tag` is useLocalePrefs().zoneTag.
export function clock(at: number, timeZone: string, tag = "", format: TimeFormat = "12h"): string {
  return withZone(normalizeIntlSpaces(formatInZone(new Date(at), timeZone, timeOpts(format))), tag);
}
