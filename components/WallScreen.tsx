"use client";

import { useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { LEFT_WALL_KEY, RETURN_MS, WALL_KEY, forgetWall, keepWall, wallBoardId } from "@/lib/kiosk";
import { useCustomize } from "./Customize";
import { useEditMode } from "./EditMode";
import { useFavorites, useMyDashboard } from "./PrefsProvider";
import { useClearOfFocus } from "./useClearOfFocus";
import { serverAnswers } from "./useRedraw";

// A board a browser may have shown as its wall screen: its id and name,
// and the apps its wall screen offers to pin, whose favorites it shows
// (none for one laid out as on the board).
export type WallBoard = { id: string; name: string; offered: readonly string[] };

// The way back to the wall screen (#819), on every board of the browser
// that last showed one (Kiosk remembers it): someone who left it by holding
// a corner, by chance or to look at the board, found nothing to bring it
// back but the address retyped with ?kiosk, and on any other board than
// the wall's own, nothing at all (the second try-out of #819: the pinning
// line itself sent them to another). It names the wall's board, and,
// where nobody is signed in, as on the wall tablet the Help asks for
// (`signedOut`), goes back to it by itself after RETURN_MS with nothing
// touched, so a wall left on a board comes back without anyone knowing
// how. Not on a signed-in person's screen, where a kiosk was likely opened
// to try it; not while the board is being edited or customized, which a
// jump away would undo; and not where the page is out of sight, a tab
// behind others.
//
// With none of the apps the wall offers pinned, how to have some is said
// here, where it can be done, rather than on the wall to the household
// every day (it said "Pin apps as favorites on this tablet to open them
// from here", #892): on a tablet with other boards' pinned too (the review
// of #819).
//
// Left by a corner, the keyboard starts here; forgotten, it goes to the
// board's heading, and a screen reader hears that it's done (the second
// try-out of #819: both left the focus on the page's body, and Forget said
// nothing).
export default function WallScreen({ boards, signedOut }: { boards: readonly WallBoard[]; signedOut: boolean }) {
  const [kept, setKept] = useState<string | null>(null);
  // A `/` kept before is the visitor's home board, the first of `boards`
  // (they come in visibleBoards' order, whose first is it).
  const stored = wallBoardId(kept, boards[0]?.id ?? null);
  const [forgotten, setForgotten] = useState(false);
  const [was, setWas] = useState<string | null>(null);
  const { favorites, loaded } = useFavorites();
  const { hiddenApps } = useMyDashboard();
  const { editing } = useEditMode();
  const { on: customizing } = useCustomize();
  const box = useRef<HTMLDivElement>(null);
  const wall = stored === null || forgotten ? null : (boards.find((b) => b.id === stored) ?? null);
  const href = wall ? `/b/${encodeURIComponent(wall.id)}?kiosk` : null;
  const offers = wall ? wall.offered.filter((id) => !hiddenApps.has(id)) : [];
  const pinned = favorites.some((id) => offers.includes(id));

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage after mount
      setKept(window.localStorage.getItem(WALL_KEY));
    } catch {
      // Storage refused: nothing to offer.
    }
  }, []);

  // Just left by a corner: the keyboard starts here, at what was said.
  const id = wall?.id;
  useEffect(() => {
    if (!id) return;
    try {
      if (window.sessionStorage.getItem(LEFT_WALL_KEY) === null) return;
      window.sessionStorage.removeItem(LEFT_WALL_KEY);
    } catch {
      return;
    }
    box.current?.focus();
  }, [id]);

  // Back by itself after a while untouched.
  const busy = useRef(false);
  useEffect(() => {
    busy.current = editing || customizing;
  });
  useEffect(() => {
    if (!href || !signedOut) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(timer);
      const mine = setTimeout(async () => {
        const away = busy.current || document.visibilityState !== "visible";
        // Not to an error page while CtrlCenter is out (#1488): nobody would
        // bring the screen back from it.
        const there = !away && (await serverAnswers());
        // Touched, or left, as it asked.
        if (timer !== mine) return;
        // A page load, as the link is: the kiosk sets itself up anew.
        if (there) window.location.assign(href);
        else wait();
      }, RETURN_MS);
      timer = mine;
    };
    wait();
    const events = ["pointerdown", "keydown", "wheel", "scroll", "visibilitychange"] as const;
    for (const e of events) window.addEventListener(e, wait, { passive: true });
    return () => {
      clearTimeout(timer);
      timer = undefined;
      for (const e of events) window.removeEventListener(e, wait);
    };
  }, [href, signedOut]);

  const forget = () => {
    forgetWall();
    setForgotten(true);
    // Which it was, for Undo: one tap forgot it, beside the way back to it, and
    // whoever tapped by mistake didn't know the address that made it so.
    setWas(wall?.id ?? null);
    // The button goes with what it forgot: the keyboard goes to the
    // board's heading.
    const heading = document.querySelector<HTMLElement>("#main-content h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  };

  const undo = () => {
    if (was === null) return;
    keepWall(was);
    setKept(was);
    setForgotten(false);
    // Undo goes with what it undid: the keyboard goes to the notice again.
    requestAnimationFrame(() => box.current?.focus());
  };

  // Down the page the way back goes with the notice (#1534): a tap on a
  // calendar's entry opens its day, with the notice off the top, and whoever
  // tapped didn't know to scroll up for it. A signed-out tablet keeps it at
  // the foot of the screen then, where Customize has its Done.
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!id || !signedOut || !box.current || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((entries) => setAway(!entries.at(-1)!.isIntersecting), { rootMargin: "-56px 0px 0px" });
    seen.observe(box.current);
    return () => {
      seen.disconnect();
      setAway(false);
    };
  }, [id, signedOut]);
  const pill = useRef<HTMLAnchorElement>(null);
  const shown = away && !editing && !customizing;
  useClearOfFocus(pill, shown);

  if (!wall && !forgotten) return null;
  const minutes = Math.round(RETURN_MS / 60_000);
  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label="Wall screen"
        tabIndex={-1}
        data-wall-screen
        className={forgotten ? "" : "glass-card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 outline-none"}
      >
        {wall && (
          <>
            <div className="min-w-0 flex-[1_1_18rem]">
              <p className="text-sm font-semibold text-ink-90">This tablet&apos;s wall screen is {wall.name}.</p>
              <p className="mt-0.5 text-sm text-ink-60">
                {signedOut && <>It goes back there after {minutes} minutes untouched.</>}
                {offers.length > 0 && loaded && !pinned && (
                  <>
                    {" "}
                    To open apps from there, pin them on this screen: on a board with apps, Menu, then Customize, then each app&apos;s star.
                  </>
                )}
              </p>
            </div>
            {/* A finger's 44px on a phone or a small tablet (`tall`), and on
                a phone one over the other, as wide as each other. */}
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
              <button type="button" className={`${buttonClasses("ghost")} text-center`} onClick={forget}>
                Forget the wall screen
              </button>
              {/* A page load, as typing the address was: the kiosk sets itself
                  up from the start. */}
              <a href={href!} className={`${buttonClasses("primary")} text-center`}>
                Back to the wall screen
              </a>
            </div>
          </>
        )}
        {/* Said once it's forgotten, in the place the notice stood. */}
        <div className={forgotten ? "flex flex-wrap items-center gap-x-3 gap-y-2" : "contents"}>
          <p role="status" className={forgotten ? "text-sm text-ink-60" : "sr-only"}>
            {forgotten ? "This tablet no longer goes back to a wall screen." : ""}
          </p>
          {forgotten && was !== null && (
            <button type="button" className={buttonClasses("ghost", "sm")} onClick={undo}>
              Undo
            </button>
          )}
        </div>
      </div>
      {/* Beside the notice, not in it: its frosted card would hold it. */}
      {wall && shown && (
        <a
          ref={pill}
          href={href!}
          className={`${buttonClasses("primary")} fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 shadow-lg md:right-6 md:bottom-6`}
        >
          Back to the wall screen
        </a>
      )}
    </>
  );
}
