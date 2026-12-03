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

// A board as a kiosk (#548): on a wall tablet, as a visitor sees it, with no
// page chrome. The pointer hides when it rests, the screen is kept awake
// where the browser allows (Screen Wake Lock), what the server drew is drawn
// again every ten minutes, and the page reloads itself once the server has
// been restarted, as an upgrade does. The layout drifts a few pixels every
// few minutes and the screen dims at night, against burn-in. Holding any
// corner for three seconds leaves, to `exit`.
export default function Kiosk({ exit, children }: { exit: string; children: ReactNode }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [night, setNight] = useState(false);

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

  return (
    <>
      <div style={{ transform: `translate(${dx}px, ${dy}px)`, transition: "transform 60s linear" }}>{children}</div>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-40 bg-black transition-opacity duration-[600s]"
        style={{ opacity: night ? 0.45 : 0 }}
      />
      {(["top-0 left-0", "top-0 right-0", "bottom-0 left-0", "bottom-0 right-0"] as const).map((corner) => (
        <Corner key={corner} place={corner} exit={exit} />
      ))}
    </>
  );
}

// One corner to leave by: held for three seconds, by a finger, a mouse, or
// Enter or Space, a ring filling as it's held.
function Corner({ place, exit }: { place: string; exit: string }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = () => {
    if (timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => window.location.assign(exit), HOLD_MS);
  };
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label="Hold for three seconds to leave the kiosk"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={stop}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed z-50 flex h-20 w-20 touch-none items-center justify-center opacity-0 outline-none select-none focus-visible:opacity-100 ${place} ${holding ? "opacity-100" : ""}`}
    >
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden className="-rotate-90">
        <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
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
