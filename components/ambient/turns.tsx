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

// A list that turns its own pages: the ref for its .ambient-pages element,
// how many pages it has, and the one on show.
function usePages(id: string): { ref: RefObject<HTMLElement | null>; pages: number; at: number } {
  const { turn, report } = useContext(TurnsContext);
  const ref = useRef<HTMLElement | null>(null);
  const [pages, setPages] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setPages(pagesIn(el));
    measure();
    // Its box changes with the screen and its neighbours, its items with
    // the board, and their height once the fonts are in.
    const resized = new ResizeObserver(measure);
    resized.observe(el);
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
  return { ref, pages, at: pages > 1 ? turn % pages : 0 };
}

// Which of several pages is on show, as dots. For the eye only.
function Dots({ count, at }: { count: number; at: number }) {
  if (count < 2) return null;
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-[0.7vmin]">
      {Array.from({ length: Math.min(count, 8) }, (_, i) => (
        <span key={i} className={`size-[clamp(5px,0.9vmin,8px)] rounded-full ${i === at % 8 ? "bg-fg/70" : "bg-fg/20"}`} />
      ))}
    </span>
  );
}

// One panel: a card with its name over a list that turns its own pages.
// Its text is sized to its box (.ambient-panel-body in the stylesheet), so
// one panel with the screen to itself reads from further off than three
// sharing it, and everything inside is in ems of that size. `columns` is
// how the list's items run across a page: "1", or the least width of a
// column ("16em") where a wide panel may hold several. The list's items are
// its direct children, each kept whole.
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
  const { ref, pages, at } = usePages(id);
  const track = "ambient-pages ambient-turn";
  const style = { "--page": at, "--page-columns": columns } as CSSProperties;
  return (
    <section
      aria-label={label}
      data-ambient-panel={id}
      className="ambient-panel glass-card min-w-0 p-[2vmin] [--surface-lift:0px] wall:min-h-0"
    >
      <div className="ambient-panel-body flex flex-col gap-[0.45em] wall:h-full wall:min-h-0">
        {title && (
          <h2 className="truncate text-[max(0.72em,0.75rem)] leading-tight font-bold tracking-[0.16em] text-ink-60 uppercase">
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
      <span className="absolute top-[0.6vmin] right-[2vmin] hidden h-[1.2vmin] items-center wall:flex">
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
// least the week needs.
type Rulers = { panel: RefObject<HTMLElement | null>; least: RefObject<HTMLElement | null>; week: RefObject<HTMLElement | null> };

function useLayout(stage: RefObject<HTMLElement | null>, rulers: Rulers, hasWeek: boolean, hasPanels: boolean): Layout {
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
  }, [stage, rulers.panel, rulers.least, rulers.week, hasWeek, hasPanels]);
  return layout;
}

export type StagePanel = { id: string; node: ReactNode };

// `week` draws the week, larger where it has the stage to itself; null
// where the board has none.
export function Stage({ week, panels }: { week: ((large: boolean) => ReactNode) | null; panels: StagePanel[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const panelRuler = useRef<HTMLDivElement>(null);
  const leastRuler = useRef<HTMLDivElement>(null);
  const weekRuler = useRef<HTMLDivElement>(null);
  const hasWeek = week !== null;
  const layout = useLayout(stage, { panel: panelRuler, least: leastRuler, week: weekRuler }, hasWeek, panels.length > 0);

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
    <div
      ref={stage}
      data-ambient-stage
      data-held={held && turning ? "" : undefined}
      className={`relative flex flex-col gap-[var(--amb-gap)] wall:min-h-0 wall:flex-1 ${alone ? "wall:justify-center" : ""}`}
    >
      <div ref={panelRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel)] w-[var(--amb-panel-width)] wall:block" />
      <div ref={leastRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-panel-least)] w-px wall:block" />
      <div ref={weekRuler} aria-hidden className="pointer-events-none invisible absolute hidden h-[var(--amb-week)] w-px wall:block" />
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
      {turning && (
        // In the gap under the stage, so it takes no room from it.
        <div className="absolute inset-x-0 top-full z-10 hidden h-[var(--amb-gap)] items-center justify-center wall:flex">
          <button
            type="button"
            aria-pressed={held}
            aria-label="Hold what's on show"
            onClick={() => setHeld((was) => !was)}
            className={`${buttonClasses("plain", "sm")} flex items-center gap-[1vmin]`}
          >
            <Dots count={pages.length} at={on} />
            <svg aria-hidden viewBox="0 0 12 12" className="size-[clamp(9px,1.4vmin,12px)] fill-current">
              {held ? <path d="M2.5 1.2v9.6L10.5 6z" /> : <path d="M2 1.5h3v9H2zM7 1.5h3v9H7z" />}
            </svg>
            {held && <span>Held</span>}
          </button>
        </div>
      )}
    </div>
  );
}
