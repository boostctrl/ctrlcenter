"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import IconTile from "../IconTile";
import { useFavorites, useMyDashboard } from "../PrefsProvider";
import { useStatuses } from "../StatusProvider";
import { useAppLink } from "../useAppLink";
import { evenPages } from "@/lib/ambient";
import { boardApps } from "@/lib/schema";
import { Dots, FAVORITES, HOLD_MS, Hold, useByHand, useReady, useTicked, useTicks, useTurning, whenFontsIn } from "./turns";
import type { PublicApp } from "@/lib/widgets/public";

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
// How long after everything is read and set (the fonts in) the room the
// foot kept and didn't need is let go: sooner than the view is first shown
// (READY_MS, in ./turns), so it's let go unseen. And the longest that's
// waited for while something is still being read: well past the few
// seconds a calendar or a feed is given to answer, so the room is never
// kept for good.
export const SETTLE_MS = 120;
export const SETTLE_MOST_MS = 30_000;

// The apps the foot offers to pin: the board's own, or, where favorites
// stand in for its apps cards (`among`), those cards'. None where the board
// has neither a favorites row nor apps, nor one this person hid, pinned or
// not (#1056).
export function offeredApps(apps: PublicApp[], shown: boolean, among?: string[], hidden: ReadonlySet<string> = new Set()): PublicApp[] {
  if (!shown) return [];
  const allowed = among ? new Set(among) : null;
  return boardApps(apps).filter((a) => (allowed === null || allowed.has(a.id)) && !hidden.has(a.id));
}

export default function Foot({
  apps,
  favorites: shown,
  among,
  marks = false,
  mayTurn = false,
  reading = false,
}: {
  apps: PublicApp[];
  // The board has a favorites row, or apps for them to stand in for.
  favorites: boolean;
  // Where they stand in for the board's apps cards, the apps those cards
  // show: no other is offered.
  among?: string[];
  // Status checks are on: one that's down says so.
  marks?: boolean;
  // The board has what mostly takes turns (panels), so there'll likely be
  // a Hold button; and a calendar or a feed on it has never answered and is
  // still being read, so it isn't known yet what will.
  mayTurn?: boolean;
  reading?: boolean;
}) {
  const link = useAppLink();
  const { favorites, loaded } = useFavorites();
  const { hiddenApps } = useMyDashboard();
  const statuses = useStatuses();
  const turning = useTurning();
  const offered = offeredApps(apps, shown, among, hiddenApps);
  const offers = offered.length > 0;
  const byId = new Map(offered.map((a) => [a.id, a]));
  const pinned = favorites.map((id) => byId.get(id)).filter((a): a is PublicApp => a !== undefined);
  const some = pinned.length > 0;

  // The foot's room is there from the first the page is laid out, whatever
  // comes to stand in it (#904: it came after the page, with the hint and
  // the Hold button, and moved the panels a finger's height). What it turns
  // out not to need is let go (`settled`) a moment after everything is read
  // and set, the fonts too: before the stage and the foot are first shown
  // (#905: the favorites' room closed up to them at the first turn, ten
  // seconds in, and the panels grew). What's still being read is waited
  // for, since it may bring something that turns, but not for ever. And
  // once the view is on show with something taking turns, what the foot
  // still keeps (for a calendar that answered late) goes at the next turn,
  // when the stage changes anyway, not the moment the answer comes.
  const ticked = useTicked();
  const ready = useReady();
  const onShow = useRef(ready);
  useEffect(() => {
    onShow.current = ready;
  });
  const [still, setStill] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const undo = whenFontsIn(() => {
      timer = setTimeout(
        () => {
          if (!(onShow.current && turning)) setStill(true);
        },
        reading ? SETTLE_MOST_MS : SETTLE_MS
      );
    });
    return () => {
      undo();
      clearTimeout(timer);
    };
  }, [reading, turning]);
  // The Hold button is there once something takes turns: known only when
  // the stage has been measured. On a board whose parts mostly do, its
  // place is kept from the start, beside the favorites or the line about
  // them, with as much at their other end (#905: it came a moment after
  // that line and pushed it aside), until it's plain that nothing turns.
  // With no apps to pin, the foot is that button alone.
  const holdRoom = turning || (mayTurn && !still);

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
      const style = getComputedStyle(el);
      const width = el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      setMost(least > 0 ? Math.max(1, Math.floor((width - taken + gap) / (least + gap))) : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (beside.current) observer.observe(beside.current);
    return () => observer.disconnect();
  }, [some, holdRoom]);
  const rows = most > 0 ? evenPages(pinned.length, most) : [[0, pinned.length]];

  // Which row is on. One with the keyboard's focus in it stays, and comes
  // on when the focus reaches it: every favorite can be tabbed to. The
  // keyboard's only: a favorite that's tapped keeps the focus after it has
  // opened its app, and that isn't to stop the rows for good. Nor is one
  // opened with a key: back from the app, they turn again. Nor is a
  // keyboard left alone: it holds its row as long as the Hold button
  // holds, from its last key (#903: the rows stopped until the focus left).
  // A key there brings the row it's on back.
  const [tick, setTick] = useState(0);
  const focused = useRef(false);
  const since = useRef(0);
  const tapped = useRef(false);
  // The row the focus brought on, at once: faded in, it stood over the
  // last one's ghost as the focus reached it (#947).
  const [jumped, setJumped] = useState(false);
  useTicks("favorites", rows.length > 1, () => {
    if (focused.current && Date.now() - since.current >= HOLD_MS) focused.current = false;
    if (!focused.current) {
      setTick((was) => was + 1);
      setJumped(false);
    }
  });
  const on = Math.floor(tick / ROW_TICKS) % rows.length;
  // A swipe over them, or a tap on their dots.
  useByHand(FAVORITES, rows.length > 1, (by) => {
    focused.current = false;
    setTick((was) => ((Math.floor(was / ROW_TICKS) + by + rows.length) % rows.length) * ROW_TICKS);
    setJumped(false);
  });
  const press = () => {
    tapped.current = true;
    focused.current = false;
  };
  const hold = (e: FocusEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    if (tapped.current) return;
    focused.current = true;
    since.current = Date.now();
    const row = Number((e.target as HTMLElement).closest("[data-row]")?.getAttribute("data-row") ?? -1);
    if (row >= 0 && row !== on) {
      setTick(row * ROW_TICKS);
      setJumped(true);
    }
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

  // What's pinned was known when the view was first drawn: it was come to
  // from another page of the site, not loaded. The foot is then drawn as it
  // will stay, with no room to keep or to let go.
  const [known] = useState(loaded);
  const settled = known || ticked || still;
  // On a page that was loaded, what's pinned is read from this browser
  // after the first render. Until then the foot starts with the room of
  // what will stand in it (--amb-foot-room, which the page is marked for
  // before it's drawn): a row of favorites whose names take two lines, the
  // most they may need, or on a tablet with nothing pinned, the Hold
  // button's. They stand at the foot of it, so they're where they'll stay
  // when it closes up to them once settled: the room over them goes to the
  // stage.
  // With none of this board's pinned, the foot is the Hold button alone,
  // as on a board with no apps to pin. It used to say "Pin apps as
  // favorites on this tablet to open them from here" (#892), which the
  // household read every day and couldn't act on there (#819): the board
  // itself says it, where the pinning is done (WallScreen).
  const none = loaded && !some;
  const row = offers && !none;
  const room = settled ? "" : "wall:min-h-[var(--amb-foot-room)]";
  if (!row && !holdRoom) return null;
  return (
    <div
      ref={foot}
      data-ambient-foot
      // Alone, the Hold button sits in the page's own margin, clear of the
      // stage and of the screen's edge (#892: it touched the panels, four
      // pixels from the edge), and only on a wall, where things turn.
      // Beside the favorites it stands clear of the kiosk's corners, as
      // they do (--kiosk-clear, components/Kiosk.tsx): a hold on it there
      // was a hold in the corner, and left the wall screen (#819).
      // With apps to pin and none pinned, it keeps to the room it started
      // with (the Hold button's, where the page was marked as having none).
      className={`mt-auto flex-col justify-end wall:px-[max(0px,calc(var(--kiosk-clear,0px)-3vmin))] ${
        row ? `flex ${room}` : `hidden wall:flex wall:min-h-[var(--amb-hold)] wall:justify-center ${offers ? "" : "wall:-mb-[1vmin]"}`
      }`}
    >
      <div className={`relative flex justify-center gap-x-[var(--amb-fav-gap)] ${some ? "items-start" : "items-center"}`}>
        <span ref={ruler} aria-hidden className="pointer-events-none invisible absolute ml-[var(--amb-fav-gap)] hidden h-0 w-[var(--amb-fav-least)] wall:block" />
        {row && holdRoom && (
          // As much room as the Hold button, at the other end while there's
          // room for it: the row stays in the middle of the screen.
          <div aria-hidden data-ambient-balance className="invisible hidden min-w-0 shrink-[999] overflow-hidden wall:block">
            <Hold ghost />
          </div>
        )}
        {some && (
          <nav aria-label="Favorites" onPointerDown={press} onFocus={hold} onKeyDown={hold} onBlur={blur} className="relative min-w-0">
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
                  style={jumped ? { transition: "none" } : undefined}
                >
                  {pinned.slice(from, to).map((app) => {
                    const status = marks ? statuses?.get(app.id) : undefined;
                    const state = status && !status.up ? (status.maintenance ? "under maintenance" : "down") : null;
                    return (
                      <li key={app.id} className="w-[var(--amb-fav)] wall:min-w-[var(--amb-fav-least)]">
                        <a href={app.url} {...link} className="flex w-full flex-col items-center gap-[0.8vmin] rounded-2xl p-1 text-center">
                          {/* One that's down has a ring round its tile (#905:
                              the "red ring" was a dot at its corner): whole
                              for down, with its icon greyed, and broken for
                              maintenance, so the two read by shape as well
                              as colour. */}
                          <span
                            data-ambient-mark={state ?? undefined}
                            // The theme's size of icons (#832) is in --amb-fav-icon,
                            // which the row's room is worked out from.
                            className={`relative flex size-[var(--amb-fav-icon)] items-center justify-center rounded-[var(--icon-radius,28%)] ${
                              state === "down"
                                ? "ring-[length:clamp(3px,0.55vmin,5px)] ring-status-down"
                                : state
                                  ? "outline-[length:clamp(3px,0.55vmin,5px)] outline-status-info outline-dashed"
                                  : ""
                            }`}
                            aria-hidden
                          >
                            <IconTile
                              icon={app.icon}
                              name={app.name}
                              className={`[--glyph:calc(var(--amb-fav-icon)*0.58)] [--glyph-max:calc(var(--amb-fav-icon)*0.58)] [--icon-scale:1] [--tile-radius:28%] [--tile:var(--amb-fav-icon)] ${state ? "[--tile-line:0%]" : ""}`}
                              iconClassName={state === "down" ? "opacity-60 grayscale" : ""}
                            />
                          </span>
                          {/* A long name breaks between its syllables, not
                              at whichever letter the tile ends on (#905:
                              "Vaultwarde", then "n"). */}
                          <span className="line-clamp-2 w-full text-[length:var(--amb-fav-name)] leading-tight font-semibold [overflow-wrap:anywhere] hyphens-auto text-ink-90">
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
            {/* In the page's margin under them, so they take no room: in the
                middle of it, or nearer the row, as far as right under it,
                so the kiosk's drift (6px, lib/kiosk.ts) leaves them 7px
                from the screen's edge where the margin has room for that
                (#947: in its middle they were 4px from the edge of a
                1024×600 tablet, which the drift took them over). */}
            <span className="absolute top-full left-1/2 mt-[clamp(0px,calc(3vmin-var(--amb-dot)-13px),calc((3vmin-var(--amb-dot))/2))] hidden -translate-x-1/2 wall:flex">
              <Dots count={rows.length} at={on} of="favorites" />
            </span>
          </nav>
        )}
        {holdRoom && (
          // Level with the icons, not with their names. Its place is kept,
          // unseen, until something turns.
          <div ref={beside} aria-hidden={turning ? undefined : true} className={`hidden shrink-0 wall:block ${turning ? "" : "invisible"} ${some ? "wall:mt-[calc(0.25rem+(var(--amb-fav-icon)-var(--amb-hold))/2)]" : ""}`}>
            <Hold ghost={!turning} />
          </div>
        )}
      </div>
    </div>
  );
}
