"use client";

import { useRef, type CSSProperties } from "react";
import AsideStrip from "@/components/admin/editor/AsideStrip";
import { useLookPrefs } from "@/components/PrefsProvider";
import { SampleIcon } from "@/components/theme-builder/IconFields";
import { scenePreview } from "@/components/theme-builder/scenePreview";
import { lookClass, lookParts } from "@/components/widgets/look";
import { HEADING_FACE } from "@/lib/fonts";
import type { WidgetInstance } from "@/lib/schema";
import { cardNames } from "@/lib/widgets/labels";

// What a card's own look does, as it's chosen (#1324): a small card like it,
// over the scene or the wallpaper of the look the page is in, dark or light.
// Beside a board the card itself shows it; on Admin → Boards & widgets there
// was nothing to see. A picture only: each choice says itself in words. Once
// it has scrolled off, a smaller one stays along the top of the screen: on a
// phone the accents are most of a screen below it.
export default function CardLookPreview(props: { w: WidgetInstance; headingHidden?: boolean }) {
  const inFull = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={inFull}>
        <Picture {...props} />
      </div>
      <AsideStrip of={inFull}>
        <Picture {...props} small />
      </AsideStrip>
    </>
  );
}

// As its card is headed on a board, which for a calendar isn't its type.
const nameOf = (w: WidgetInstance) => cardNames([w], { weather: true, holidays: true, tile: () => undefined, feed: () => undefined })[w.id];

function Picture({ w, headingHidden = false, small = false }: { w: WidgetInstance; headingHidden?: boolean; small?: boolean }) {
  const { resolvedMode, surfaceIsLight, sceneFor } = useLookPrefs();
  // The scene over the page's own wallpaper layer, as the page has them. A
  // picker's swatch of a scene is stronger than the scene is behind a board,
  // most of all on a light page, and the words here are to be judged by it.
  const faint = (color: string) => `color-mix(in srgb, ${color} ${surfaceIsLight ? 28 : 45}%, transparent)`;
  const scene: CSSProperties = { background: scenePreview(sceneFor(resolvedMode), faint("var(--scene-from)"), faint("var(--scene-to)"), "transparent"), backgroundOrigin: "border-box" };
  return (
    <div aria-hidden inert data-testid={small ? "look-strip" : "look-preview"} className="relative isolate overflow-hidden rounded-xl border border-fg/10 bg-background text-fg">
      <div className="wallpaper-layer in-picture" />
      <div className={small ? "px-4 py-3" : "px-5 py-5"} style={scene}>
        <div className={`mx-auto max-w-sm ${lookClass(w.type, w)}`}>
          {lookParts(w.type, w).title && !headingHidden && (
            <p className={`on-page ${small ? "mb-1.5" : "mb-3"}`}>
              <span style={HEADING_FACE} className={`card-title text-sm font-semibold tracking-[0.2em] ${small ? "block truncate" : "[overflow-wrap:anywhere]"} text-ink-60 section-label`}>
                {nameOf(w)}
              </span>
            </p>
          )}
          <Sample w={w} small={small} surface={surfaceIsLight ? "light" : "dark"} />
        </div>
      </div>
    </div>
  );
}

// Something like what the card shows: words on the page, a grid of cards, or
// one card, with the figure an accent colors where it has one.
function Sample({ w, small, surface }: { w: WidgetInstance; small: boolean; surface: "dark" | "light" }) {
  const one = (words: { lead?: string; figure?: string; title?: string; rest: string }) => <One {...words} small={small} />;
  switch (w.type) {
    case "greeting":
      return (
        <p style={HEADING_FACE} className="type-heading on-page-plain text-3xl font-bold tracking-tight">
          Good evening<span className="gradient-text">!</span>
        </p>
      );
    case "bookmarks":
      return (
        <div className={`glass-card flex flex-col gap-2 ${small ? "px-4 py-2.5" : "px-5 py-4"}`}>
          {([["Recipes", "house"], ["Films to see", "play"]] as const).slice(0, small ? 1 : 2).map(([name, icon]) => (
            <div key={name} className="flex min-w-0 items-center gap-3">
              <SampleIcon name={icon} mode={surface} className="[--glyph:14px] [--tile-radius:0.375rem] [--tile:1.5rem]" />
              <span className="truncate text-sm text-ink-90">{name}</span>
            </div>
          ))}
        </div>
      );
    case "apps":
    case "favorites":
      return (
        <div className="grid grid-cols-2 gap-3">
          {([["Movies", "play"], ["Home", "house"]] as const).map(([name, icon]) => (
            <div key={name} className={`glass-card flex min-w-0 items-center gap-3 px-3 ${small ? "py-2" : "py-3"}`}>
              <SampleIcon name={icon} mode={surface} className="[--glyph:20px] [--tile-radius:0.625rem] [--tile:2.125rem]" />
              <span className="truncate text-sm font-semibold text-ink-90">{name}</span>
            </div>
          ))}
        </div>
      );
    case "clock":
      return one({ figure: w.seconds === false ? "7:45 PM" : "7:45:10 PM", rest: "Friday, the 25th" });
    case "weather":
      return one({ figure: "72°", rest: "Clear until this evening" });
    case "headerCard":
      return one({ figure: w.showClock ? "72° · 7:45 PM" : "72°", rest: "Clear until this evening" });
    case "integration":
      return one({ lead: "Downloads", rest: "3 files, 42 minutes left" });
    case "sky":
      return one({ title: "First quarter moon", rest: "Sunset at 4:32 PM" });
    case "status":
      return one({ title: "Everything is up", rest: "12 services, 99.9% this month" });
    case "attention":
      return one({ title: "Family photos", rest: "Down for 12m" });
    case "notes":
      return one({ title: "Bins go out tonight", rest: "And the spare key is next door" });
    case "todo":
      return one({ title: "Milk and eggs", rest: "Four more to get" });
    case "feed":
      return one({ title: "The library opens late", rest: "Two hours ago" });
    case "countdown":
      return one({ title: "Summer holidays", rest: "In 21 days" });
    case "worldClocks":
      return one({ title: "Tokyo, 2:45 AM", rest: "Tomorrow, the 26th" });
    case "systemStats":
      return one({ title: "Memory 62%", rest: "9.9 of 16 GiB" });
    case "sensors":
      return one({ title: "Front door locked", rest: "Living room 21.3 °C" });
    case "api":
      return one({ title: "Queue 14", rest: "Updated a minute ago" });
    case "embed":
      return one({ title: "A graph of the solar panels", rest: "From its own page" });
    case "mediaAdded":
      return one({ title: "A film of the week", rest: "Added this morning" });
    case "mediaEpisodes":
      return one({ title: "A new episode", rest: "Tonight at nine" });
    case "mediaFilms":
      return one({ title: "A film to come", rest: "Out next Friday" });
    default:
      return one({ title: "Dinner with friends", rest: "Saturday at seven" });
  }
}

function One({ lead, figure, title, rest, small }: { lead?: string; figure?: string; title?: string; rest: string; small: boolean }) {
  return (
    <div className={`glass-card ${small ? "px-4 py-2.5" : "px-5 py-4"}`}>
      {figure && <p className="card-lead text-2xl leading-tight font-semibold tabular-nums">{figure}</p>}
      {lead && <p className="card-lead text-sm font-semibold text-ink-90">{lead}</p>}
      {title && <p className="truncate text-sm font-semibold text-ink-90">{title}</p>}
      <p className="truncate text-sm text-ink-60">{rest}</p>
    </div>
  );
}
