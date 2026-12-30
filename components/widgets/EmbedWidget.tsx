"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import SectionTitle from "../SectionTitle";
import CardScroll from "./CardScroll";

const never = () => () => {};
// A browser shows nothing from plain http inside a page on https, but for
// what's on the same computer.
const blocksHttp = () => window.location.protocol === "https:";
const LOCAL = /^http:\/\/(localhost|127\.[\d.]+)([:/]|$)/i;

// Another page in a frame (#1439). `src` is this site's page that holds it
// (app/api/embed/[id]/route.ts); `url` is the page itself, for the links to
// it. Where it can't be shown the card says why, as a browser says it in words
// about whoever runs the site, or not at all.
export default function EmbedWidget({
  src,
  url,
  title,
  refuses,
  sentTo,
  admin,
  showTitle = true,
}: {
  src: string;
  url: string;
  title: string;
  // The page doesn't let other sites frame it.
  refuses: boolean;
  // Where it sends the server on to, when that's another address.
  sentTo: string | null;
  admin: boolean;
  showTitle?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  // Which frame was held back: another address starts again.
  const [blocked, setBlocked] = useState<string | null>(null);
  const secure = useSyncExternalStore(never, blocksHttp, () => false);
  const { host } = new URL(url);

  // It can be held back before this page has come to life, with nobody to
  // hear it say so: it's marked as well.
  const look = (el: HTMLIFrameElement | null) => {
    frame.current = el;
    if (el?.contentDocument?.documentElement?.hasAttribute("data-blocked")) setBlocked(src);
  };
  useEffect(() => {
    const heard = (e: MessageEvent) => {
      // From the frame itself, not the page inside it.
      if (e.data === "embed:blocked" && e.origin === window.location.origin && e.source === frame.current?.contentWindow) setBlocked(src);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [src]);

  let why: ReactNode = null;
  if (secure && /^http:/i.test(url) && !LOCAL.test(url)) {
    why = `${host} is on http, and this dashboard on https: a browser doesn't show the one inside the other.${admin ? " Give the card the page's https address." : ""}`;
  } else if (refuses) {
    why = `${host} doesn't let itself be shown inside another page.${admin ? " That's set on its own side, or on the proxy in front of it." : ""}`;
  } else if (blocked === src) {
    why = `${host} sends you on to ${sentTo ?? "another address"}, and a card shows only the address it was given.${admin && sentTo ? " If that's the page you want, give the card that address." : ""}`;
  }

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
      {why ? (
        <div className="glass-card p-6">
          <CardScroll>
            <p className="text-sm text-ink-70">{why}</p>
            <a href={url} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm text-ink-80 underline underline-offset-2 hover:text-fg">
              Open {host}
            </a>
          </CardScroll>
        </div>
      ) : (
        <div className="glass-card overflow-hidden">
          <iframe key={src} ref={look} src={src} title={title} loading="lazy" className="block h-96 w-full border-0 [.widget-sized_&]:h-full" />
        </div>
      )}
    </section>
  );
}
