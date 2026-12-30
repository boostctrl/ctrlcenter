"use client";

import { useEffect, useState } from "react";
import { buttonClasses } from "@/lib/buttons";
import { greetingFor, hourIn } from "@/lib/datetime";
import { useViewerZone } from "../PrefsProvider";
import { HEADING_FACE } from "@/lib/fonts";
import type { IconStyle } from "@/lib/icon-style";
import type { Mode } from "../prefs/themeApply";
import { SampleIcon } from "./IconFields";
import { TEXT_SIZES, type TextSize } from "@/lib/typography";

// A miniature of the dashboard for the mode being edited (#328): the greeting
// with its accent mark and a section label, both in the heading font and
// set as the theme sets its headings (#824), an app card drawn with the
// real `glass-card` surface (so the design, tune and colors show as they
// will) with an uptime in the font for numbers, a status dot, a primary and
// a ghost button, and text at each ink level, all at the theme's text size. It
// paints with the live CSS variables — the builder previews the edited mode
// on the whole page — so it needs no props beyond the mode's name. Beside
// the tabs where there's room for it (ThemeEditor), and left out on a phone.
// The one thing the page may not show is the theme's text size, when the
// reader has their own (#824): given it (`textSize`), the card is drawn at
// the theme's, so it still shows what the theme sets. The app's icon is in
// the page's style, or in the one it's given with the id of its filters
// (#832), for a theme that isn't the page's. `onScene`: over a picture of such
// a theme's own scene and wallpaper, with no box of its own, which covered them.
export function PreviewCard({ mode, textSize, icons, tones, onScene = false }: { mode: Mode; textSize?: TextSize; icons?: IconStyle | null; tones?: string; onScene?: boolean }) {
  const greeting = useGreeting();
  const factor = textSize && TEXT_SIZES.find((x) => x.id === textSize)?.factor;
  // Straight on the scene, as such words are on a page.
  const words = onScene ? "on-page " : "";
  return (
    <div
      aria-label={`Preview of the ${mode} theme`}
      className={`p-3 ${onScene ? "" : "rounded-lg border border-fg/10"} ${factor ? "type-scope" : ""}`}
      style={{ ...(onScene ? {} : { background: "color-mix(in srgb, var(--background) 92%, transparent)" }), ...(factor ? { "--text-size": String(factor) } : {}) } as React.CSSProperties}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className={`${words}text-[10px] font-semibold tracking-[0.15em] ${onScene ? "text-ink-60" : "text-ink-45"} section-label`}>
          Preview · {mode}
        </span>
        {!onScene && <span className="text-[10px] text-ink-40">live</span>}
      </div>
      {/* The greeting and a section's name are headings on the dashboard,
          so here they're in the theme's heading font too (#823). */}
      <p className={`${onScene ? "on-page-plain " : ""}type-heading mt-2 text-xl leading-tight font-bold tracking-tight text-fg`} style={HEADING_FACE}>
        <span suppressHydrationWarning>{greeting}</span>
        <span className="gradient-text">!</span>
      </p>
      {/* Gray, as a card's heading is (SectionTitle): of a board's, only a
          bookmark group's is in the accent (#1371). */}
      <p className={`${words}mt-2 text-[10px] font-semibold tracking-[0.2em] text-ink-60 section-label`} style={HEADING_FACE}>
        Applications
      </p>
      <div className="glass-card mt-2 flex items-center gap-3 px-3 py-2.5">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
          <span className="absolute inline-flex h-full w-full rounded-full bg-status-up/60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-status-up" />
        </span>
        <SampleIcon name="play" icons={icons} tones={tones} className="[--glyph:1.25rem] [--tile-radius:0.5rem] [--tile:calc(var(--spacing)*8)]" />
        <span className="min-w-0 flex-1">
          {/* One word, which one line holds at a theme's large text (#1330). */}
          <span className="block text-sm leading-tight font-semibold text-ink-90">Movies</span>
          <span className="block truncate text-xs text-ink-55">Jellyfin</span>
        </span>
        {/* A number, as a stat is one: in the theme's font for numbers
            (#824). */}
        <span className="shrink-0 text-sm font-semibold text-ink-80 tabular-nums">99.98%</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {/* Named for what they are: as Save and Cancel, above an editor's
            own, they were pressed (#1393). */}
        <span className={`${buttonClasses("primary", "sm")} pointer-events-none`}>Main button</span>
        <span className={`${buttonClasses("ghost", "sm")} pointer-events-none`}>Other</span>
      </div>
      <p className={`${words}mt-2 text-xs leading-snug`}>
        <span className="text-ink-90">Primary text, </span>
        <span className="text-ink-60">secondary, </span>
        <span className="text-ink-40">and a hint.</span>
      </p>
    </div>
  );
}

// The greeting the home page gives at this hour in the viewer's zone (#911),
// where the preview said "Good evening" at any hour. Set after mount, as the
// home's own is, so the server's hour doesn't stay.
function useGreeting(): string {
  const { timezone } = useViewerZone();
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setHour(hourIn(new Date(), timezone));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [timezone]);
  return hour === null ? "Hello" : greetingFor(hour);
}
