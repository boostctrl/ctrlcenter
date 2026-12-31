"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { buttonClasses } from "@/lib/buttons";
import { useFocusTrap } from "@/components/admin/useFocusTrap";
import { useOverPage } from "@/components/useHeldPage";

// A story's picture, to press to see it as large as the screen allows (#1523):
// the words in a wide comic strip are too small to read at a column's width on
// a phone, and turning the phone gives the strip its longer side.
//
// It's the picture that's in the story, by the same address, so nothing more is
// asked of anyone. A finger or the mouse presses the picture itself, which so
// keeps what a browser does with one (saving it, sharing it). The keyboard and
// a screen reader have a button over it.
//
// Only one with more to see opens: drawn smaller than it is, or cut to a frame,
// and no smaller than an icon.
const ICON = 100;
function hasMore({ naturalWidth, naturalHeight, clientWidth, clientHeight }: HTMLImageElement): boolean {
  if (!naturalWidth || !naturalHeight || Math.max(clientWidth, clientHeight) < ICON) return false;
  const [across, down] = [clientWidth / naturalWidth, clientHeight / naturalHeight];
  const drawn = Math.max(across, down);
  const isCut = Math.min(across, down) < drawn * 0.9;
  return drawn < 0.95 || (isCut && drawn < TWICE);
}
// No larger than this many times its own size, past which it's only a blur.
const TWICE = 2;
// Taller than this for its width, all of it at once is a thread of a picture:
// it's as wide as it can be, and scrolls. A phone's screenshot is under it.
const TALL = 2.4;

// The name of its button, short, as a list of them is read out.
const MAX_NAME = 80;
const short = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME).trimEnd()}…` : name);

type Shown = { src: string; width: number; height: number; lang?: string };

const topOf = (el: Element) => el.getBoundingClientRect().top;

export default function Larger({
  as: Place = "span",
  name,
  alt = "",
  caption,
  children,
}: {
  // A `span` can stand in a paragraph.
  as?: "span" | "div";
  // What it's called: its caption's words, or its own.
  name?: string;
  alt?: string;
  caption?: ReactNode;
  // The picture as the story has it.
  children: ReactNode;
}) {
  const place = useRef<HTMLSpanElement & HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  // How far down the screen it was as it was pressed.
  const top = useRef(0);
  const { isOpen, open, close } = useOverPage();

  useEffect(() => {
    const img = place.current?.querySelector("img");
    if (!img) return;
    const look = () => setMore(hasMore(img));
    img.addEventListener("load", look);
    // It's as large as its column, which a turned phone changes.
    const sized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    sized?.observe(img);
    return () => {
      img.removeEventListener("load", look);
      sized?.disconnect();
    };
  }, []);

  // Closed, the story is where it was, though the phone was turned meanwhile.
  useEffect(() => {
    const el = place.current;
    if (!isOpen || !el) return;
    return () => {
      requestAnimationFrame(() => {
        const off = topOf(el) - top.current;
        if (el.isConnected && Math.abs(off) > 1) window.scrollBy({ top: off, behavior: "instant" });
      });
    };
  }, [isOpen]);

  const press = () => {
    const img = place.current?.querySelector("img");
    if (!img) return;
    setShown({ src: img.src, width: img.naturalWidth, height: img.naturalHeight, lang: img.closest<HTMLElement>("[lang]")?.lang });
    top.current = topOf(place.current!);
    // What the focus comes back to, however it was opened.
    button.current?.focus({ preventScroll: true });
    open();
  };

  return (
    <>
      <Place ref={place} data-larger={more ? "more" : ""} className={more ? "relative cursor-zoom-in" : "relative"} onClick={more ? press : undefined}>
        {children}
        {more && (
          <button
            ref={button}
            type="button"
            aria-haspopup="dialog"
            aria-label={name ? `See the picture larger: ${short(name)}` : "See the picture larger"}
            className="pointer-events-none absolute inset-0 rounded-[var(--control-radius)]"
          />
        )}
      </Place>
      {isOpen && shown && <Open picture={shown} name={name || "The story’s picture"} alt={alt} caption={caption} onClose={close} />}
    </>
  );
}

// The picture over all of the screen, on the page's own color. Its caption is
// under it, and Close at the foot, in reach of a thumb. Escape closes it, and so
// do a press beside the picture and a phone's Back.
//
// Two fingers zoom it as they do any page: nothing here says otherwise.
function Open({ picture: { src, width, height, lang }, name, alt, caption, onClose }: { picture: Shown; name: string; alt: string; caption?: ReactNode; onClose: () => void }) {
  const trap = useFocusTrap<HTMLDivElement>(true);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A task later, so the key that opened it is over before the focus is on
    // Close (#146). From there the arrows scroll a tall one.
    const seed = setTimeout(() => button.current?.focus({ preventScroll: true }), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(seed);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const isTall = height > width * TALL;
  return createPortal(
    <div
      ref={trap}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      data-over-page
      className="fixed inset-0 z-[70] flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain bg-background"
      onClick={(e) => {
        if (!(e.target as Element).closest("img, [data-caption], button")) onClose();
      }}
    >
      {/* With a long caption the picture keeps most of the screen, and the
          caption is scrolled to. */}
      <div className={`grid w-full flex-none place-items-center ${isTall ? "[container-type:inline-size]" : "min-h-[65%] grow [container-type:size]"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the story's own picture, through this server */}
        <img
          src={src}
          alt={alt}
          // What a drawing with no ground of its own is seen on, in black lines
          // or in white: in dark, black ones were lost on the page's color.
          className="bg-[color-mix(in_srgb,white_55%,var(--background))]"
          style={{ width: isTall ? `min(100cqw, ${width}px)` : `min(100cqw, 100cqh * ${width / height}, ${width * TWICE}px)`, aspectRatio: `${width} / ${height}` }}
        />
      </div>
      {caption && (
        <div data-caption lang={lang} dir="auto" className="flex-none px-5 pt-3 text-sm leading-relaxed text-ink-70 [overflow-wrap:anywhere] sm:flex sm:min-h-14 sm:items-center sm:py-3 sm:pr-32 [&_a]:underline [&_a]:underline-offset-2">
          <div>{caption}</div>
        </div>
      )}
      <div className={`pointer-events-none sticky bottom-0 flex h-14 flex-none items-center justify-end px-3 ${caption ? "sm:-mt-14" : ""}`}>
        <span className="pointer-events-auto rounded-[var(--control-radius)] bg-background">
          <button ref={button} type="button" onClick={onClose} className={buttonClasses("ghost")}>
            Close
          </button>
        </span>
      </div>
    </div>,
    document.body
  );
}
