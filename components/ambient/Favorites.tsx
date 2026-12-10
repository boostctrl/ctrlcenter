"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import Icon from "../Icon";
import { useFavorites } from "../PrefsProvider";
import { useStatuses } from "../StatusProvider";
import { evenPages } from "@/lib/ambient";
import { boardApps, type AppItem } from "@/lib/schema";
import { Dots, Hold, useTicked, useTicks, useTurning } from "./turns";

// The foot of the ambient view (#847): the favorites pinned on this tablet,
// large, to open from the wall, with the Hold button at their end. They
// stand in for the board's apps and bookmarks, which are for pressing.
//
// On a wall they're one row, whatever the screen and however many (#892:
// seventeen wrapped onto a second row that took the week's and the panels'
// room, and the eleventh on were dropped without a word). More than a row
// holds take turns, a row at a time, as even as they come, with dots under
// them for which is on.

// How many ticks a row of favorites stays: long enough to reach for one.
const ROW_TICKS = 2;
// How long after everything is read and set, with nothing taking turns, the
// room the foot kept and didn't need is let go. And the longest that's
// waited for while something is still being read: well past the few
// seconds a calendar or a feed is given to answer, so the room is never
// kept for good.
export const SETTLE_MS = 400;
export const SETTLE_MOST_MS = 30_000;

// The apps the foot offers to pin: the board's own, or, where favorites
// stand in for its apps cards (`among`), those cards'. None where the board
// has neither a favorites row nor apps.
export function offeredApps(apps: AppItem[], shown: boolean, among?: string[]): AppItem[] {
  if (!shown) return [];
  const allowed = among ? new Set(among) : null;
  return boardApps(apps).filter((a) => allowed === null || allowed.has(a.id));
}

// What the view says on a tablet with nothing pinned (#892: a fresh one
// dropped the board's apps and bookmarks with nothing on screen saying
// why): what it leaves out, and how to have the apps.
function hint(leftOut: readonly ("apps" | "bookmarks")[], own: boolean): string {
  const apps = leftOut.includes("apps");
  const bookmarks = leftOut.includes("bookmarks");
  const what = apps && bookmarks ? "Apps and bookmarks aren't" : apps ? "Apps aren't" : bookmarks ? "Bookmarks aren't" : null;
  return `${what ? `${what} drawn on this view. ` : ""}Pin ${own ? "this board's apps" : "apps"} as favorites on this tablet to open them from here.`;
}

export default function Foot({
  apps,
  favorites: shown,
  among,
  leftOut = [],
  marks = false,
  mayTurn = false,
  reading = false,
}: {
  apps: AppItem[];
  // The board has a favorites row, or apps for them to stand in for.
  favorites: boolean;
  // Where they stand in for the board's apps cards, the apps those cards
  // show: no other is offered.
  among?: string[];
  leftOut?: readonly ("apps" | "bookmarks")[];
  // Status checks are on: one that's down says so.
  marks?: boolean;
  // The board has what mostly takes turns (panels), so there'll likely be
  // a Hold button; and a calendar or a feed on it has never answered and is
  // still being read, so it isn't known yet what will.
  mayTurn?: boolean;
  reading?: boolean;
}) {
  const { favorites, loaded } = useFavorites();
  const statuses = useStatuses();
  const turning = useTurning();
  const offered = offeredApps(apps, shown, among);
  const offers = offered.length > 0;
  const byId = new Map(offered.map((a) => [a.id, a]));
  const pinned = favorites.map((id) => byId.get(id)).filter((a): a is AppItem => a !== undefined);
  const some = pinned.length > 0;

  // How many a row holds: what's left of the foot beside the Hold button,
  // in tiles at their least width. None off a wall, where they wrap.
  const foot = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const [most, setMost] = useState(0);
  useLayoutEffect(() => {
    const el = foot.current;
    const tile = ruler.current;
    if (!el || !tile || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const least = tile.offsetWidth;
      // The gap between two tiles, which is the gap between the row's
      // parts too (--amb-fav-gap).
      const gap = parseFloat(getComputedStyle(tile).marginLeft) || 0;
      // The Hold button and the gap before it, and the gap after what
      // balances it at the other end, which stays when that has given up
      // its width.
      const gaps = el.querySelector("[data-ambient-balance]") ? 2 : 1;
      const taken = beside.current && beside.current.offsetWidth > 0 ? beside.current.offsetWidth + gaps * gap : 0;
      setMost(least > 0 ? Math.max(1, Math.floor((el.clientWidth - taken + gap) / (least + gap))) : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (beside.current) observer.observe(beside.current);
    return () => observer.disconnect();
  }, [some, turning]);
  const rows = most > 0 ? evenPages(pinned.length, most) : [[0, pinned.length]];

  // Which row is on. One with the keyboard's focus in it stays, and comes
  // on when the focus reaches it: every favorite can be tabbed to. The
  // keyboard's only: a favorite that's tapped keeps the focus after it has
  // opened its app, and that isn't to stop the rows for good. Nor is one
  // opened with a key: back from the app, they turn again.
  const [tick, setTick] = useState(0);
  const focused = useRef(false);
  const tapped = useRef(false);
  useTicks("favorites", rows.length > 1, () => {
    if (!focused.current) setTick((was) => was + 1);
  });
  const on = Math.floor(tick / ROW_TICKS) % rows.length;
  const press = () => {
    tapped.current = true;
    focused.current = false;
  };
  const focus = (e: FocusEvent<HTMLElement>) => {
    if (tapped.current) return;
    focused.current = true;
    const row = Number((e.target as HTMLElement).closest("[data-row]")?.getAttribute("data-row") ?? -1);
    if (row >= 0 && row !== on) setTick(row * ROW_TICKS);
  };
  const blur = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) focused.current = false;
  };
  useEffect(() => {
    // Any key is the keyboard taking over from a finger.
    const key = () => {
      tapped.current = false;
    };
    const back = () => {
      focused.current = false;
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  // The foot's room is there from the first the screen shows, whatever comes
  // to stand in it (#904: it came after the page, with the hint and the
  // Hold button, and moved the panels a finger's height). What it turns out
  // not to need is let go as the week's is (`settled`): at the first turn,
  // when the stage changes anyway, or, with nothing taking turns, a moment
  // after everything is read and set (the fonts too). What's still being
  // read is waited for, since it may bring something that turns, but not
  // for ever.
  const ticked = useTicked();
  const [still, setStill] = useState(false);
  useEffect(() => {
    if (turning) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!over) timer = setTimeout(() => setStill(true), reading ? SETTLE_MOST_MS : SETTLE_MS);
    });
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [turning, reading]);
  // What's pinned was known when the view was first drawn: it was come to
  // from another page of the site, not loaded. The foot is then drawn as it
  // will stay, with no room to keep or to let go.
  const [known] = useState(loaded);
  const settled = known || ticked || still;
  // On a page that was loaded, what's pinned is read from this browser
  // after the first render. Until then it isn't known that nothing is, so
  // nothing is said of it (the hint was drawn on every kiosk, then swapped
  // for its favorites). Where there are apps to pin, the foot starts with
  // the room of what will stand in it (--amb-foot-room, which the page is
  // marked for before it's drawn): a row of favorites whose names take two
  // lines, the most they may need, or, on a tablet with nothing pinned, the
  // hint's own. They stand at the foot of it, so they're where they'll stay
  // when it closes up to them once settled: the room over them goes to the
  // stage. The hint keeps its two lines' room, whether it runs to them or
  // not.
  const say = loaded && !some && offers ? hint(leftOut, among !== undefined) : null;
  // The mark can't tell whose the favorites are. On a tablet with other
  // boards' pinned and none of this one's, the page was drawn with a row's
  // room and has the hint to stand in it: in the middle of it, and there it
  // stays, so nothing moves for the mark having been wrong. It's where this
  // board's favorites will stand once one is pinned.
  const others = say !== null && !known && favorites.length > 0;
  const room = !settled || others ? "wall:min-h-[var(--amb-foot-room)]" : say ? "wall:min-h-[var(--amb-hint-row)]" : "";
  // With no apps to pin it's the Hold button alone, which is there once
  // something takes turns: known only when the stage has been measured,
  // after the first the screen shows. On a board whose parts mostly do, its
  // room is kept from the start.
  if (!offers && !turning && (!mayTurn || still)) return null;
  return (
    <div
      ref={foot}
      data-ambient-foot
      // Alone, the Hold button sits in the page's own margin, clear of the
      // stage and of the screen's edge (#892: it touched the panels, four
      // pixels from the edge), and only on a wall, where things turn.
      className={`mt-auto flex-col ${others ? "justify-center" : "justify-end"} ${
        offers ? `flex ${room}` : "hidden wall:-mt-[1vmin] wall:-mb-[1.5vmin] wall:flex wall:min-h-11 wall:justify-center"
      }`}
    >
      <div className={`relative flex justify-center gap-x-[var(--amb-fav-gap)] ${some ? "items-start" : "items-center"}`}>
        <span ref={ruler} aria-hidden className="pointer-events-none invisible absolute ml-[var(--amb-fav-gap)] hidden h-0 w-[var(--amb-fav-least)] wall:block" />
        {(some || say) && turning && (
          // As much room as the Hold button, at the other end while there's
          // room for it: the row stays in the middle of the screen.
          <div aria-hidden data-ambient-balance className="invisible hidden min-w-0 shrink-[999] overflow-hidden wall:block">
            <Hold ghost />
          </div>
        )}
        {some && (
          <nav aria-label="Favorites" onPointerDown={press} onFocus={focus} onBlur={blur} className="relative min-w-0">
            {/* On a wall the rows lie over each other, so the foot is as tall
                as its tallest and nothing moves as they turn. */}
            <div className="wall:grid wall:grid-cols-[minmax(0,1fr)]">
              {rows.map(([from, to], k) => (
                <ul
                  key={k}
                  data-row={k}
                  data-ambient-row={rows.length > 1 ? (k === on ? "on" : "off") : undefined}
                  className={`ambient-turn flex flex-wrap justify-center gap-x-[var(--amb-fav-gap)] gap-y-[2vmin] wall:col-start-1 wall:row-start-1 wall:flex-nowrap ${
                    k === on ? "" : "wall:pointer-events-none wall:opacity-0"
                  }`}
                >
                  {pinned.slice(from, to).map((app) => {
                    const status = marks ? statuses?.get(app.id) : undefined;
                    const state = status && !status.up ? (status.maintenance ? "under maintenance" : "down") : null;
                    return (
                      <li key={app.id} className="w-[var(--amb-fav)] wall:min-w-[var(--amb-fav-least)]">
                        <a href={app.url} target="_blank" rel="noreferrer" className="flex w-full flex-col items-center gap-[0.8vmin] rounded-2xl p-1 text-center">
                          <span className="relative flex size-[var(--amb-fav-icon)] items-center justify-center rounded-[28%] bg-fg/5 ring-1 ring-fg/10" aria-hidden>
                            <Icon icon={app.icon} name={app.name} size={48} className={`size-[58%] ${state === "down" ? "opacity-60 grayscale" : ""}`} />
                            {/* Down is a hollow ring, as on the board's own
                                tiles, so it reads by shape as well as colour. */}
                            {state && (
                              <span
                                data-ambient-mark={state}
                                className={`absolute -top-[0.35vmin] -right-[0.35vmin] size-[clamp(0.9rem,2.2vmin,1.3rem)] rounded-full border-[3px] bg-[var(--background)] ${
                                  state === "down" ? "border-status-down" : "border-status-info"
                                }`}
                              />
                            )}
                          </span>
                          <span className="line-clamp-2 w-full text-[clamp(0.85rem,1.9vmin,1.05rem)] leading-tight font-semibold break-words text-ink-90">
                            {app.name}
                            {state && <span className="sr-only">, {state}</span>}
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              ))}
            </div>
            {/* In the page's margin under them, so they take no room. */}
            <span className="absolute top-full left-1/2 mt-[calc((3vmin-clamp(8px,1.1vmin,11px))/2)] hidden -translate-x-1/2 wall:flex">
              <Dots count={rows.length} at={on} of="favorites" />
            </span>
          </nav>
        )}
        {say && <p className="max-w-[40em] text-center text-[clamp(0.95rem,2.2vmin,1.3rem)] leading-snug text-ink-60">{say}</p>}
        {turning && (
          // Level with the icons, not with their names.
          <div ref={beside} className={`hidden shrink-0 wall:block ${some ? "wall:mt-[calc(0.25rem+(var(--amb-fav-icon)-2.75rem)/2)]" : ""}`}>
            <Hold />
          </div>
        )}
      </div>
    </div>
  );
}
