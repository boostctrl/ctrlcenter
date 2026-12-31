"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { OnWall } from "./useAppLink";
import { LIVE_CARD_MS } from "./useLiveTiles";
import { useRedraw } from "./useRedraw";
import { dotsAt } from "./ambient/dots";
import { AsSignedOut, useChosenZone } from "./PrefsProvider";
import { hourIn } from "@/lib/datetime";
import { CORNER_CLEAR_PX, CORNER_PX, EARLY_LEAVE_SCRIPT, HOLD_MS, IDLE_MS, LEFT_WALL_KEY, WALL_ATTR, driftAt, isNight, keepWall } from "@/lib/kiosk";

// How often the server is asked whether it was restarted.
const HEALTH_MS = 60_000;
const DRIFT_MS = 4 * 60_000;
// How long the night's dimming takes to come, and to go in the morning.
export const DIM_FADE_MS = 10 * 60_000;
// How soon a page drawn without a source that hadn't answered yet is drawn
// again (#883), doubling each time it still hasn't.
export const LATE_MS = 3_000;
// So many touches that open nothing, within so long, are somebody looking for a
// way on; and how long the answer stays up.
const ASKING = 3;
const ASKING_MS = 15_000;
const ANSWER_MS = 8_000;
// A corner held this long and let go was somebody trying to leave, not a tap
// on what's there.
const SHORT_HOLD_MS = 500;
// How far a finger may slip for it to be a touch still.
const TAP_PX = 24;
// A touch at night lights the screen for as long as it takes to read, and it
// goes dim again over this.
export const LIT_MS = 60_000;
const RELIGHT_MS = 2_000;

// A board as a kiosk (#548): on a wall tablet, as a visitor sees it, with no
// page chrome. The pointer hides when it rests, the screen is kept awake
// where the browser allows (Screen Wake Lock), what the server drew is drawn
// again every minute, and the page reloads itself once the server has
// been restarted, as an upgrade does. The layout drifts a few pixels every
// few minutes and the screen dims at night, against burn-in. Holding any
// corner for three seconds leaves, to `exit`: a hold anywhere in a corner,
// so a tap on what's there still reaches it (#656). `waiting` is when the
// server drew a page that went without something slow (the ambient view's
// sources have a deadline, #883), and undefined when it had everything.
// `ambient`: it's that view, which is drawn again from here; a board does so
// itself, at the pace of its cards (Dashboard).
// Left by a corner, or by a link on it (#1199), the browser remembers the board it showed this way,
// `wall`, for every board to offer the way back (WallScreen, #819). With
// none, it remembers nothing: My board, and a kiosk opened by someone
// signed in, to try it out on their own computer (the second try-out of
// #819 and its review). A family tablet is set up signed out, as the Help
// asks, and is remembered.
type KioskProps = { exit: string; wall?: string; waiting?: number; ambient?: boolean; nonce?: string; children: ReactNode };
export default function Kiosk(props: KioskProps) {
  return (
    <AsSignedOut>
      <KioskScreen {...props} />
    </AsSignedOut>
  );
}

function KioskScreen({ exit, wall, waiting, ambient = false, nonce, children }: KioskProps) {
  const redraw = useRedraw();
  // The night is by the clock it shows (#1152): the zone chosen on this
  // browser, or else the tablet's own.
  const zone = useChosenZone();
  const [step, setStep] = useState(0);
  const [night, setNight] = useState(false);
  // The night's lift of the paler text, and the line that says why it's
  // dim: from the dimming's start until it has faded out in the morning.
  const [lifted, setLifted] = useState(false);
  // Dim now, for the line that says so, and whether it was from the start.
  const [dimmed, setDimmed] = useState(false);
  const [atOnce, setAtOnce] = useState(false);

  // What was late is asked for again soon, and less soon each time it's
  // still missing, up to the ordinary minute.
  const tries = useRef(0);
  useEffect(() => {
    if (waiting === undefined) {
      tries.current = 0;
      return;
    }
    const timer = setTimeout(
      () => {
        tries.current += 1;
        redraw();
      },
      Math.min(LATE_MS * 2 ** tries.current, LIVE_CARD_MS)
    );
    return () => clearTimeout(timer);
  }, [waiting, redraw]);

  // The page is a kiosk: the stylesheet hides the pointer while it rests.
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.kiosk = "";
    let timer = setTimeout(() => (html.dataset.idle = ""), IDLE_MS);
    const moved = () => {
      delete html.dataset.idle;
      clearTimeout(timer);
      timer = setTimeout(() => (html.dataset.idle = ""), IDLE_MS);
    };
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerdown", moved);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerdown", moved);
      delete html.dataset.kiosk;
      delete html.dataset.idle;
    };
  }, []);

  // The screen stays on, asked again whenever the page is back in view (the
  // browser lets the lock go when it isn't).
  useEffect(() => {
    type Lock = { release: () => Promise<void> };
    const wake = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Lock> } }).wakeLock;
    if (!wake) return;
    let lock: Lock | null = null;
    const ask = () => {
      if (document.visibilityState === "visible") void wake.request("screen").then((l) => (lock = l), () => undefined);
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // The ambient view takes a change to its board, a card kept to fewer people
  // among them (#1235), as soon as any open board does, and asks no more of a
  // service or a feed than one: they're cached on the server. Reloaded once
  // the server has restarted.
  useEffect(() => {
    let started: number | null = null;
    const refresh = ambient ? setInterval(redraw, LIVE_CARD_MS) : undefined;
    const health = setInterval(async () => {
      const res = await fetch("/api/health", { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as { started?: number } | null) : null;
      if (typeof body?.started !== "number") return;
      if (started === null) started = body.started;
      else if (body.started !== started) window.location.reload();
    }, HEALTH_MS);
    return () => {
      clearInterval(refresh);
      clearInterval(health);
    };
  }, [redraw, ambient]);

  // Against burn-in: the drift, and the dimmer night. The lift stays on
  // until the dimming has faded out (#819: at 07:00 it went at once, under
  // a dimming that took ten minutes to go, and the paler text was grey on
  // grey meanwhile).
  useEffect(() => {
    let up = false;
    let fading: ReturnType<typeof setTimeout> | undefined;
    let dimming: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const tick = () => {
      const now = new Date();
      const dark = isNight(zone ? hourIn(now, zone) : now.getHours());
      setNight(dark);
      if (dark) {
        clearTimeout(fading);
        fading = undefined;
        // Opened at night, it's dim at once; as night comes, the line waits
        // until the dimming has faded in (#1400: it stood over a screen that
        // wasn't dim yet).
        if (first) {
          setAtOnce(true);
          setDimmed(true);
        } else if (!up) {
          setAtOnce(false);
          dimming = setTimeout(() => setDimmed(true), DIM_FADE_MS);
        }
        up = true;
        setLifted(true);
      } else if (up && fading === undefined) {
        fading = setTimeout(() => {
          up = false;
          fading = undefined;
          setLifted(false);
          setDimmed(false);
        }, DIM_FADE_MS);
        clearTimeout(dimming);
        setAtOnce(false);
      } else if (first) {
        // Day from the start, or once its zone was read: nothing to fade.
        setAtOnce(true);
        setLifted(false);
        setDimmed(false);
      }
      first = false;
    };
    tick();
    const clock = setInterval(tick, 60_000);
    const drift = setInterval(() => setStep((s) => s + 1), DRIFT_MS);
    return () => {
      clearInterval(clock);
      clearInterval(drift);
      clearTimeout(fading);
      clearTimeout(dimming);
    };
  }, [zone]);
  const [dx, dy] = driftAt(step);
  // At night the stylesheet lifts the secondary text, so what the dimming
  // leaves of it still reads (#819: "Overcast", the date and a city's name
  // went grey on grey).
  useEffect(() => {
    const html = document.documentElement;
    if (lifted) html.dataset.night = "";
    else delete html.dataset.night;
    return () => {
      delete html.dataset.night;
    };
  }, [lifted]);

  // Touched again and again to no end: how to leave is said, for a moment
  // (#1402: whoever didn't set the tablet up had touched everything on it, and
  // found the corners only by reading the page's code).
  const [asked, setAsked] = useState(false);
  const answering = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const answer = useCallback(() => {
    setAsked(true);
    clearTimeout(answering.current);
    answering.current = setTimeout(() => setAsked(false), ANSWER_MS);
  }, []);
  useEffect(() => () => clearTimeout(answering.current), []);
  useEffect(() => {
    let touches: number[] = [];
    const from = new Map<number, { x: number; y: number }>();
    const down = (e: PointerEvent) => void from.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const touched = (e: PointerEvent) => {
      const start = from.get(e.pointerId);
      from.delete(e.pointerId);
      if (e.pointerType === "mouse" || (e.target instanceof Element && e.target.closest("a[href], button"))) return;
      // Nor are the dots, which turn it (#1534's try-out: the answer came over
      // the Hold button of somebody who was finding their way).
      if (dotsAt(e.clientX, e.clientY)) return;
      // A swipe turns the page, which is an end.
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_PX) return;
      const now = Date.now();
      touches = [...touches.filter((at) => now - at < ASKING_MS), now];
      if (touches.length < ASKING) return;
      touches = [];
      answer();
    };
    const gone = (e: PointerEvent) => void from.delete(e.pointerId);
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", touched);
    window.addEventListener("pointercancel", gone);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", touched);
      window.removeEventListener("pointercancel", gone);
    };
  }, [answer]);

  // Lit by a touch, at night: it stayed dim under the finger of whoever came
  // to read it. "settling" while it goes dim again, at its own pace and not
  // the evening's.
  const [lit, setLit] = useState<"lit" | "settling" | null>(null);
  // Dark enough that a touch is for the light: what's under the finger isn't
  // pressed too. One on the weather left the wall screen for its page, and one
  // on Hold stopped the panels.
  const asleep = useRef(false);
  useEffect(() => {
    asleep.current = night && dimmed && lit !== "lit";
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let woke = false;
    const press = (e: MouseEvent) => {
      // A keyboard's has no click count, and wasn't what lit it.
      if (!woke || e.detail === 0) return;
      woke = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const light = (e: PointerEvent) => {
      woke = e.pointerType !== "mouse" && asleep.current;
      if (e.pointerType === "mouse") return;
      // A swipe's as well: the stage leaves one that's taken alone.
      if (woke) e.preventDefault();
      clearTimeout(timer);
      setLit("lit");
      timer = setTimeout(() => {
        setLit("settling");
        timer = setTimeout(() => setLit(null), RELIGHT_MS);
      }, LIT_MS);
    };
    window.addEventListener("pointerdown", light, true);
    window.addEventListener("click", press, true);
    return () => {
      window.removeEventListener("pointerdown", light, true);
      window.removeEventListener("click", press, true);
      clearTimeout(timer);
    };
  }, []);

  // A hold in a corner, wherever on the page it starts: the corners aren't
  // laid over the board, so a tap on a tile there still opens it (#656).
  const [held, setHeld] = useState<Place | null>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; id: number; at: number } | null>(null);
  useEffect(() => {
    const stop = () => {
      if (!hold.current) return;
      clearTimeout(hold.current.timer);
      hold.current = null;
      setHeld(null);
    };
    const down = (e: PointerEvent) => {
      const place = cornerAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
      if (!place || hold.current) return;
      setHeld(place);
      hold.current = { id: e.pointerId, at: Date.now(), timer: setTimeout(() => leave(exit, wall), HOLD_MS) };
    };
    const move = (e: PointerEvent) => {
      if (hold.current?.id === e.pointerId && !cornerAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight)) stop();
    };
    const up = (e: PointerEvent) => {
      if (hold.current?.id !== e.pointerId) return;
      // Let go too soon: how long it takes is said (#1534's try-out).
      if (Date.now() - hold.current.at >= SHORT_HOLD_MS) answer();
      stop();
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      stop();
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [exit, wall, answer]);

  return (
    <>
      {/* One way out for a keyboard and a screen reader, the bottom left
          corner, where neither view has its clock or a heading (#1152: at the
          top left it covered the first digit); every corner for a finger and
          a mouse (#819: four buttons of the same name were read out, each "to
          leave the kiosk"). First in the page, over the board all the same
          (#1479: it was some forty presses of Tab away, after every tile). */}
      {PLACES.map((corner) => (
        <Corner key={corner} place={corner} exit={exit} wall={wall} pointerHeld={held === corner} only={corner !== "bottom-0 left-0"} />
      ))}
      {/* It runs only from the server's page: until this has loaded, a link
          that's followed is remembered by it. */}
      {wall && <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: EARLY_LEAVE_SCRIPT }} />}
      {/* Moved by its offset, not a transform: a transform would make this
          the box a fixed overlay inside the board is placed in (#656). */}
      {/* --kiosk-clear: how far in from the screen's sides what can be
          pressed stands, clear of the corners (#819). */}
      <div
        {...{ [WALL_ATTR]: wall }}
        onClickCapture={(e) => {
          if (leavesBy(e.nativeEvent)) remember(wall);
        }}
        style={
          { position: "relative", left: dx, top: dy, transition: "left 60s linear, top 60s linear", "--kiosk-clear": `${CORNER_CLEAR_PX}px` } as CSSProperties
        }
      >
        <OnWall>{children}</OnWall>
        {/* Why the screen is dimmer: said once, quietly, at the top, in the
            margin every board keeps, drifting with the rest (#819). The
            dimming is for the eye alone, and so is this: outside the
            page's landmarks, it isn't read out. */}
        {dimmed && lit !== "lit" && (
          <p
            aria-hidden
            data-kiosk-night
            className="pointer-events-none absolute top-[0.4vmin] left-1/2 -translate-x-1/2 text-xs whitespace-nowrap text-ink-70"
          >
            Dimmed for the night
          </p>
        )}
      </div>
      <p
        role="status"
        data-kiosk-how
        className={asked ? "pointer-events-none fixed bottom-[4vmin] left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-[var(--background)] px-5 py-2.5 text-center text-[length:clamp(1rem,2.4vmin,1.5rem)] text-ink-90 shadow-lg" : "sr-only"}
      >
        {asked ? "To leave, hold any corner for three seconds" : ""}
      </p>
      {/* Less than it was (0.45), with the secondary text lifted at night
          in the stylesheet: together they keep it at 4.5:1 (#819). */}
      <div
        aria-hidden
        data-kiosk-dim
        className="pointer-events-none fixed inset-0 z-40 bg-black"
        style={{ opacity: night && lit !== "lit" ? 0.35 : 0, transition: lit === "lit" ? "opacity 300ms ease" : lit === "settling" ? `opacity ${RELIGHT_MS}ms ease` : atOnce ? "none" : `opacity ${DIM_FADE_MS}ms ease` }}
      />
    </>
  );
}

// The board this browser's wall screen shows, for the way back (#819).
function remember(wall: string | undefined) {
  if (wall) keepWall(wall);
}

// Out of the kiosk, to the board, which then offers the way back (#819).
// Only on leaving: a kiosk opened to try it, its tab closed, isn't this
// browser's wall screen.
function leave(exit: string, wall: string | undefined) {
  remember(wall);
  try {
    if (wall) window.sessionStorage.setItem(LEFT_WALL_KEY, "1");
  } catch {
    // As above.
  }
  window.location.assign(exit);
}

// A tap on the clock, the weather or what's down opens that page in the
// wall's place, which is leaving too (#1199: it left the tablet there, with
// no way back). Not a link that opens elsewhere, as an app's tile does.
export function leavesBy(e: Pick<MouseEvent, "target" | "button" | "ctrlKey" | "metaKey" | "shiftKey">): boolean {
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  return (link.target === "" || link.target === "_self") && new URL(link.href, document.baseURI).origin === new URL(document.baseURI).origin;
}

const PLACES = ["top-0 left-0", "top-0 right-0", "bottom-0 left-0", "bottom-0 right-0"] as const;
type Place = (typeof PLACES)[number];

// The corner a point is in, or null.
export function cornerAt(x: number, y: number, width: number, height: number): Place | null {
  const left = x < CORNER_PX;
  const right = x > width - CORNER_PX;
  const top = y < CORNER_PX;
  const bottom = y > height - CORNER_PX;
  if (top && left) return "top-0 left-0";
  if (top && right) return "top-0 right-0";
  if (bottom && left) return "bottom-0 left-0";
  if (bottom && right) return "bottom-0 right-0";
  return null;
}

// Where a corner's ring sits for the keyboard: in the corner itself, small,
// off what the board has there (#892: in the middle of its corner, it was
// drawn over the first digit of the ambient view's clock).
const TUCKED: Record<Place, string> = {
  "top-0 left-0": "items-start justify-start",
  "top-0 right-0": "items-start justify-end",
  "bottom-0 left-0": "items-end justify-start",
  "bottom-0 right-0": "items-end justify-end",
};

// One corner to leave by, a ring filling as it's held: by a finger or a
// mouse anywhere in it (the page listens, `pointerHeld`), or by Enter or
// Space on the button, which lets every pointer through. `only`: a corner
// for the pointer alone, out of the keyboard's way and a screen reader's.
function Corner({ place, exit, wall, pointerHeld, only = false }: { place: Place; exit: string; wall?: string; pointerHeld: boolean; only?: boolean }) {
  const [keyHeld, setKeyHeld] = useState(false);
  const holding = keyHeld || pointerHeld;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = () => {
    if (timer.current) return;
    setKeyHeld(true);
    timer.current = setTimeout(() => leave(exit, wall), HOLD_MS);
  };
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setKeyHeld(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label="Leave the wall screen: hold for three seconds"
      aria-hidden={only || undefined}
      tabIndex={only ? -1 : undefined}
      data-kiosk-exit=""
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={stop}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={`group pointer-events-none fixed z-50 flex h-20 w-20 p-1.5 opacity-0 outline-none select-none focus-visible:opacity-100 ${place} ${pointerHeld ? "items-center justify-center" : TUCKED[place]} ${holding ? "opacity-100" : ""}`}
    >
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden className={`-rotate-90 ${pointerHeld ? "" : "size-9"}`}>
        {/* The ring a keyboard rests on is all there is to say where it is,
            so it's drawn to be seen (#905: a faint grey circle; #947: a
            thin one, still easy to miss), in the text's own colour, whole
            and thick, on a disc of the page's. So is one being held, by a
            mouse too, which doesn't cover it as a finger does (#922: a
            faint track over the clock's first digit). */}
        <circle cx="22" cy="22" r="20" className={`group-focus-visible:fill-[var(--background)] ${holding ? "fill-[var(--background)]" : "fill-transparent"}`} />
        <circle
          cx="22"
          cy="22"
          r="18"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="4"
          className={`group-focus-visible:[stroke-opacity:1] group-focus-visible:[stroke-width:5.5] ${holding ? "[stroke-opacity:1] [stroke-width:5.5]" : ""}`}
        />
        <circle
          cx="22"
          cy="22"
          r="18"
          fill="none"
          stroke="var(--accent-from)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={113.1}
          strokeDashoffset={holding ? 0 : 113.1}
          style={{ transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : "none" }}
        />
      </svg>
      {/* What to do, by the ring a keyboard is on (#1152's try-out: a ring
          alone didn't say Enter is held). */}
      {!only && !pointerHeld && (
        <span aria-hidden className="absolute top-3 left-12 hidden rounded-full bg-[var(--background)] px-2.5 py-1 text-sm whitespace-nowrap text-ink-90 group-focus-visible:block">
          Hold Enter to leave
        </span>
      )}
    </button>
  );
}
