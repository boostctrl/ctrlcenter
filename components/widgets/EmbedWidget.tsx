"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import type { EmbedAnswer } from "@/lib/embed";
import { Loading } from "../kit/states";
import LateRedraw from "../LateRedraw";
import SectionTitle from "../SectionTitle";
import CardScroll from "./CardScroll";

const never = () => () => {};
// A browser shows nothing from plain http inside a page on https, but for
// what's on the same computer.
const blocksHttp = () => window.location.protocol === "https:";
const LOCAL = /^http:\/\/(localhost|127\.[\d.]+)([:/]|$)/i;

// How often a card whose page is down looks again by itself, as nobody presses
// anything on a wall screen.
const AGAIN_MS = 120_000;
// A camera's page never says it's all there, nor does one still waiting for a
// picture: where the page is known to answer, it's taken to be by then.
const THERE_MS = 10_000;

// What this site's page around the frame says of it (app/api/embed/[id]/route.ts).
type Heard = { shown: boolean; up: boolean; over: "moved" | "link" | "down" | null; to: string | null };
const isHeard = (v: unknown): v is Heard => typeof v === "object" && v !== null && typeof (v as Heard).shown === "boolean" && [null, "moved", "link", "down"].includes((v as Heard).over);
function marked(root: HTMLElement | null | undefined): Heard | null {
  try {
    const mark: unknown = JSON.parse(root?.getAttribute("data-embed") ?? "null");
    return isHeard(mark) ? mark : null;
  } catch {
    return null;
  }
}

// This site's page around the frame, as light or dark as the board: drawn in the
// other one, a frame has a plain sheet behind it.
function dress(frame: HTMLIFrameElement | null) {
  const root = frame?.contentDocument?.documentElement;
  if (root) root.style.colorScheme = getComputedStyle(document.documentElement).colorScheme;
}

// Another page in a frame (#1439). `src` is this site's page that holds it;
// `url` is the page itself, for the links to it. Where it can't be shown the
// card says why, as a browser says it in words about whoever runs the site, or
// not at all.
export default function EmbedWidget({
  src,
  url,
  title,
  said,
  admin,
  drawnAt,
  showTitle = true,
}: {
  src: string;
  url: string;
  title: string;
  // What the server heard from the page, once it has.
  said: EmbedAnswer | null;
  admin: boolean;
  drawnAt: number;
  showTitle?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const skip = useRef<HTMLButtonElement | null>(null);
  const past = useRef<HTMLSpanElement | null>(null);
  const pressed = useRef(false);
  // Which try it is at which address, and what that one's frame has said:
  // another starts again.
  const [round, setRound] = useState(0);
  // The one somebody pressed for.
  const [asked, setAsked] = useState(0);
  const key = `${src} ${round}`;
  const [heard, setHeard] = useState<(Heard & { key: string }) | null>(null);
  const now = heard?.key === key ? heard : null;
  const secure = useSyncExternalStore(never, blocksHttp, () => false);
  const { host: address, origin } = new URL(url);
  // By its address to the admin who gave it: one and a port say nothing to
  // anyone else. And in a link's or a button's name.
  const host = admin ? address : "The page";
  const named = admin ? address : title;

  // What's known of the page through a few tries at it. `open`: the frame was
  // in sight before there was any word. `kept`: the page is there, by the
  // server's word or this browser's, or somebody said to show it. From then on
  // it isn't taken away for a bad word from the server, as when its app restarts.
  // `fell`: it didn't answer either of them, and hasn't since.
  const good = !!said && !said.silent && said.refuses !== "always" && !said.blank;
  const [known, setKnown] = useState({ src, key, open: false, kept: false, fell: false });
  const was = known.key === key ? known : { open: false, kept: false, fell: known.src === src && known.fell };
  const kept = was.kept || good || now?.up === true;
  const fell = !kept && (now?.over ? now.over === "down" : was.fell);
  const open = was.open || !said;
  if (known.key !== key || known.open !== open || known.kept !== kept || known.fell !== fell) setKnown({ src, key, open, kept, fell });
  const word = kept ? null : said;

  useEffect(() => {
    const turned = new MutationObserver(() => dress(frame.current));
    turned.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => turned.disconnect();
  }, []);
  // Its frame can have said it before this page came to life, with nobody to
  // hear: it's marked as well.
  const hold = useCallback(
    (el: HTMLIFrameElement | null) => {
      frame.current = el;
      dress(el);
      const mark = marked(el?.contentDocument?.documentElement);
      if (mark) setHeard({ ...mark, key });
    },
    [key]
  );
  useEffect(() => {
    const listen = (e: MessageEvent<{ embed?: unknown } | null>) => {
      // From the frame itself, not the page inside it.
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || !isHeard(e.data?.embed)) return;
      dress(frame.current);
      setHeard({ ...e.data.embed, key });
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [key]);

  // The server got no answer from the page. That's no word on this browser, so
  // the frame's asked to look for itself, and is out of sight until it has: a
  // browser has a gray icon for a page that's down.
  const silent = word?.silent === true;
  const unsure = silent && !open;
  const look = silent && now !== null && !now.over;
  useEffect(() => {
    if (look) frame.current?.contentWindow?.postMessage("embed:look", window.location.origin);
  }, [look, now]);
  useEffect(() => {
    if (!fell) return;
    const again = setInterval(() => setRound((n) => n + 1), AGAIN_MS);
    return () => clearInterval(again);
  }, [fell]);
  const [there, setThere] = useState<string | null>(null);
  useEffect(() => {
    if (!kept) return;
    const by = setTimeout(() => setThere(key), THERE_MS);
    return () => clearTimeout(by);
  }, [kept, key]);

  // A browser may name the page it asked, not where that led.
  const led = now?.to && now.to !== origin ? now.to : null;
  const sentTo = said?.sentTo ?? led;
  const press = (words: string, act: () => void, busy = false) => (
    <button
      type="button"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return;
        pressed.current = true;
        act();
      }}
      className={`${buttonClasses("ghost", "sm")} aria-disabled:opacity-50`}
    >
      {words}
    </button>
  );
  const again = () => {
    setRound(round + 1);
    setAsked(round + 1);
  };
  let why: ReactNode = null;
  let act: ReactNode = null;
  // Tried again out of sight, behind the words: they stay till it answers.
  let behind = false;
  if (secure && /^http:/i.test(url) && !LOCAL.test(url)) {
    why = `${host} is on http, and this dashboard on https: a browser doesn't show the one inside the other.${admin ? " Give the card the page's https address." : ""}`;
  } else if (word?.refuses === "always") {
    why = `${host} doesn't let itself be shown inside another page.${admin ? " That's set on its own side, or on the proxy in front of it." : ""}`;
  } else if (word?.blank) {
    why = "file" in word.blank ? `${host} sends a file to save here, not a page to show.${admin ? " Give the card a page's address." : ""}` : `${host} answered with an error (${word.blank.error}) and nothing to show.`;
  } else if (now?.over === "moved") {
    why = `${host} sends you on to ${sentTo ?? "another address"}, and a card shows only the address it was given.${admin && sentTo ? " If that's the page you want, give the card that address." : ""}`;
  } else if (now?.over === "link") {
    why = `The page went on to ${led ?? "another address"}, and a card shows only ${admin ? address : "the one it was given"}.`;
    act = press(`Back to ${named}`, again);
  } else if (fell) {
    why = `${host} doesn't answer.`;
    behind = now?.over !== "down";
    // Nor can a browser tell a page that's down from one that won't be asked
    // from another: this one's theirs to look at.
    act = (
      <>
        {behind && asked === round ? press("Trying…", again, true) : press("Try again", again)}
        {press("Show it anyway", () => setKnown({ src, key, open: true, kept: true, fell: false }))}
      </>
    );
  }
  // The button that was pressed is gone with the words it was under.
  const clear = !why;
  useEffect(() => {
    if (!clear || !pressed.current) return;
    pressed.current = false;
    if (!document.activeElement || document.activeElement === document.body) skip.current?.focus({ preventScroll: true });
  }, [clear]);

  return (
    <section>
      {showTitle && (
        <SectionTitle
          action={
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${title}`}
              className="inline-flex shrink-0 items-center text-xs text-ink-45 transition-colors hover:text-ink-80 on-phone:min-h-11 on-phone:text-sm off-phone:pointer-coarse:-my-3.5 off-phone:pointer-coarse:min-h-11"
            >
              Open
            </a>
          }
        >
          {title}
        </SectionTitle>
      )}
      {/* One box for both, or the frame would load again as the words go. */}
      <div data-framed={why ? undefined : ""} className={`glass-card relative ${why ? "p-6" : "flex flex-col overflow-hidden"}`}>
        {why && (
          <CardScroll>
            <p className="text-sm text-ink-70">{why}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
              {act}
              <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-ink-80 underline underline-offset-2 hover:text-fg">
                Open {named}
              </a>
            </div>
          </CardScroll>
        )}
        {/* A page can hold any number of Tab stops, all of them before the
            next card's. */}
        {!why && (
          <button
            ref={skip}
            type="button"
            onClick={() => past.current?.focus()}
            className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-3 focus-visible:left-3 focus-visible:z-10 focus-visible:rounded-lg focus-visible:bg-[var(--background)] focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:shadow-lg"
          >
            Skip past {title}
          </button>
        )}
        {(!why || behind) && (
          <div
            className={
              why
                ? "invisible absolute top-0 left-0 size-px overflow-hidden"
                : "relative h-96 on-phone:max-h-[60svh] [.widget-sized_&]:h-auto [.widget-sized_&]:max-h-none [.widget-sized_&]:min-h-0 [.widget-sized_&]:flex-1"
            }
          >
            {/* Behind the frame, which has nothing of its own to cover them
                with till its page comes. */}
            {!why && (unsure || !(now?.shown || there === key)) && (
              <div className="absolute inset-0 overflow-hidden p-6">
                <Loading what={title} live={false} rows={4} />
              </div>
            )}
            <iframe
              key={key}
              ref={hold}
              src={src}
              title={title}
              loading="lazy"
              // One with no word in it at all isn't the page that has them.
              onLoad={() => setHeard((h) => (h?.key === key ? h : { key, shown: true, up: true, over: null, to: null }))}
              className={`relative block h-full w-full border-0 ${unsure ? "invisible" : ""}`}
            />
          </div>
        )}
        {!why && said?.refuses === "signedOut" && (
          <p className="shrink-0 truncate border-t border-fg/10 px-4 py-2 text-xs text-ink-60">
            Blank?{" "}
            <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink-90">
              Sign in to {named}
            </a>
            , then reload.
          </p>
        )}
        {!why && <span ref={past} tabIndex={-1} className="sr-only" />}
        {/* One that hasn't answered the server by now is given a word soon. */}
        {!said && <LateRedraw late={src} drawnAt={drawnAt} />}
      </div>
    </section>
  );
}
