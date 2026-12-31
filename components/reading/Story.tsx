"use client";

import { useState, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import type { ReadingItem } from "@/lib/reading";
import StoryLink, { LeavesMark, VideoMark } from "./StoryLink";

// A story on the reading page (#841, #1147), as a lead or as a row under
// its day. Its text is the feed's, outside text: shown as text, never as
// HTML (lib/feed.ts makes it plain), and its picture comes through this
// server (/api/feed/picture), never from the feed's own host.
//
// The whole story opens it, its picture and its summary too (#1147): the
// title is the one link, and its hit area is the story (`row-open`, as the
// admin's rows have it), so a screen reader still meets one link a story.

export type StoryProps = {
  item: ReadingItem;
  // "9:14 AM" under a day, "Today, 9:14 AM" on a lead.
  time: string;
  // The feeds it's from, by name, and the first of them alone.
  from: string;
  feed: string;
  read: boolean;
  // New since the reader last looked, and not read since.
  fresh: boolean;
  // Marks it read (true) or unread; absent under View as, where nothing
  // is marked.
  onMark?: (on: boolean) => void;
  // Whether its picture came, once that's known; and whether one that didn't
  // takes no room, as none of its feed's do (./usePictureLuck.ts).
  onPicture?: (came: boolean) => void;
  noGap?: boolean;
};

export function ReadGlyph({ read }: { read: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      {read && <path d="m8.5 12.5 2.5 2.5 4.5-5" />}
    </svg>
  );
}

// The circle that marks a story read or unread: 44px to press, drawn 18,
// and pulled in so it takes only its line's height. It stands at the end
// of the story's first line (`HEAD`'s second column) and comes after the
// title in the page's order, so the keyboard reaches a story's link first.
const HEAD = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2";
function ReadToggle({ item, read, onMark }: Pick<StoryProps, "item" | "read" | "onMark">) {
  if (!onMark) return null;
  return (
    <button
      type="button"
      aria-pressed={read}
      aria-label={`Read: ${item.title}`}
      title={read ? "Mark as unread" : "Mark as read"}
      onClick={() => onMark(!read)}
      className={`${buttonClasses("plain", "icon")} relative z-10 col-start-2 row-start-1 -my-3.5 -mr-3 ${read ? "text-ink-60" : "text-ink-40"}`}
    >
      <ReadGlyph read={read} />
    </button>
  );
}

// The line over a story's title: whether it's new, its time, and its feed.
// The time comes first, where a long feed name used to wrap and leave the
// date on a line of its own (#1147); a name with no room beside the time
// goes under it whole, over two lines if it must.
// One that opens on its site has the sign for it by the feed's name, and one
// with a video says so.
function Meta({ item, time, from, fresh, read }: Pick<StoryProps, "item" | "time" | "from" | "fresh" | "read">) {
  return (
    <p className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-xs ${read ? "text-ink-50" : "text-ink-60"}`}>
      {(fresh || time) && (
        <span className="inline-flex shrink-0 items-center gap-x-2">
          {fresh && (
            <span className="inline-flex items-center gap-1 font-semibold text-fg">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--scene-from)]" />
              New<span className="sr-only">,</span>
            </span>
          )}
          {time && (
            <span className={`even-figures ${read ? "" : "text-ink-80"}`} suppressHydrationWarning>
              {time}
              {from && <span className="sr-only">,</span>}
            </span>
          )}
        </span>
      )}
      <span className="inline-flex max-w-full min-w-0 items-center gap-x-1.5">
        {from && <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{from}</span>}
        <LeavesMark story={item} />
      </span>
      {item.video && (
        <span className="inline-flex shrink-0 items-center gap-x-1">
          <span className="sr-only">, </span>
          <VideoMark />
          Video
        </span>
      )}
    </p>
  );
}

// A story's title, and the link that opens it where it has one: its page
// here, or its site (#1431).
function Title({ item, onMark, className, ring = "" }: Pick<StoryProps, "item" | "onMark"> & { className: string; ring?: string }) {
  return (
    <h3 className={`[overflow-wrap:anywhere] ${className}`}>
      <StoryLink story={item} onSite={() => onMark?.(true)} className={`row-open group-hover:underline ${ring}`} none={item.title}>
        {item.title}
      </StoryLink>
    </h3>
  );
}

// A wash of the theme's accent where a picture goes: what shows while it
// loads, and in a lead's frame if it never does, where a grey block showed
// and then went, and the list jumped up (#1147).
const WASH = {
  background:
    "linear-gradient(135deg, color-mix(in srgb, var(--accent-from) 22%, transparent), color-mix(in srgb, var(--accent-to) 16%, transparent))",
};

// A story's picture in a frame that keeps its place whether the picture
// loads, is slow or fails, so nothing moves. `lead`: a lead's frame, large
// on the first, which a small picture (a feed's thumbnail) doesn't fill:
// stretched to it, it was a blur, so it's shown at its own size over a soft
// copy of itself. A lead's frame whose picture failed stays, as the wash
// with the feed's name on it; a row's stays as an empty space, but for one
// with `noGap`.
export function Picture({
  src,
  dim,
  lead,
  eager = false,
  className,
  onPicture,
  noGap = false,
}: {
  src: string;
  dim: boolean;
  lead?: { big: boolean; from: string };
  eager?: boolean;
  className: string;
} & Pick<StoryProps, "onPicture" | "noGap">) {
  const [state, setState] = useState<"loading" | "full" | "small" | "failed">("loading");
  const look = (img: HTMLImageElement | null) => {
    if (!img || !img.complete) return;
    if (img.naturalWidth === 0) return fail();
    setState(lead?.big && img.naturalWidth < img.clientWidth * 0.5 ? "small" : "full");
    onPicture?.(true);
  };
  const fail = () => {
    setState("failed");
    onPicture?.(false);
  };
  if (state === "failed" && !lead) return noGap ? null : <div aria-hidden className={`${className} invisible`} />;
  return (
    <div aria-hidden className={`relative overflow-hidden ${className} ${dim ? "opacity-60" : ""}`} style={WASH} data-picture={state}>
      {state === "small" && (
        // eslint-disable-next-line @next/next/no-img-element -- the same picture, soft, behind a small one
        <img src={src} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-70 blur-2xl" />
      )}
      {state === "failed" ? (
        <span className={`absolute inset-0 flex items-center justify-center p-4 text-center leading-tight font-semibold text-ink-50 [overflow-wrap:anywhere] ${lead?.big ? "text-2xl" : "text-sm"}`}>
          <span className="line-clamp-3">{lead?.from}</span>
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a feed's picture through this server, not known at build time
        <img
          // One that loaded or failed before the page came to life fired
          // its event with nobody listening: it's found here.
          ref={look}
          src={src}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onLoad={(e) => look(e.currentTarget)}
          onError={fail}
          className={`absolute inset-0 h-full w-full ${state === "small" ? "object-scale-down" : "object-cover"} ${state === "loading" ? "opacity-0" : ""}`}
        />
      )}
    </div>
  );
}

// A lead story: its picture large, its title set large, its summary under
// it. `big` is the first of them, across two thirds of a wide screen with
// its picture beside its words; the others stand beside it.
export function Lead({ item, time, from, feed, read, fresh, onMark, onPicture, big }: StoryProps & { big: boolean }) {
  const title = read ? "font-medium text-ink-60" : "font-semibold text-fg";
  const frame = "shrink-0 rounded-[var(--surface-radius-inner)]";
  // The first: its picture over its words, and beside them on a wide
  // screen, where few words stand at its middle. On a phone the headline
  // comes first, then the picture, then the summary, so the first screen
  // has a headline and some of the picture above the bar at its foot. The
  // others: a small picture at the right on a phone, as a row has it, and a
  // taller one at the left from there up.
  const shape = big
    ? { box: "max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:content-start max-sm:gap-x-2 max-sm:gap-y-2 max-sm:px-5 max-sm:py-4 sm:flex-col lg:flex-row lg:gap-5", picture: "aspect-[2/1] max-sm:col-span-2 max-sm:row-start-3 max-sm:-mx-2 sm:w-full lg:aspect-auto lg:min-h-80 lg:w-[54%]", words: `max-sm:contents px-2 pt-1 pb-2 sm:px-3 ${item.picture ? "lg:content-center lg:py-4 lg:pr-5" : "lg:py-2"}` }
    : { box: "flex-row-reverse sm:flex-row", picture: "h-16 w-20 sm:h-auto sm:min-h-32 sm:w-[38%]", words: `py-1 pl-2 sm:py-2 sm:pr-3 ${item.picture ? "" : "max-sm:pr-2"}` };
  return (
    <div className={`flex h-full gap-4 p-3 ${shape.box}`} data-lead={big ? "big" : "small"}>
      {item.picture && <Picture src={item.picture} dim={read} lead={{ big, from: feed }} eager onPicture={onPicture} className={`${frame} ${shape.picture}`} />}
      <div className={`${HEAD} min-w-0 flex-1 content-start gap-y-2 ${shape.words} ${item.picture ? (big ? "lg:pl-0" : "sm:pl-0") : "sm:pl-3"}`}>
        <Meta item={item} time={time} from={from} fresh={fresh} read={read} />
        <Title
          item={item}
          onMark={onMark}
          ring="after:rounded-[var(--surface-radius)]!"
          className={`col-span-2 ${title} ${big ? "pb-1 text-2xl leading-tight tracking-tight sm:text-3xl sm:leading-[1.15] lg:line-clamp-5" : "text-base leading-snug sm:text-lg sm:leading-snug lg:line-clamp-4"}`}
        />
        {item.summary && (
          <p className={`col-span-2 [overflow-wrap:anywhere] ${big ? "text-base leading-relaxed lg:line-clamp-4" : "line-clamp-2 text-sm leading-relaxed"} ${read ? "text-ink-50" : "text-ink-70"}`}>{item.summary}</p>
        )}
        <ReadToggle item={item} read={read} onMark={onMark} />
      </div>
    </div>
  );
}

// A story under its day: its time and feed, its title, its summary, and a
// small picture beside them.
export function Row({ item, time, from, read, fresh, onMark, onPicture, noGap }: StoryProps) {
  return (
    <div className={`${HEAD} gap-y-1`}>
      <Meta item={item} time={time} from={from} fresh={fresh} read={read} />
      <div className="col-span-2 flex gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {/* Its focus ring is drawn inside its cell, rounded as the panel
              is, so one in a corner keeps to the panel's. */}
          <Title
            item={item}
            onMark={onMark}
            className={`text-base leading-snug ${read ? "font-normal text-ink-55" : "font-semibold text-fg"}`}
            ring="after:rounded-[var(--surface-radius)]! focus-visible:after:outline-offset-[-5px]!"
          />
          {item.summary && <p className={`line-clamp-3 max-w-[80ch] text-sm leading-relaxed [overflow-wrap:anywhere] ${read ? "text-ink-50" : "text-ink-70"}`}>{item.summary}</p>}
        </div>
        {item.picture && <Picture src={item.picture} dim={read} onPicture={onPicture} noGap={noGap} className="h-16 w-20 shrink-0 rounded-[var(--control-radius)] sm:h-[4.5rem] sm:w-24" />}
      </div>
      <ReadToggle item={item} read={read} onMark={onMark} />
    </div>
  );
}

// A heading for a group of stories, with what's said beside it.
export function GroupHeading({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  // The count goes under the heading when the two don't fit side by side
  // with the heading's parts each whole: on a 320px phone "Tuesday,
  // December 22" ran into "6 more stories" (#824, #1267). The heading
  // starts from its narrowest (basis-[min-content], which counts a part
  // set to its whole width, as the day's date is) and takes the room there is;
  // alone on a line it can still narrow (min-w-0), so a part wider than the
  // card breaks rather than running past its edge.
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-3">
      <h2 id={id} className="flex min-w-0 grow basis-[min-content] flex-wrap items-baseline gap-x-2 text-base font-semibold" suppressHydrationWarning>
        {children}
      </h2>
      {aside && <span className="shrink-0 text-xs text-ink-60 even-figures">{aside}</span>}
    </div>
  );
}
