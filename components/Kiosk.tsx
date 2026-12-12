"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { HOLD_MS, IDLE_MS, driftAt, isNight } from "@/lib/kiosk";

// How often the server-rendered parts (a calendar, a feed) are drawn again,
// and how often the server is asked whether it was restarted. Live parts
// (status, weather) keep themselves current.
const REFRESH_MS = 10 * 60_000;
const HEALTH_MS = 60_000;
const DRIFT_MS = 4 * 60_000;
// How soon a page drawn without a source that hadn't answered yet is drawn
// again (#883), doubling each time it still hasn't.
export const LATE_MS = 3_000;

// A board as a kiosk (#548): on a wall tablet, as a visitor sees it, with no
// page chrome. The pointer hides when it rests, the screen is kept awake
// where the browser allows (Screen Wake Lock), what the server drew is drawn
// again every ten minutes, and the page reloads itself once the server has
// been restarted, as an upgrade does. The layout drifts a few pixels every
// few minutes and the screen dims at night, against burn-in. Holding any
// corner for three seconds leaves, to `exit`: a hold anywhere in a corner,
// so a tap on what's there still reaches it (#656). `waiting` is when the
// server drew a page that went without something slow (the ambient view's
// sources have a deadline, #883), and undefined when it had everything.
export default function Kiosk({ exit, waiting, children }: { exit: string; waiting?: number; children: ReactNode }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [night, setNight] = useState(false);

  // What was late is asked for again soon, and less soon each time it's
  // still missing, up to the ordinary ten minutes.
  const tries = useRef(0);
  useEffect(() => {
    if (waiting === undefined) {
      tries.current = 0;
      return;
    }
    const timer = setTimeout(
      () => {
        tries.current += 1;
        router.refresh();
      },
      Math.min(LATE_MS * 2 ** tries.current, REFRESH_MS)
    );
    return () => clearTimeout(timer);
  }, [waiting, router]);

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

  // Drawn again now and then; reloaded once the server has restarted.
  useEffect(() => {
    let started: number | null = null;
    const refresh = setInterval(() => router.refresh(), REFRESH_MS);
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
  }, [router]);

  // Against burn-in: the drift, and the dimmer night.
  useEffect(() => {
    const tick = () => setNight(isNight(new Date().getHours()));
    tick();
    const clock = setInterval(tick, 60_000);
    const drift = setInterval(() => setStep((s) => s + 1), DRIFT_MS);
    return () => {
      clearInterval(clock);
      clearInterval(drift);
    };
  }, []);
  const [dx, dy] = driftAt(step);

  // A hold in a corner, wherever on the page it starts: the corners aren't
  // laid over the board, so a tap on a tile there still opens it (#656).
  const [held, setHeld] = useState<Place | null>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; id: number } | null>(null);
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
      hold.current = { id: e.pointerId, timer: setTimeout(() => window.location.assign(exit), HOLD_MS) };
    };
    const move = (e: PointerEvent) => {
      if (hold.current?.id === e.pointerId && !cornerAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight)) stop();
    };
    const up = (e: PointerEvent) => {
      if (hold.current?.id === e.pointerId) stop();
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
  }, [exit]);

  return (
    <>
      {/* Moved by its offset, not a transform: a transform would make this
          the box a fixed overlay inside the board is placed in (#656). */}
      <div style={{ position: "relative", left: dx, top: dy, transition: "left 60s linear, top 60s linear" }}>{children}</div>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-40 bg-black transition-opacity duration-[600s]"
        style={{ opacity: night ? 0.45 : 0 }}
      />
      {PLACES.map((corner) => (
        <Corner key={corner} place={corner} exit={exit} pointerHeld={held === corner} />
      ))}
    </>
  );
}

const PLACES = ["top-0 left-0", "top-0 right-0", "bottom-0 left-0", "bottom-0 right-0"] as const;
type Place = (typeof PLACES)[number];
// How far in from its edges a corner reaches.
const CORNER_PX = 80;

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
// Space on the button, which lets every pointer through.
function Corner({ place, exit, pointerHeld }: { place: Place; exit: string; pointerHeld: boolean }) {
  const [keyHeld, setKeyHeld] = useState(false);
  const holding = keyHeld || pointerHeld;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = () => {
    if (timer.current) return;
    setKeyHeld(true);
    timer.current = setTimeout(() => window.location.assign(exit), HOLD_MS);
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
      aria-label="Hold for three seconds to leave the kiosk"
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
            and thick, on a disc of the page's; under a finger, which knows
            where it is, it stays a faint track. */}
        <circle cx="22" cy="22" r="20" className="fill-transparent group-focus-visible:fill-[var(--background)]" />
        <circle
          cx="22"
          cy="22"
          r="18"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="4"
          className="group-focus-visible:[stroke-opacity:1] group-focus-visible:[stroke-width:5.5]"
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
    </button>
  );
}
