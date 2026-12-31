"use client";

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { buttonClasses } from "@/lib/buttons";
import { dotsAt } from "./dots";
import { AMBIENT_DAY_LISTED, columnEnds, groupColumns, inPages, nextTurn, panelColumns, type Turn } from "@/lib/ambient";

// How the ambient view's parts share the screen (#847). Under the clock is
// the stage: the week, then the panels. One panel fills its width, two or
// three share it, and more than fit take turns, a page of them at a time.
// A list inside a panel that holds more than its box does the same: a page
// at a time, an item never cut through. So does a day of the week with more
// on than its box holds, and the row of favorites under the stage (#892).
// Where even the week and one row of panels can't both be read, the week
// takes its turn with them. A tap holds what's on show, and a swipe turns to
// the next, or back, and holds that; reduced motion swaps without moving
// (.ambient-turn).
//
// All of it is measured, so none of it is known until the view's script has
// run. Until it has, and the fonts are in, the stage and the foot are kept
// out of sight (useReady, and .ambient in the stylesheet): what the screen
// first shows of them is what stays, where it used to show a guess and then
// set it right (#905: a full week drawn squeezed beside the panels, then
// taking the screen; text set small, then large). The clock never waits.

// How long a list's page stays, how many of those a page of panels stays at
// the least, and how long a tap holds before it lets go by itself (so a
// tap someone walked away from doesn't hide the rest for good).
export const TICK_MS = 10_000;
const PAGE_TICKS = 2;
export const HOLD_MS = 2 * 60_000;
// How far a finger goes across for a swipe, more across than up or down.
const SWIPE_PX = 48;
const CLICK_MS = 400;
const HOLD_WORDS = "two minutes";
// How long the fonts are waited for before the view is measured for good
// and shown, and how long after that it's given to come to rest: long
// enough for what a measure sets off to be drawn and measured again.
export const FONTS_MOST_MS = 1_500;
export const READY_MS = 250;
// A week that would take more turns than this to read through while it
// shares the stage has the stage to itself in its turn instead, where each
// day lists more at a time. Where that would save it more than a turn or
// so: a day lists AMBIENT_DAY_LISTED at a time at the most, so one with
// twenty events takes four turns with all the room there is, and five in a
// little less aren't worth its place over the panels.
const WEEK_PAGES_MOST = 3;
const WEEK_PAGES_SPARE = 1;
// How far, in pixels, the stage may be from the size a week being read
// stood in for the week still to be held at that height: a pixel of
// rounding isn't a tablet turned round.
const STOOD_SLACK = 2;
const NOT_STOOD = { box: 0, width: 0, height: 0 };
// Whether the page's script has drawn it: not in what the server sends.
const NEVER = () => () => {};
const ALWAYS = () => true;
const NOT_YET = () => false;
// Whether a week whose fullest day has `busiest` events, and takes `pages`
// turns where it shares the stage, is to take the stage in its turn.
export const weekCrowded = (pages: number, busiest: number): boolean =>
  pages > WEEK_PAGES_MOST && pages > Math.ceil(busiest / AMBIENT_DAY_LISTED) + WEEK_PAGES_SPARE;
// What the week reports its pages as: no widget's id has a dot in it.
export const WEEK_ID = "ambient.week";

// One clock for everything that takes turns, so they turn together, and
// one hold for all of it (#892: the favorites turn too, and the button that
// holds them is theirs as much as the stage's).
type Clock = {
  held: boolean;
  turning: boolean;
  // How many times it has ticked since the page came up. A hold stops the
  // count with the pages (#905: what was kept until the next turn was let go
  // under a hold all the same, so the panels grew and their lists were set
  // again while "held"): a hold keeps what's on show, all of it, and what
  // waits for a turn waits for the first one after it.
  ticks: number;
  toggle: () => void;
  // Turns the stage by hand, one on or one back, and holds it there: the list
  // `on` (a panel's id, or the week's), every list in turn (EVERY), or the
  // panels; or the rows of favorites (FAVORITES). They know how, the stage and
  // the favorites: each says so with `byHand`, null once it has nothing that
  // turns.
  step: Step;
  byHand: (whose: typeof STAGE | typeof FAVORITES, turn: Step | null) => void;
  // Whatever takes turns joins with what it does at each tick, and leaves
  // with null.
  join: (id: string, tick: (() => void) | null) => void;
  // The view has been measured with its fonts in, and has come to rest.
  ready: boolean;
};
type Step = (by: 1 | -1, on?: string) => void;
const EVERY = "ambient.every";
const STAGE = "ambient.stage";
export const FAVORITES = "ambient.favorites";
const ClockContext = createContext<Clock>({ held: false, turning: false, ticks: 0, toggle: () => {}, step: () => {}, byHand: () => {}, join: () => {}, ready: true });

// Runs `then` once the page's fonts are in, or after FONTS_MOST_MS without
// them: text is measured for good only then. Gives what undoes it.
export function whenFontsIn(then: () => void): () => void {
  let over = false;
  const go = () => {
    if (over) return;
    over = true;
    clearTimeout(most);
    then();
  };
  const most = setTimeout(go, FONTS_MOST_MS);
  void (document.fonts?.ready ?? Promise.resolve()).then(go);
  return () => {
    over = true;
    clearTimeout(most);
  };
}

export function Turning({ children }: { children: ReactNode }) {
  // Which hold it is, 0 for none: one taken again lasts its whole time again.
  const [hold, setHold] = useState(0);
  const held = hold > 0;
  const turners = useRef(new Map<string, () => void>());
  const [turning, setTurning] = useState(false);
  const [ticks, setTicks] = useState(0);
  const join = useCallback((id: string, tick: (() => void) | null) => {
    if (tick) turners.current.set(id, tick);
    else turners.current.delete(id);
    setTurning(turners.current.size > 0);
  }, []);
  useEffect(() => {
    // Nothing ticks under a hold; let go, the next turn is a whole tick on.
    if (!turning || held) return;
    const timer = setInterval(() => {
      for (const tick of [...turners.current.values()]) tick();
      setTicks((was) => was + 1);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [held, turning]);
  // A hold lets go by itself.
  useEffect(() => {
    if (hold === 0) return;
    const timer = setTimeout(() => setHold(0), HOLD_MS);
    return () => clearTimeout(timer);
  }, [hold]);
  const toggle = useCallback(() => setHold((was) => (was ? 0 : 1)), []);
  const hands = useRef(new Map<string, Step>());
  const byHand = useCallback<Clock["byHand"]>((whose, turn) => void (turn ? hands.current.set(whose, turn) : hands.current.delete(whose)), []);
  const step = useCallback<Step>((by, on) => {
    // One row of favorites doesn't turn, so the panels do.
    const own = on === FAVORITES ? hands.current.get(FAVORITES) : undefined;
    const turn = own ?? hands.current.get(STAGE);
    if (!turn) return;
    turn(by, on === FAVORITES ? undefined : on);
    setHold((was) => was + 1);
  }, []);
  // Ready a moment after the fonts are in: what's measured before that is
  // measured again with them.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const undo = whenFontsIn(() => {
      timer = setTimeout(() => setReady(true), READY_MS);
    });
    return () => {
      undo();
      clearTimeout(timer);
    };
  }, []);
  const clock = useMemo(() => ({ held: held && turning, turning, ticks, toggle, step, byHand, join, ready }), [held, turning, ticks, toggle, step, byHand, join, ready]);
  return <ClockContext value={clock}>{children}</ClockContext>;
}

// Whether the view has been measured and has come to rest: the stage and
// the foot are shown from then (.ambient, in the stylesheet).
export function useReady(): boolean {
  return useContext(ClockContext).ready;
}

// What the view is drawn from, kept as it was for as long as a hold lasts
// (#905): what a slow calendar or the ten-minute refresh brings while the
// screen is held joins it when the hold is let go, not under the finger.
export function useHeldAs<V extends Record<string, unknown>>(value: V): V {
  const { held } = useContext(ClockContext);
  const [was, setWas] = useState({ held: false, value });
  if (!held) {
    const same = Object.keys(value).every((part) => Object.is(value[part], was.value[part]));
    if (was.held || !same) setWas({ held: false, value });
    return value;
  }
  if (!was.held) setWas({ held: true, value: was.value });
  return was.value;
}

// Turns by hand while `active`, as a swipe over them or a tap on their dots says.
export function useByHand(whose: typeof FAVORITES, active: boolean, turn: (by: 1 | -1) => void): void {
  const { byHand } = useContext(ClockContext);
  const latest = useRef(turn);
  useEffect(() => {
    latest.current = turn;
  });
  useEffect(() => {
    if (!active) return;
    byHand(whose, (by) => latest.current(by));
    return () => byHand(whose, null);
  }, [whose, active, byHand]);
}

// Takes turns while `active`: `tick` runs every TICK_MS, unless held.
export function useTicks(id: string, active: boolean, tick: () => void): void {
  const { join } = useContext(ClockContext);
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!active) return;
    join(id, () => latest.current());
    return () => join(id, null);
  }, [id, active, join]);
}

// What stood while something slow was read is let go at the next turn, not
// the moment its answer comes: the screen then changes as its pages turn,
// not under someone's eyes (#892). With nothing turning there's no next
// turn to wait for, and it's let go at once, in the same step as what came.
//
// Whether what was `on` is still kept: while it's on, and from then until
// the next tick.
export function useKept(on: boolean): boolean {
  const { turning, ticks } = useContext(ClockContext);
  // `since`: the tick it went off at, once it has.
  const [was, setWas] = useState<{ kept: boolean; since: number | null }>({ kept: on, since: null });
  if (on) {
    if (!was.kept || was.since !== null) setWas({ kept: true, since: null });
    return true;
  }
  if (!was.kept) return false;
  if (!turning || (was.since !== null && ticks !== was.since)) {
    setWas({ kept: false, since: null });
    return false;
  }
  if (was.since === null) setWas({ kept: true, since: ticks });
  return true;
}

// The same for how the whole view is laid out (#904: a board that turned
// out to have little on it was laid out again, clock and all, the moment
// its calendar answered). `from` is what the view is drawn from, and `key`
// how that lays it out. While something turns, a change of `key` waits for
// the next tick, and until then the view is drawn from what it had: never
// from the new in the old layout, which would be a third thing to see.
// Gives what to draw from. `from`'s parts are compared one by one, so it
// may be put together anew at each render.
export function useAtTurn<K, V extends Record<string, unknown>>(key: K, from: V): V {
  const { turning, ticks } = useContext(ClockContext);
  const [was, setWas] = useState({ key, from, ticks, waiting: false });
  if (Object.is(key, was.key) || !turning || (was.waiting && ticks !== was.ticks)) {
    const same = Object.is(key, was.key) && Object.keys(from).every((part) => Object.is(from[part], was.from[part]));
    if (was.waiting || !same) setWas({ key, from, ticks, waiting: false });
    return from;
  }
  if (!was.waiting) setWas({ ...was, ticks, waiting: true });
  return was.from;
}

// Whether the screen is one the view fills (the stylesheet's `wall`), where
// its parts take turns; off one, a phone, everything is listed. A wall
// until it's known, and wherever it can't be asked.
const WALL = "(min-width: 768px) and (min-height: 480px)";
export function useWall(): boolean {
  const [wall, setWall] = useState(true);
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(WALL);
    const read = () => setWall(query.matches);
    read();
    query.addEventListener("change", read);
    return () => query.removeEventListener("change", read);
  }, []);
  return wall;
}

// What a panel reads: the ticks since its page came on show, how many of
// them the longest list beside it takes (`cycle`), and where it says how
// many pages its own list has.
type Turns = { turn: number; cycle: number; report: (id: string, pages: number) => void };
const TurnsContext = createContext<Turns>({ turn: 0, cycle: 1, report: () => {} });

// Which of its `pages` something is on, `turn` ticks in, beside others the
// longest of which has `cycle`. They turn together and start again
// together (#892: each went round by itself, so a short list slid back to
// its start while its neighbour went on): one with fewer pages shares the
// longest's time out between its own, each on for as long as the next
// (#947: Coming up's first page was on for one turn of five, its second
// for four).
export const pageAt = (turn: number, pages: number, cycle: number): number => {
  if (pages <= 1) return 0;
  const all = Math.max(cycle, pages);
  // Turned back by hand, `turn` can be under 0.
  return Math.min(pages - 1, Math.floor((((turn % all) + all) % all) * pages / all));
};

// Turned by hand, one on (1) or one back (-1). On a list of `own` pages it's that
// list that turns, with those beside it, the longest of which has `longest`;
// past its last or its first, and on what has no pages of its own, it's the
// panels, from the start of their lists. With one page of panels its lists go
// round.
export function turnedBy(turn: Turn, by: 1 | -1, pages: number, longest: number, own: number): Turn {
  const alone = pages <= 1;
  const list = own > 1 ? own : alone ? longest : 0;
  const at = alone ? turn.tick : (turn.tick - turn.since) % longest;
  const tick = turn.tick + by;
  for (let n = 1; list > 1 && n <= longest; n++) {
    const to = at + by * n;
    if (!alone && (to < 0 || to >= longest)) break;
    if (pageAt(to, list, longest) === pageAt(at, list, longest)) continue;
    return alone ? { ...turn, tick: to } : { ...turn, tick, since: tick - to };
  }
  return alone ? { ...turn, tick } : { tick, page: ((turn.page % pages) + by + pages) % pages, since: tick };
}

// The ticks since what this is in came on show, for something with `pages`
// of its own to turn through: the stage keeps it on show until it has.
export function useTurn(id: string, pages: number): { turn: number; cycle: number } {
  const { turn, cycle, report } = useContext(TurnsContext);
  // Before the screen is drawn: how the stage is laid out follows from it.
  useLayoutEffect(() => {
    report(id, pages);
    return () => report(id, 0);
  }, [id, pages, report]);
  return { turn, cycle };
}

// How many pages a list's items run to (.ambient-pages lays them out as
// columns to the side): where its last item ends, in boxes. One anywhere
// nothing can be measured, and off a wall, where the list is whole.
function pagesIn(el: HTMLElement): number {
  const last = el.lastElementChild;
  const width = el.clientWidth;
  if (!last || width === 0) return 1;
  const style = getComputedStyle(el);
  if (style.position !== "absolute") return 1;
  const gap = parseFloat(style.columnGap) || 0;
  // An item taller than the box runs over several; its last piece counts.
  const pieces = last.getClientRects();
  const end = pieces[pieces.length - 1];
  if (!end) return 1;
  return Math.max(1, Math.floor((end.right - el.getBoundingClientRect().left - 1) / (width + gap)) + 1);
}

// How many columns a page of the list has: as many as the stylesheet's
// least width for one goes into it (--page-columns: "1", or "12em").
function columnsOf(list: HTMLElement): number {
  const style = getComputedStyle(list);
  const count = parseInt(style.columnCount, 10);
  if (count > 0) return count;
  const least = parseFloat(style.columnWidth);
  const gap = parseFloat(style.columnGap) || 0;
  return least > 0 ? Math.max(1, Math.floor((list.clientWidth + gap) / (least + gap))) : 1;
}

// Shares a list's items evenly over the pages it takes (#883: Coming up's
// second page held one item, the numbers' a lone "412 W"): as many to a
// page as to any other, give or take one, and within a page as many to a
// column, each column ended where its share is. On one page too (#905:
// four things coming up stood three in one column and one in the next, and
// two stood one over the other beside an empty half). Says whether that
// came out, and leaves the list as it found it when it didn't: where a
// column's share is taller than the column, or the browser doesn't end a
// column on request.
function spread(list: HTMLElement, pages: number): boolean {
  const items = [...list.children] as HTMLElement[];
  const origin = list.getBoundingClientRect().left;
  const stride = list.clientWidth + (parseFloat(getComputedStyle(list).columnGap) || 0);
  const pageOf = (item: HTMLElement) => Math.floor((item.getBoundingClientRect().left - origin + 1) / stride);
  const columns = columnsOf(list);
  if ((pages < 2 && columns < 2) || items.length < 2 || items.some((item) => item.getClientRects().length > 1)) return false;
  const share = (of: number, over: number, at: number) => Math.floor(of / over) + (at < of % over ? 1 : 0);
  if (keepGroups(list, items, pages, columns)) return true;
  const firsts: number[] = [];
  let next = 0;
  for (let page = 0; page < pages; page++) {
    firsts.push(next);
    const onPage = share(items.length, pages, page);
    for (let column = 0; column < columns; column++) {
      const inColumn = share(onPage, columns, column);
      next += inColumn;
      if (inColumn > 0 && next < items.length) items[next - 1].style.breakAfter = "column";
    }
  }
  const came = pagesIn(list) === pages && !cut(list) && firsts.every((first, page) => first < items.length && pageOf(items[first]) === page);
  if (!came) for (const item of items) item.style.breakAfter = "";
  return came;
}

// The item before a list's second group, where it has one: the group starts
// at the item marked data-starts.
const beforeGroup = (list: HTMLElement) => ([...list.children] as HTMLElement[]).find((item) => (item.nextElementSibling as HTMLElement | null)?.dataset.starts !== undefined) ?? null;

// The same for a list of two groups, the second from its item marked
// data-starts (#1229: a card's three holidays stood one under the moon and
// two in the next column): each group has columns of its own, as many as
// leave the fullest column of either the least full, and that fit. Where
// none do, only the second group's start is kept, in a column of its own.
function keepGroups(list: HTMLElement, items: HTMLElement[], pages: number, columns: number): boolean {
  const start = items.findIndex((item) => item.dataset.starts !== undefined);
  const all = pages * columns;
  if (start < 1 || all < 2) return false;
  const ways = groupColumns(start, items.length - start, all, columns).map((first) => [
    ...columnEnds(start, first),
    ...columnEnds(items.length - start, all - first).map((end) => start + end),
  ]);
  for (const ends of [...ways, [start]]) {
    for (const end of ends) if (end < items.length) items[end - 1].style.breakAfter = "column";
    if (pagesIn(list) <= pages && !cut(list) && items[start].getBoundingClientRect().left > items[start - 1].getBoundingClientRect().left) return true;
    for (const item of items) item.style.breakAfter = "";
  }
  return false;
}

// The same by another way, where that one doesn't come out: the list is cut
// to the least height that takes no more pages, so no page is fuller than
// it need be for the last to be nearly empty. Never under its tallest item,
// which a shorter column would cut through.
function balance(list: HTMLElement, pages: number): void {
  const full = list.parentElement?.clientHeight ?? 0;
  let low = Math.ceil(Math.max(0, ...[...list.children].map((item) => item.getBoundingClientRect().height)));
  let high = full;
  if (pages < 2 || low >= high) return;
  const at = (height: number) => {
    list.style.bottom = `${full - height}px`;
    return pagesIn(list);
  };
  if (at(low) <= pages) return;
  while (high - low > 1) {
    const mid = (low + high) / 2;
    if (at(mid) <= pages) high = mid;
    else low = mid;
  }
  at(Math.ceil(high));
}

// An item cut through by its box: one taller than a page runs on over the
// next, a line or two alone there.
const cut = (list: HTMLElement) => [...list.children].some((item) => item.getClientRects().length > 1);

// The list's columns as they're drawn, each with its items, the page it's
// on, and how much of its height they leave under them.
function columnsDrawn(list: HTMLElement): { items: HTMLElement[]; page: number; spare: number }[] {
  const box = list.getBoundingClientRect();
  const stride = list.clientWidth + (parseFloat(getComputedStyle(list).columnGap) || 0);
  const byLeft = new Map<number, HTMLElement[]>();
  for (const item of [...list.children] as HTMLElement[]) {
    const left = Math.round(item.getBoundingClientRect().left);
    byLeft.set(left, [...(byLeft.get(left) ?? []), item]);
  }
  return [...byLeft.entries()].map(([left, items]) => ({
    items,
    page: stride > 0 ? Math.floor((left - box.left + 1) / stride) : 0,
    spare: box.bottom - items[items.length - 1].getBoundingClientRect().bottom - (items[0].getBoundingClientRect().top - box.top),
  }));
}

// How far apart, at the most, two items of a list are moved by the room
// their box has left over, in ems of its text: past that they'd read as
// two things adrift, not as a list, and the rest goes over and under them.
const AIR_MOST = 1.4;
// How far apart, at the most, side by side columns may start, in ems,
// to be started level instead: a few pixels apart, they read as a column
// out of line (#947: the third of three stood 4px under the others).
const LEVEL_MOST = 0.5;

// How far under the least size a panel's text may go to keep it to one
// page where at that size it takes two (fit, #947).
export const NEAR_LEAST = 0.85;

// What a list's box has left over once its text is as large as it goes is
// shared out, so a panel isn't a list at the top of an empty box (#905:
// two things coming up over a blank third, a headline alone over a blank
// half). A list's items stand evenly down each column, with as much room
// over the first and under the last as between two, or more where that
// would part them too far (AIR_MOST): one alone stands in the middle. A
// note is words to read down, so it keeps its own spacing and stands in
// the middle of its box as it is. Undone where it would turn a page more.
function air(list: HTMLElement, items: boolean, pages: number): void {
  const columns = columnsDrawn(list);
  if (columns.length === 0) return;
  // A list cut short to even its pages (balance) stands in the middle of
  // the box it was cut from: moved down, as tall as it was.
  const short = parseFloat(list.style.bottom) || 0;
  let down = short / 2;
  if (items) {
    const em = parseFloat(getComputedStyle(list).fontSize) || 0;
    // Each column by its own room. A full column has none, so it stands
    // where it is, filling its box: nothing on another page can be seen to
    // jump from it.
    const spaced = columns.map((column) => {
      // A hair short of it all, so a rounded pixel doesn't end the column early.
      const spare = column.spare - 1;
      const between = Math.floor(Math.min(spare / (column.items.length + 1), AIR_MOST * em));
      return { ...column, between, over: Math.floor((spare - between * (column.items.length - 1)) / 2) };
    });
    for (const column of spaced) {
      if (column.over < 1) continue;
      // Beside others that would start a hair from it, at the same height.
      const beside = spaced.filter((other) => other.page === column.page).map((other) => Math.max(0, other.over));
      const over = Math.max(...beside) - Math.min(...beside) <= LEVEL_MOST * em ? Math.min(...beside) : column.over;
      column.items.forEach((item, i) => (item.style.paddingTop = `${i === 0 ? over : column.between}px`));
    }
    if (pagesIn(list) !== pages || cut(list)) for (const item of [...list.children] as HTMLElement[]) item.style.paddingTop = "";
  } else {
    // By its tallest column, so its columns start level.
    down += Math.max(0, Math.min(...columns.map((column) => column.spare))) / 2;
  }
  down = Math.floor(down);
  if (down < 1) return;
  list.style.top = `${down}px`;
  list.style.bottom = `${short - down}px`;
}

// Sets a panel's text to the size that fills it (#883), and says how many
// pages its list then has. Never under the least a wall is read at
// (--amb-text): a box too small for its list at that size turns pages
// instead, where it used to shrink the text to a dashboard's. From there,
// the largest size, up to the most (--amb-text-most), that takes no more
// pages: so a short note is set large, not left in a corner of its card.
// What still takes several pages is shared evenly over them, and what room
// is left over is shared out too (air, above).
function fit(body: HTMLElement, list: HTMLElement): number {
  // From the list as the stylesheet has it.
  list.style.top = "";
  list.style.bottom = "";
  list.style.removeProperty("--amb-lines");
  for (const item of [...list.children] as HTMLElement[]) {
    item.style.breakAfter = "";
    item.style.paddingTop = "";
  }
  // Off a wall, and wherever nothing can be measured, the stylesheet's
  // size stands and the list is whole.
  if (list.clientWidth === 0 || getComputedStyle(list).position !== "absolute") {
    body.style.fontSize = "";
    return 1;
  }
  const at = (size: string) => {
    body.style.fontSize = size;
    return pagesIn(list);
  };
  const px = () => parseFloat(getComputedStyle(body).fontSize);
  let pages = at("var(--amb-text)");
  // A panel whose source is still being read says so in a line, set at the
  // least size and where the first of what comes will stand (#926: set to
  // fill its box, "Reading the news…" stood twice the size of the headlines
  // that took its place).
  if (body.hasAttribute("data-pending")) return pages;
  const items = list.tagName === "UL";
  // An item too tall for its box even at that size was cut through, its
  // last line alone on a page of its own (#892: a headline clipped
  // mid-line, then "Local news · 1 minute ago" with no headline, and eight
  // dots for six headlines). Its name gives up a line, then another, until
  // it's whole: from two, or from as many as the list says (a text's, #1416).
  if (items) {
    for (let lines = Number(list.dataset.lines ?? 2); lines > 0; lines--) {
      if (!cut(list)) break;
      list.style.setProperty("--amb-lines", String(lines));
      pages = pagesIn(list);
    }
  }
  // A list's second group starts a column of its own (#1229), and the text
  // is sized with it there. Side by side columns turn a second page for it,
  // rather than stand it under the first; past that, it's only where it
  // takes no page more.
  const last = items ? beforeGroup(list) : null;
  const apart = (most: number) => {
    if (!last) return;
    last.style.breakAfter = "column";
    const now = pagesIn(list);
    if (now <= most) pages = now;
    else last.style.breakAfter = "";
  };
  const beside = columnsOf(list) > 1;
  if (beside) apart(Math.max(pages, 2));
  // One that runs onto a second page at that size by little is set a
  // little under it, on one (#947: a note of three short lines split over
  // two pages, the second holding one of them): a page more to wait for is
  // worse to read from across a room than text a size smaller.
  if (pages === 2) {
    if (at(`calc(var(--amb-text) * ${NEAR_LEAST})`) === 1 && !(items && cut(list))) pages = 1;
    else at("var(--amb-text)");
  }
  if (!beside && pages > 1) apart(pages);
  let low = px();
  if (at("var(--amb-text-most)") > pages || (items && cut(list))) {
    let high = px();
    while (high - low > 0.5) {
      const mid = (low + high) / 2;
      if (at(`${mid}px`) <= pages && !(items && cut(list))) low = mid;
      else high = mid;
    }
    at(`${low}px`);
  }
  // A list's items are shared out by count. A note's blocks aren't alike (a
  // heading isn't to end a column), so it's evened by height.
  if (!(items && spread(list, pages))) balance(list, pages);
  air(list, items, pagesIn(list));
  return pagesIn(list);
}

// A panel's list: the refs for its body (whose text size everything inside
// is in ems of) and its .ambient-pages element, how many pages it has, and
// the one on show.
function usePages(id: string): { body: RefObject<HTMLDivElement | null>; list: RefObject<HTMLElement | null>; pages: number; at: number } {
  const body = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLElement | null>(null);
  const [pages, setPages] = useState(1);
  useLayoutEffect(() => {
    const el = list.current;
    const text = body.current;
    if (!el || !text || typeof ResizeObserver === "undefined") return;
    const measure = () => setPages(fit(text, el));
    measure();
    // Its card's box is the stage's to give (the text inside doesn't move
    // it), and changes with the screen and its neighbours; its items
    // change with the board, and their height once the fonts are in.
    const resized = new ResizeObserver(measure);
    resized.observe(text.parentElement ?? text);
    const changed = new MutationObserver(measure);
    changed.observe(el, { childList: true, subtree: true, characterData: true });
    void document.fonts?.ready.then(measure);
    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, []);
  const { turn, cycle } = useTurn(id, pages);
  return { body, list, pages, at: pageAt(turn, pages, cycle) };
}

// Which of several pages is on show, as dots: the one on show filled, the
// rest rings, so it reads by shape and each has an edge to see (#883: they
// were five faint pixels). The fill moves with what it stands for
// (.ambient-turn), not ahead of it. For the eye only. More pages than can be
// told apart as dots are counted in words (#1438: a list of a hundred things
// had eight, and went round them three times).
const DOTS_MOST = 8;
// A panel's heading is the same size on every card, whatever its text is at.
const LABEL_SIZE = "text-[length:max(calc(0.72*var(--amb-text)*var(--label-size,1)),0.75rem)]";
export function Dots({ count, at, of }: { count: number; at: number; of?: string }) {
  if (count < 2) return null;
  if (count > DOTS_MOST)
    return (
      <span aria-hidden data-ambient-dots={of} className={`${LABEL_SIZE} leading-tight font-bold tracking-[0.08em] whitespace-nowrap text-ink-60 tabular-nums`}>
        {(at % count) + 1} of {count}
      </span>
    );
  return (
    <span aria-hidden data-ambient-dots={of} className="flex shrink-0 items-center gap-[var(--amb-dot-gap)]">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} data-on={i === at % count ? "" : undefined} className="relative size-[var(--amb-dot)] rounded-full ring-[1.5px] ring-fg/60 ring-inset wall:ring-2">
          <span className={`ambient-turn absolute inset-0 rounded-full bg-fg/80 ${i === at % count ? "" : "opacity-0"}`} />
        </span>
      ))}
    </span>
  );
}

// One panel: a card with its name over a list that turns its own pages.
// Its text is sized to what it holds (fit, above), so one panel with the
// screen to itself reads from further off than three sharing it, and
// everything inside is in ems of that size. `columns` is how the list's
// items run across a page: "1", or the least width of a column ("16em")
// where a wide panel may hold several. The list's items are its direct
// children, each kept whole.
export function Panel({
  id,
  title,
  note,
  label,
  columns = "1",
  list = true,
  lines,
  whole,
  pending = false,
  children,
}: {
  id: string;
  // Its heading, where it has one, and what a screen reader calls it: one
  // name to a panel (uniqueNames in lib/ambient.ts).
  title?: string;
  // A word after the heading, whole however long that is.
  note?: string;
  label: string;
  columns?: string;
  // A list of items (the default), or blocks of text.
  list?: boolean;
  // The lines a list's item may have where it's too tall for its box, from
  // which it gives them up one by one (fit): two, unless it says.
  lines?: number;
  // How many columns its lines are kept whole in: its text is set no larger
  // than leaves a column the width of a short line (--amb-line).
  whole?: string;
  // It has nothing of its own to show (its source hasn't answered yet, or
  // answered with nothing): it says so in a line, and nothing else.
  pending?: boolean;
  children: ReactNode;
}) {
  const { body, list: ref, pages, at } = usePages(id);
  const track = "ambient-pages ambient-turn";
  const style = { "--page": at, "--page-columns": columns } as CSSProperties;
  return (
    <section
      aria-label={label}
      data-ambient-panel={id}
      className="ambient-panel glass-card min-w-0 p-[2vmin] [--surface-lift:0px] wall:min-h-0"
    >
      <div ref={body} data-prose={list ? undefined : ""} data-pending={pending ? "" : undefined} data-whole={whole ? "" : undefined} style={whole ? ({ "--amb-whole": whole } as CSSProperties) : undefined} className="ambient-panel-body flex flex-col gap-[1.1vmin] wall:h-full wall:min-h-0">
        {title && (
          // The same size on every card, whatever size its text is set at,
          // and larger in small capitals, as every label is (#1302).
          // It stops short of the dots beside it, where its list has pages.
          <h2
            className={`${note ? "flex" : "truncate"} ${LABEL_SIZE} leading-tight font-bold tracking-[0.16em] text-ink-60 section-label ${
              pages > DOTS_MOST ? "wall:mr-[7em]" : pages > 1 ? "wall:mr-[calc(var(--dots)*var(--amb-dot)+(var(--dots)-1)*var(--amb-dot-gap)+1.2vmin)]" : ""
            }`}
            style={{ "--dots": pages } as CSSProperties}
          >
            {note ? (
              <>
                <span className="truncate">{title}</span>
                <span className="shrink-0 whitespace-pre"> · {note}</span>
              </>
            ) : (
              title
            )}
          </h2>
        )}
        <div className="relative wall:min-h-0 wall:flex-1 wall:overflow-hidden">
          {list ? (
            <ul ref={ref as RefObject<HTMLUListElement | null>} data-lines={lines} className={track} style={style}>
              {children}
            </ul>
          ) : (
            <div ref={ref as RefObject<HTMLDivElement | null>} className={track} style={style}>
              {children}
            </div>
          )}
        </div>
      </div>
      {/* Beside the heading, level with it (#905: they were a few pixels in
          the card's top edge); on a card without one, in its top edge, so
          they take no room from the words. */}
      <span
        data-ambient-list-dots
        className={`absolute right-[2vmin] hidden items-center wall:flex ${
          title ? "top-[2vmin] h-[calc(1.25*max(0.72*var(--amb-text)*var(--label-size,1),0.75rem))]" : "top-[calc((2vmin-var(--amb-dot))/2)] h-[var(--amb-dot)]"
        }`}
      >
        <Dots count={pages} at={at} />
      </span>
    </section>
  );
}

// The room the stage has, off its rulers: its box and the gap between its
// parts, how many panels fit across and down it at ease, and whether the
// week and a row of panels under it can both be read.
type Room = { width: number; height: number; gap: number; across: number; down: number; fits: boolean };
// Until it's measured, and wherever it can't be: a tablet on its side.
const START: Room = { width: 0, height: 0, gap: 0, across: 3, down: 1, fits: true };
const within = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

// The rulers are the stylesheet's measures in pixels (.ambient): a panel's
// width and height at ease, the least height it's worth showing at, and the
// least the week needs. `quiet` is a week with no events on it, whose ruler
// is then the shorter one: measured again when that changes.
type Rulers = { panel: RefObject<HTMLElement | null>; least: RefObject<HTMLElement | null>; week: RefObject<HTMLElement | null> };

function useRoom(stage: RefObject<HTMLElement | null>, rulers: Rulers, quiet: boolean): Room {
  const [room, setRoom] = useState(START);
  useLayoutEffect(() => {
    const el = stage.current;
    const panel = rulers.panel.current;
    const least = rulers.least.current;
    const week = rulers.week.current;
    if (!el || !panel || !least || !week || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      // Off a wall the rulers are gone, and every part is listed.
      let next = START;
      if (panel.offsetHeight > 0) {
        const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
        next = {
          width: el.clientWidth,
          height: el.clientHeight,
          gap,
          across: within(Math.floor((el.clientWidth + gap) / (panel.offsetWidth + gap)), 1, 3),
          // With the stage to themselves, two rows where they fit at ease.
          down: within(Math.floor((el.clientHeight + gap) / (panel.offsetHeight + gap)), 1, 2),
          // The week stays while a row of panels under it is still worth
          // reading; on a shorter stage it takes its turn with them.
          fits: el.clientHeight >= week.offsetHeight + gap + least.offsetHeight,
        };
      }
      setRoom((was) =>
        was.width === next.width && was.height === next.height && was.gap === next.gap && was.across === next.across && was.down === next.down && was.fits === next.fits ? was : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stage, rulers.panel, rulers.least, rulers.week, quiet]);
  return room;
}

// A panel of the stage. One that's `leaving` has nothing left to show: it's
// on only where it stood while a calendar was read, until the next turn.
export type StagePanel = { id: string; node: ReactNode; leaving?: boolean };

// `week` draws the week, larger where it has the stage to itself; null
// where the board has none. `quiet` when it has no events: a week of
// weather alone needs little room on a tablet on its side, and stays over
// the panels on a screen where a week of events takes its turn with them.
// `weekKey` changes with what's on the week, and `weekBusiest` is the most
// events any of its days has. `reserve` while its calendar is still being
// read: the week then stands as tall as an ordinary one (it draws that
// room itself), and what it stood at is kept once its events come, so the
// panels under it don't move for them, then or at a turn (#892, #904,
// #926); only a week that turns out to have nothing on is let go, at the
// next turn. `keep` while a feed is still being read: a panel that's
// leaving stays until the turn after (#903). `fill` on a board with little
// on it, where a week of weather takes the whole stage.
export function Stage({
  week,
  weekKey = "",
  weekBusiest = 0,
  quiet = false,
  reserve = false,
  keep = false,
  fill = false,
  panels: all,
}: {
  // `held`: its events are in, and it's kept as tall as it stood without.
  week: ((large: boolean, held: boolean) => ReactNode) | null;
  weekKey?: string;
  weekBusiest?: number;
  quiet?: boolean;
  reserve?: boolean;
  keep?: boolean;
  fill?: boolean;
  panels: StagePanel[];
}) {
  const stage = useRef<HTMLDivElement>(null);
  const panelRuler = useRef<HTMLDivElement>(null);
  const leastRuler = useRef<HTMLDivElement>(null);
  const weekRuler = useRef<HTMLDivElement>(null);
  // What stood while a calendar was being read is let go at the next turn,
  // not the moment its events come (useKept). Until then the week is `held`
  // at the height it stood at, and a panel that's leaving stays. A week
  // with something on stays at that height after it too (`stays`, below).
  // Nothing is kept on a board with little on it: there the week has the
  // stage, and it's laid out so at a turn already (useAtTurn).
  const kept = useKept(reserve) && !fill;
  const held = kept && !reserve;
  const panels = useKept(reserve || keep) && !fill ? all : all.filter((p) => !p.leaving);
  const hasWeek = week !== null;
  const hasPanels = panels.length > 0;
  const alone = !hasPanels;
  const room = useRoom(stage, { panel: panelRuler, least: leastRuler, week: weekRuler }, quiet);
  const clock = useContext(ClockContext);
  const scripted = useSyncExternalStore(NEVER, ALWAYS, NOT_YET);

  const [turn, setTurn] = useState<Turn>({ tick: 0, page: 0, since: 0 });
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(() => new Map());
  const report = useCallback((id: string, count: number) => {
    setCounts((was) => {
      if ((was.get(id) ?? 0) === count) return was;
      const next = new Map(was);
      if (count > 0) next.set(id, count);
      else next.delete(id);
      return next;
    });
  }, []);

  // The week stays over the panels where both can be read. One so full that
  // each day would turn page after page in the room that leaves it (#892:
  // an overfull week showed two events a day, cut short, for ever) takes
  // the stage in its turn instead, where each day lists more at a time.
  // Only where that's so (weekCrowded): one day of twenty events has its
  // four pages however much room it's given, and keeps its place on a
  // stage where it has them, or one more. Found once for a week on a stage
  // of this size: with the stage to itself it has fewer pages, which isn't
  // to bring it back. Not while it's held or stays at what it stood at
  // without its events (below), which says nothing of the room it has.
  const wall = useWall();
  const size = `${weekKey}|${room.width}x${room.height}`;
  const [crowded, setCrowded] = useState<string | null>(null);
  const shares = wall && hasWeek && hasPanels && room.fits;
  const weekPages = counts.get(WEEK_ID) ?? 1;
  const pinned = !hasWeek || !hasPanels || (room.fits && crowded !== size);
  // Under the week there's one row of panels.
  const rows = hasWeek && pinned ? 1 : room.down;
  const columns = panelColumns(panels.length, room.across, rows, room.width, room.height, room.gap);

  // What takes turns: the panels a page at a time, and before them the
  // week, where it can't stay.
  type Page = { key: string; ids: string[]; rows: StagePanel[][] | null };
  const pages: Page[] = [
    ...(hasWeek && !pinned ? [{ key: WEEK_ID, ids: [WEEK_ID], rows: null }] : []),
    ...inPages(panels, columns, rows).map((rows) => ({ key: rows[0][0].id, ids: rows.flat().map((p) => p.id), rows })),
  ];

  const on = pages.length > 0 ? turn.page % pages.length : 0;
  // A page stays until its longest list has been through its own pages.
  const longest = (page: number) => Math.max(1, ...(pages[page]?.ids ?? []).map((id) => counts.get(id) ?? 1));
  const stay = (page: number) => Math.max(PAGE_TICKS, longest(page));
  // Off a wall its pages are listed one under another, and nothing turns.
  const turning = wall && (pages.length > 1 || [...counts.values()].some((count) => count > 1));

  // How tall the week stands while its calendar is read, for it to be held
  // at once its events are in; and the stage it stood so in. On another (a
  // tablet turned round, a window resized) that height says nothing, and
  // the week takes what it needs there.
  const weekBox = useRef<HTMLDivElement>(null);
  const [stood, setStood] = useState(NOT_STOOD);
  useLayoutEffect(() => {
    const el = weekBox.current;
    if (!reserve || !el) return;
    const measure = () => {
      // To the fraction of a pixel: held at a rounded one, the panels under
      // it moved by that much when its events came (#926).
      const next = { box: el.getBoundingClientRect().height, width: stage.current?.clientWidth ?? 0, height: stage.current?.clientHeight ?? 0 };
      setStood((was) => (was.box === next.box && was.width === next.width && was.height === next.height ? was : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [reserve, pinned, room.width, room.height]);
  const stands = stood.box > 0 && Math.abs(stood.width - room.width) <= STOOD_SLACK && Math.abs(stood.height - room.height) <= STOOD_SLACK;
  // A week whose events came after the page stays at that height, on this
  // stage, after the next turn too (#926: it grew at the turn, or the moment
  // they came where nothing turns, and the panels under it moved down): its
  // days turn pages through what doesn't fit, as they do in any week's box.
  // Not one that turned out to have nothing on: the stage is laid out anew
  // for that at the turn, as it was.
  const stays = !reserve && !fill && !alone && stands && (held || !quiet);
  // Let go for good once its turn has come, so it never comes back at a
  // height from before (a refresh bringing a quiet week events): one that
  // turned out to have nothing on; one on a stage of another size; and one
  // too full for the room it stood in, which then has what it needs, and
  // may take the stage in its turn (weekCrowded) as any week may.
  const tooFull = stays && !held && shares && weekCrowded(weekPages, weekBusiest);
  if (stood.box > 0 && !reserve && !held && (!stays || tooFull)) setStood(NOT_STOOD);
  if (shares && !held && !stays && crowded !== size && weekCrowded(weekPages, weekBusiest)) setCrowded(size);

  // The clock's tick reads the pages as they are when it comes.
  const latest = useRef({ pages: pages.length, stay, longest, counts, pinned });
  useEffect(() => {
    latest.current = { pages: pages.length, stay, longest, counts, pinned };
  });
  useTicks("stage", turning, () => setTurn((was) => nextTurn(was, latest.current.pages, latest.current.stay)));

  // What a swipe or the dots turn here, and the arrows on Hold (useSwipes).
  const { byHand } = clock;
  useEffect(() => {
    if (!turning) return;
    byHand(STAGE, (by, on) =>
      setTurn((was) => {
        const { pages, longest, counts, pinned } = latest.current;
        const own = on === undefined ? 0 : (counts.get(on) ?? 0);
        // The week over the panels turns by the clock itself, and they stay.
        if (on === WEEK_ID && pinned && own > 1) return { ...was, tick: was.tick + by, since: was.since + by };
        const most = longest(pages > 0 ? was.page % pages : 0);
        return turnedBy(was, by, pages, most, on === EVERY ? most : own);
      })
    );
    return () => byHand(STAGE, null);
  }, [turning, byHand]);

  // A week of weather on a board with little else has the whole stage, on
  // a phone too (#904: it was a strip across the middle of a blank screen).
  const filled = fill && alone;
  // The week's own height, up to what leaves a row of panels at ease; on a
  // stage too short for that, what it needs itself, which still leaves
  // them their least. On a tablet on its side, a week with something on (or
  // that may yet have) is never a strip over panels with room to spare
  // (#905: a board with only a calendar was a short week, a name cut in
  // it, over a Coming up of two things three times its height): it has
  // most of half the stage (--amb-week-share), and a long name the lines
  // that gives it. Its room while its calendar is read is the same, so
  // nothing moves for it when the events come.
  const share = "max(var(--amb-week), calc(100% - var(--amb-panel) - var(--amb-gap)))";
  // Until the view is measured, its cards' frames are shown where they're
  // known to stand, empty (#926: the screen under the clock was blank for a
  // second or more on a tablet, while the page's script came in). That's
  // where the week is over a row of panels on a tablet on its side: the
  // stylesheet sizes the week's box, and the panels share the row under it,
  // as many as fit across. Two fit on any wall, three on one wide enough
  // (the stylesheet says which, and where).
  // Not a week with nothing on, which is as tall as its days, nor one so
  // full it may yet take the stage in its turn (weekCrowded: a day's pages
  // are never more than its events). Without both, the parts' sizes are the
  // script's to find, from the screen's shape or the week's days, and
  // nothing's shown early. Nor is it on a screen so short that the week and
  // a row of panels may not both fit (the stylesheet's to say). Until it's
  // drawn by the page's script, a screen reader isn't given the empty cards.
  const early = hasWeek && hasPanels && pinned && !quiet && rows === 1 && weekBusiest <= WEEK_PAGES_MOST ? Math.min(3, pages[0]?.rows?.[0]?.length ?? 0) : null;
  const least = quiet ? "" : "wall-wide:min-h-[min(var(--amb-week-share),var(--share))]";
  return (
    <div
      ref={stage}
      data-ambient-stage
      data-held={clock.held ? "" : undefined}
      data-ambient-early={early ?? undefined}
      aria-hidden={early !== null && !scripted ? true : undefined}
      className={`relative flex flex-col gap-[var(--amb-gap)] wall:mb-[calc(var(--amb-dots-room)-var(--amb-gap))] wall:min-h-0 wall:flex-1 ${filled ? "flex-1" : alone ? "wall:justify-center" : ""}`}
    >
      <div ref={panelRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel)] w-[var(--amb-panel-width)] wall:block" />
      <div ref={leastRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel-least)] w-px wall:block" />
      <div ref={weekRuler} aria-hidden className={`pointer-events-none invisible absolute hidden w-px wall:block ${quiet ? "h-[var(--amb-week-quiet)]" : "h-[var(--amb-week)]"}`} />
      {week && pinned && (
        <div
          ref={weekBox}
          data-ambient-week-box={reserve ? "reading" : held || stays ? "held" : undefined}
          style={{ "--share": share, ...(stays ? { height: stood.box } : {}) } as CSSProperties}
          className={`flex flex-col wall:min-h-0 ${filled ? "flex-1" : alone ? "wall:max-h-full" : `wall:max-h-(--share) wall:shrink-0 ${least}`}`}
        >
          {/* Always on show, so its days turn by the clock itself. */}
          <TurnsContext value={{ turn: turn.tick, cycle: counts.get(WEEK_ID) ?? 1, report }}>{week(alone, held || stays)}</TurnsContext>
        </div>
      )}
      {pages.length > 0 && (
        <div className="flex flex-col gap-[var(--amb-gap)] wall:grid wall:min-h-0 wall:flex-1 wall:grid-cols-1 wall:grid-rows-1">
          {pages.map((page, k) => (
            // Off a wall the pages are listed one under another. On one
            // they lie over each other, and the one on show is seen. The
            // rest stay in the page for a screen reader, which reads the
            // board whole.
            <div
              key={page.key}
              data-ambient-page={k === on ? "on" : "off"}
              className={`ambient-turn flex flex-col gap-[var(--amb-gap)] wall:col-start-1 wall:row-start-1 wall:min-h-0 ${
                page.rows ? "" : "wall:justify-center"
              } ${k === on ? "" : "wall:pointer-events-none wall:opacity-0"}`}
            >
              <TurnsContext value={{ turn: pages.length === 1 ? turn.tick : k === on ? turn.tick - turn.since : 0, cycle: longest(k), report }}>
                {page.rows ? (
                  page.rows.map((row) => (
                    <div
                      key={row[0].id}
                      style={{ "--n": row.length } as CSSProperties}
                      className="grid grid-cols-1 gap-[var(--amb-gap)] wall:min-h-0 wall:flex-1 wall:grid-cols-[repeat(var(--n),minmax(0,1fr))] wall:grid-rows-1"
                    >
                      {row.map((panel) => (
                        <Fragment key={panel.id}>{panel.node}</Fragment>
                      ))}
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col wall:max-h-full wall:min-h-0">{week?.(true, false)}</div>
                )}
              </TurnsContext>
            </div>
          ))}
        </div>
      )}
      {/* Which page of the stage is on, under it, in the gap before the
          foot: where what they count is (#905: beside the Hold button, over
          the favorites' own, they read as two rows of the same dots). */}
      {/* Held, it says so there, in words, and how to let go (#819: a tap
          on a headline or a day held the screen with nothing but the Hold
          button, far off in its corner, filled to say it). In the middle
          of the gap, where the dots were, so nothing moves for it. Both keep
          clear of the edge a design draws under its cards: Poster's was a
          pixel from the dots. */}
      {clock.held ? (
        <p
          data-ambient-held
          className="absolute top-full left-1/2 mt-[calc((var(--amb-dots-room)+min(var(--surface-foot),0.5rem))/2)] hidden -translate-x-1/2 -translate-y-1/2 text-[length:clamp(0.75rem,1.5vmin,1rem)] leading-none font-medium whitespace-nowrap text-ink-80 wall:block"
        >
          Held for {HOLD_WORDS} · {turning && <>swipe for more, </>}tap to let go
        </p>
      ) : (
        <span className="absolute top-full left-1/2 mt-[calc((var(--amb-dots-room)-var(--amb-dot)+min(var(--surface-foot),0.5rem))/2)] hidden -translate-x-1/2 wall:flex">
          <Dots count={pages.length} at={on} of="stage" />
        </span>
      )}
    </div>
  );
}

// A tap anywhere on the stage holds what's on show, and lets it go. A swipe turns
// to the next, or back, and holds that, as a tap on the dots does the next: a
// list wanted now was up to a minute and a half away. What turns is what's under
// the finger: a list that has more, the favorites where they're more than a row,
// else the panels, from over the clock and the weather too (#1534: a third of the
// screen did nothing). The Hold button does the same for a keyboard, with the
// arrows for the swipe, which go through all there is.
export function useSwipes(view: RefObject<HTMLElement | null>): void {
  const { turning, toggle, step } = useContext(ClockContext);
  useEffect(() => {
    const el = view.current;
    if (!el || !turning) return;
    const under = (at: EventTarget | null) => {
      if (!(at instanceof Element)) return undefined;
      if (at.closest("[data-ambient-foot]")) return FAVORITES;
      return at.closest("[data-ambient-panel]")?.getAttribute("data-ambient-panel") ?? (at.closest("[data-ambient-week]") ? WEEK_ID : undefined);
    };
    let from: { id: number; x: number; y: number } | null = null;
    let swiped = -Infinity;
    const down = (e: PointerEvent) => {
      // A second finger is a pinch, and the touch that lit a dark screen was for
      // the light (Kiosk).
      from = e.pointerType === "mouse" || !e.isPrimary || e.defaultPrevented ? null : { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (from?.id !== e.pointerId) return;
      const [across, along] = [e.clientX - from.x, e.clientY - from.y];
      from = null;
      if (Math.abs(across) < SWIPE_PX || Math.abs(across) < 2 * Math.abs(along)) return;
      swiped = e.timeStamp;
      step(across < 0 ? 1 : -1, under(e.target));
    };
    const gone = () => (from = null);
    const tap = (e: MouseEvent) => {
      // The click some browsers still send after a swipe is no tap, on Hold
      // among the rest, which let go what the swipe held.
      if (e.timeStamp - swiped < CLICK_MS) {
        e.preventDefault();
        return e.stopPropagation();
      }
      if (!(e.target instanceof Element) || e.target.closest("a, button")) return;
      const dots = dotsAt(e.clientX, e.clientY, el);
      if (dots) step(1, under(dots));
      else if (e.target.closest("[data-ambient-stage]")) toggle();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", gone);
    el.addEventListener("click", tap);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", gone);
      el.removeEventListener("click", tap);
    };
  }, [view, turning, toggle, step]);
}

// Whether anything on the view takes turns: there's then something to hold.
export function useTurning(): boolean {
  return useContext(ClockContext).turning;
}

// Whether the first turn has been: what was kept until then can go.
export function useTicked(): boolean {
  return useContext(ClockContext).ticks > 0;
}

// The Hold button (#905: it was a small chip with small print, where the
// release note called it full-size): as tall as a thumb and as wide as its
// word needs at a size to read from a step away, filled while it holds. A
// tap on it holds everything that takes turns, as a tap on the stage does.
// `ghost` is its outline alone, unseen: as much room as it takes, for
// whatever has to stand clear of it or balance it, or to keep its place
// until it's known that something turns.
export function Hold({ ghost = false }: { ghost?: boolean }) {
  const { held, turning, toggle, step } = useContext(ClockContext);
  if (!turning && !ghost) return null;
  const face = `${buttonClasses(held && !ghost ? "primary" : "ghost", "wall")} min-w-[clamp(7rem,17vmin,11rem)] gap-[0.55em]`;
  const inside = (
    <>
      {/* Its bars whether held or not: the button filled is what says it
          holds (#947: "Held" beside a play mark read as two things). */}
      <svg aria-hidden viewBox="0 0 12 12" className="size-[0.72em] shrink-0 fill-current">
        <path d="M2 1.5h3v9H2zM7 1.5h3v9H7z" />
      </svg>
      {/* The button's name says what it does; its state is aria-pressed. */}
      <span aria-hidden>{held && !ghost ? "Held" : "Hold"}</span>
    </>
  );
  return (
    <div data-ambient-hold={ghost ? undefined : ""} className="hidden shrink-0 items-center wall:flex">
      {ghost ? (
        <span className={face}>{inside}</span>
      ) : (
        <button
          type="button"
          aria-pressed={held}
          aria-label="Hold what's on show"
          aria-keyshortcuts="ArrowRight ArrowLeft"
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1, EVERY);
          }}
          className={face}
        >
          {inside}
        </button>
      )}
    </div>
  );
}
