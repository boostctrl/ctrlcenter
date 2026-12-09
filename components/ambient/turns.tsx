"use client";

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { buttonClasses } from "@/lib/buttons";
import { inPages, nextTurn, type Turn } from "@/lib/ambient";

// How the ambient view's parts share the screen (#847). Under the clock is
// the stage: the week, then the panels. One panel fills its width, two or
// three share it, and more than fit take turns, a page of them at a time.
// A list inside a panel that holds more than its box does the same: a page
// at a time, an item never cut through. Where even the week and one row of
// panels can't both be read, the week takes its turn with them. A tap holds
// what's on show; reduced motion swaps without moving (.ambient-turn).

// How long a list's page stays, how many of those a page of panels stays at
// the least, and how long a tap holds before it lets go by itself (so a
// tap someone walked away from doesn't hide the rest for good).
export const TICK_MS = 10_000;
const PAGE_TICKS = 2;
export const HOLD_MS = 2 * 60_000;

// What a panel reads: the ticks since its page came on show, and where it
// says how many pages its own list has.
type Turns = { turn: number; report: (id: string, pages: number) => void };
const TurnsContext = createContext<Turns>({ turn: 0, report: () => {} });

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

// Shares a list's items evenly over the pages it takes (#883: Coming up's
// second page held one item, the numbers' a lone "412 W"): as many to a
// page as to any other, give or take one, and within a page as many to a
// column, each column ended where its share is. Says whether that came
// out, and leaves the list as it found it when it didn't: where a column's
// share is taller than the column, or the browser doesn't end a column on
// request.
function spread(list: HTMLElement, pages: number): boolean {
  const items = [...list.children] as HTMLElement[];
  const origin = list.getBoundingClientRect().left;
  const stride = list.clientWidth + (parseFloat(getComputedStyle(list).columnGap) || 0);
  const pageOf = (item: HTMLElement) => Math.floor((item.getBoundingClientRect().left - origin + 1) / stride);
  // How many columns a page has: as many as the first, which is full.
  const columns = new Set(items.filter((item) => pageOf(item) === 0).map((item) => Math.round(item.getBoundingClientRect().left))).size;
  if (pages < 2 || columns === 0 || items.some((item) => item.getClientRects().length > 1)) return false;
  const share = (of: number, over: number, at: number) => Math.floor(of / over) + (at < of % over ? 1 : 0);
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
  const came = pagesIn(list) === pages && firsts.every((first, page) => first < items.length && pageOf(items[first]) === page);
  if (!came) for (const item of items) item.style.breakAfter = "";
  return came;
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

// Sets a panel's text to the size that fills it (#883), and says how many
// pages its list then has. Never under the least a wall is read at
// (--amb-text): a box too small for its list at that size turns pages
// instead, where it used to shrink the text to a dashboard's. From there,
// the largest size, up to the most (--amb-text-most), that takes no more
// pages: so a short note is set large, not left in a corner of its card.
// What still takes several pages is shared evenly over them.
function fit(body: HTMLElement, list: HTMLElement): number {
  // From the list as the stylesheet has it.
  list.style.bottom = "";
  for (const item of list.children) (item as HTMLElement).style.breakAfter = "";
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
  const pages = at("var(--amb-text)");
  let low = px();
  if (at("var(--amb-text-most)") > pages) {
    let high = px();
    while (high - low > 0.5) {
      const mid = (low + high) / 2;
      if (at(`${mid}px`) <= pages) low = mid;
      else high = mid;
    }
    at(`${low}px`);
  }
  // A list's items are shared out by count. A note's blocks aren't alike (a
  // heading isn't to end a column), so it's evened by height.
  if (pages > 1 && !(list.tagName === "UL" && spread(list, pages))) balance(list, pages);
  return pagesIn(list);
}

// A panel's list: the refs for its body (whose text size everything inside
// is in ems of) and its .ambient-pages element, how many pages it has, and
// the one on show.
function usePages(id: string): { body: RefObject<HTMLDivElement | null>; list: RefObject<HTMLElement | null>; pages: number; at: number } {
  const { turn, report } = useContext(TurnsContext);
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
  useEffect(() => {
    report(id, pages);
    return () => report(id, 0);
  }, [id, pages, report]);
  return { body, list, pages, at: pages > 1 ? turn % pages : 0 };
}

// Which of several pages is on show, as dots: the one on show filled, the
// rest rings, so it reads by shape and each has an edge to see (#883: they
// were five faint pixels). The fill moves with what it stands for
// (.ambient-turn), not ahead of it. For the eye only.
function Dots({ count, at }: { count: number; at: number }) {
  if (count < 2) return null;
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-[clamp(5px,0.8vmin,8px)]">
      {Array.from({ length: Math.min(count, 8) }, (_, i) => (
        <span key={i} data-on={i === at % 8 ? "" : undefined} className="relative size-[clamp(8px,1.1vmin,11px)] rounded-full ring-[1.5px] ring-fg/60 ring-inset">
          <span className={`ambient-turn absolute inset-0 rounded-full bg-fg/80 ${i === at % 8 ? "" : "opacity-0"}`} />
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
  label,
  columns = "1",
  list = true,
  children,
}: {
  id: string;
  // Its heading, where it has one, and what a screen reader calls it: one
  // name to a panel (uniqueNames in lib/ambient.ts).
  title?: string;
  label: string;
  columns?: string;
  // A list of items (the default), or blocks of text.
  list?: boolean;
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
      <div ref={body} className="ambient-panel-body flex flex-col gap-[1.1vmin] wall:h-full wall:min-h-0">
        {title && (
          // The same size on every card, whatever size its text is set at.
          <h2 className="truncate text-[length:max(calc(0.72*var(--amb-text)),0.75rem)] leading-tight font-bold tracking-[0.16em] text-ink-60 uppercase">
            {title}
          </h2>
        )}
        <div className="relative wall:min-h-0 wall:flex-1 wall:overflow-hidden">
          {list ? (
            <ul ref={ref as RefObject<HTMLUListElement | null>} className={track} style={style}>
              {children}
            </ul>
          ) : (
            <div ref={ref as RefObject<HTMLDivElement | null>} className={track} style={style}>
              {children}
            </div>
          )}
        </div>
      </div>
      {/* In the card's top edge, so they take no room from the list. */}
      <span className="absolute top-[0.5vmin] right-[2vmin] hidden h-[1.5vmin] items-center wall:flex">
        <Dots count={pages} at={at} />
      </span>
    </section>
  );
}

// How the stage is laid out: how many panels go across and down a page,
// and whether the week stays above them or takes its turn with them.
type Layout = { columns: number; rows: number; pinned: boolean };
// Until it's measured, and wherever it can't be: a tablet on its side.
const START: Layout = { columns: 3, rows: 1, pinned: true };
const within = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

// The rulers are the stylesheet's measures in pixels (.ambient): a panel's
// width and height at ease, the least height it's worth showing at, and the
// least the week needs. `quiet` is a week with no events on it, whose ruler
// is then the shorter one: measured again when that changes.
type Rulers = { panel: RefObject<HTMLElement | null>; least: RefObject<HTMLElement | null>; week: RefObject<HTMLElement | null> };

function useLayout(stage: RefObject<HTMLElement | null>, rulers: Rulers, hasWeek: boolean, hasPanels: boolean, quiet: boolean): Layout {
  const [layout, setLayout] = useState(START);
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
        // The week stays while a row of panels under it is still worth
        // reading; on a shorter stage it takes its turn with them.
        const pinned = !hasWeek || !hasPanels || el.clientHeight >= week.offsetHeight + gap + least.offsetHeight;
        next = {
          columns: within(Math.floor((el.clientWidth + gap) / (panel.offsetWidth + gap)), 1, 3),
          // Under the week there's one row of panels; with the stage to
          // themselves, two where they fit at ease.
          rows: hasWeek && pinned ? 1 : within(Math.floor((el.clientHeight + gap) / (panel.offsetHeight + gap)), 1, 2),
          pinned,
        };
      }
      setLayout((was) => (was.columns === next.columns && was.rows === next.rows && was.pinned === next.pinned ? was : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stage, rulers.panel, rulers.least, rulers.week, hasWeek, hasPanels, quiet]);
  return layout;
}

export type StagePanel = { id: string; node: ReactNode };

// `week` draws the week, larger where it has the stage to itself; null
// where the board has none. `quiet` when it has no events: a week of
// weather alone needs little room on a tablet on its side, and stays over
// the panels on a screen where a week of events takes its turn with them.
export function Stage({ week, quiet = false, panels }: { week: ((large: boolean) => ReactNode) | null; quiet?: boolean; panels: StagePanel[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const panelRuler = useRef<HTMLDivElement>(null);
  const leastRuler = useRef<HTMLDivElement>(null);
  const weekRuler = useRef<HTMLDivElement>(null);
  const hasWeek = week !== null;
  const layout = useLayout(stage, { panel: panelRuler, least: leastRuler, week: weekRuler }, hasWeek, panels.length > 0, quiet);

  // What takes turns: the panels a page at a time, and before them the
  // week, where it can't stay.
  type Page = { key: string; ids: string[]; rows: StagePanel[][] | null };
  const pages: Page[] = [
    // "ambient.week" is no widget's id: none has a dot in it.
    ...(hasWeek && !layout.pinned ? [{ key: "ambient.week", ids: [], rows: null }] : []),
    ...inPages(panels, layout.columns, layout.rows).map((rows) => ({ key: rows[0][0].id, ids: rows.flat().map((p) => p.id), rows })),
  ];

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
  const [held, setHeld] = useState(false);

  const on = pages.length > 0 ? turn.page % pages.length : 0;
  // A page stays until its longest list has been through its own pages.
  const stay = (page: number) => Math.max(PAGE_TICKS, ...(pages[page]?.ids ?? []).map((id) => counts.get(id) ?? 1));
  const turning = pages.length > 1 || [...counts.values()].some((count) => count > 1);

  // The timer reads the pages as they are when it fires.
  const latest = useRef({ pages: pages.length, stay });
  useEffect(() => {
    latest.current = { pages: pages.length, stay };
  });
  useEffect(() => {
    if (held || !turning) return;
    const timer = setInterval(() => setTurn((was) => nextTurn(was, latest.current.pages, latest.current.stay)), TICK_MS);
    return () => clearInterval(timer);
  }, [held, turning]);

  // A hold lets go by itself.
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(false), HOLD_MS);
    return () => clearTimeout(timer);
  }, [held]);

  // A tap anywhere on the stage holds what's on show, and lets it go. The
  // button under it does the same for a keyboard.
  useEffect(() => {
    const el = stage.current;
    if (!el || !turning) return;
    const tap = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("a, button")) return;
      setHeld((was) => !was);
    };
    el.addEventListener("click", tap);
    return () => el.removeEventListener("click", tap);
  }, [turning]);

  const alone = panels.length === 0;
  return (
    <div className="flex flex-col gap-[var(--amb-gap)] wall:min-h-0 wall:flex-1">
      <div
        ref={stage}
        data-ambient-stage
        data-held={held && turning ? "" : undefined}
        className={`relative flex flex-col gap-[var(--amb-gap)] wall:min-h-0 wall:flex-1 ${alone ? "wall:justify-center" : ""}`}
      >
        <div ref={panelRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel)] w-[var(--amb-panel-width)] wall:block" />
        <div ref={leastRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel-least)] w-px wall:block" />
        <div ref={weekRuler} aria-hidden className={`pointer-events-none invisible absolute hidden w-px wall:block ${quiet ? "h-[var(--amb-week-quiet)]" : "h-[var(--amb-week)]"}`} />
        {week && layout.pinned && (
          // Its own height, up to what leaves a row of panels at ease; on a
          // stage too short for that, what it needs itself, which still
          // leaves them their least.
          <div
            className={`flex flex-col wall:min-h-0 ${
              alone ? "wall:max-h-full" : "wall:max-h-[max(var(--amb-week),calc(100%-var(--amb-panel)-var(--amb-gap)))] wall:shrink-0"
            }`}
          >
            {week(alone)}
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
                <TurnsContext value={{ turn: pages.length === 1 ? turn.tick : k === on ? turn.tick - turn.since : 0, report }}>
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
                    <div className="flex flex-col wall:max-h-full wall:min-h-0">{week?.(true)}</div>
                  )}
                </TurnsContext>
              </div>
            ))}
          </div>
        )}
      </div>
      {turning && (
        // Under the stage, in a strip a finger's height (#883: it was ten
        // pixels in the gap, on top of the favorites). The strip takes the
        // gaps above and below it, so the stage gives up little for it.
        <div className="hidden h-11 shrink-0 items-center justify-center wall:-my-[var(--amb-gap)] wall:flex">
          <button
            type="button"
            aria-pressed={held}
            aria-label="Hold what's on show"
            onClick={() => setHeld((was) => !was)}
            className="flex h-11 min-w-11 items-center justify-center rounded-[var(--control-radius)]"
          >
            <span className={`${buttonClasses("ghost")} flex items-center gap-2.5 ${held ? "ring-2 ring-fg/40" : ""}`}>
              <Dots count={pages.length} at={on} />
              <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-current">
                {held ? <path d="M2.5 1.2v9.6L10.5 6z" /> : <path d="M2 1.5h3v9H2zM7 1.5h3v9H7z" />}
              </svg>
              {/* The button's name says what it does; its state is aria-pressed. */}
              <span aria-hidden>{held ? "Held" : "Hold"}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
