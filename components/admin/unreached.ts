"use client";

import { useEffect, useRef } from "react";
import { serverAnswers } from "../useRedraw";

// A save that CtrlCenter never answered: the network was gone, or a reverse
// proxy said it's out, as while it restarts. Nothing was wrong with the save, so
// it's sent again by itself once CtrlCenter answers.
export class Unreached extends Error {}

// Said after "Couldn't save".
export const UNREACHED = "the server can't be reached. It's saved once it answers.";

// Whether an answer is a proxy's, with CtrlCenter away: its own say what's wrong
// in JSON. Traefik's is a 404.
export const notOurs = (status: number, data: unknown): boolean => data === null && [404, 502, 503, 504].includes(status);

const ASK_MS = 5_000;
const MOST_MS = 60_000;

// Runs `again` once CtrlCenter answers, for as long as `waiting`. Where it
// answers and the save still doesn't get there, as with a proxy that refuses it,
// each try waits twice as long as the last, up to a minute.
export function useOnceBack(waiting: boolean, again: () => void): void {
  const run = useRef(again);
  useEffect(() => {
    run.current = again;
  });
  const tried = useRef({ times: 0, at: 0 });
  useEffect(() => {
    if (!waiting) return;
    let over = false;
    let asking = false;
    const ask = async () => {
      if (asking || document.hidden || navigator.onLine === false) return;
      asking = true;
      const there = await serverAnswers();
      asking = false;
      if (over) return;
      const { times, at } = tried.current;
      if (!there) {
        tried.current.times = 0;
        return;
      }
      if (Date.now() - at < Math.min(MOST_MS, ASK_MS * 2 ** times)) return;
      tried.current = { times: times + 1, at: Date.now() };
      run.current();
    };
    const every = setInterval(() => void ask(), ASK_MS);
    const now = () => void ask();
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      over = true;
      clearInterval(every);
      window.removeEventListener("online", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [waiting]);
}
