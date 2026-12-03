"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { shortDate, timeString } from "@/lib/datetime";
import {
  fetchWeather,
  unitSymbol,
  weatherCodeToIcon,
  type CurrentWeather,
} from "@/lib/weather";

// Header widget: live date + clock in the visitor's effective time zone, plus
// the weather when enabled (server-rendered default, re-fetched client-side
// when the visitor's location/units differ).
export default function TimeWeather({
  initialDate,
  weatherEnabled,
  showClock = true,
  initial,
}: {
  initialDate: string;
  weatherEnabled: boolean;
  showClock?: boolean;
  initial: CurrentWeather | null;
}) {
  const { timezone, location, units } = useLocalePrefs();
  const [now, setNow] = useState<Date | null>(null);
  const [fetched, setFetched] = useState<CurrentWeather | null>(null);

  useEffect(() => {
    if (!showClock) return; // no clock to tick when it's hidden
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000);
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [showClock]);

  // Always refetch live on mount (and every 10 min, while the tab is visible)
  // for the effective location/units, rather than relying on the server-cached
  // SSR seed. This keeps the widget current and in sync with the /weather page,
  // which refetches the same way — the two no longer drift apart on
  // independent 30-min cache windows.
  const loadWeather = useCallback(
    async (signal: AbortSignal) => {
      const w = await fetchWeather(location.latitude, location.longitude, units, signal);
      if (w && !signal.aborted) setFetched(w);
    },
    [location.latitude, location.longitude, units]
  );
  usePolling(loadWeather, 10 * 60 * 1000, { enabled: weatherEnabled });

  const weather = fetched ?? initial;
  const time = now ? timeString(now, timezone) : " ";
  const date = now ? shortDate(now, timezone) : initialDate;
  const showWeather = weatherEnabled && weather;
  // The weather's place, whole, as it was picked ("Chicago, Illinois, US").
  const place = showWeather ? (location.label?.trim() ?? "") : "";
  // With only one of the two blocks present (weather or clock toggled off, or
  // the weather still loading), the two-ended row layout would leave the lone
  // block hugging the left edge with dead space beside it (#105) — center it
  // instead so the single-element card looks deliberate.
  const paired = Boolean(showWeather && showClock);

  const inner = (
    <>
      {/* The place heads the card, over both halves: centered above the
          divider, which hangs from it (#642). It spans the whole row and is
          cut short only past that, so no name can push the figures apart. */}
      {place && (
        <p
          className="flex max-w-full min-w-0 items-center gap-1 text-xs leading-4 tracking-wide text-ink-50 @min-[16rem]:col-span-full @min-[16rem]:justify-self-center"
          title={location.label}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden>
            <path d="M12 21.5s7-6 7-11.5a7 7 0 1 0-14 0c0 5.5 7 11.5 7 11.5zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />
          </svg>
          <span className="min-w-0 truncate">{place}</span>
        </p>
      )}
      {showWeather && (
        <>
          <div className="flex items-center gap-2 @min-[20rem]:gap-3">
            <span className="wx-icon text-xl @min-[19rem]:text-2xl @min-[20rem]:text-3xl @min-[22rem]:text-4xl" aria-hidden>
              {weatherCodeToIcon(weather.code, weather.isDay)}
            </span>
            <div>
              <p className="text-base leading-tight font-semibold @min-[19rem]:text-lg @min-[20rem]:text-xl @min-[22rem]:text-2xl">
                {Math.round(weather.temperature)}
                {unitSymbol(units)}
              </p>
              <p className="text-xs text-ink-50">
                {Math.round(weather.humidity)}% humidity
              </p>
            </div>
          </div>
          {/* Under a place, the divider runs up to just below it, fading out
              at its foot: a plumb line from the pin. */}
          {showClock && (
            <div
              className={`hidden w-px @min-[16rem]:block ${
                place ? "-mt-[9px] self-stretch bg-linear-to-b from-fg/10 from-65% to-transparent" : "h-10 bg-fg/10"
              }`}
            />
          )}
        </>
      )}
      {showClock && (
        <div className={paired ? "text-right" : "text-right @min-[16rem]:text-center"}>
          <p
            className="text-base leading-tight font-semibold tabular-nums @min-[19rem]:text-lg @min-[20rem]:text-xl @min-[22rem]:text-2xl"
            suppressHydrationWarning
          >
            {time}
          </p>
          <p
            className="text-xs tracking-wide text-ink-50"
            suppressHydrationWarning
          >
            {date}
          </p>
        </div>
      )}
    </>
  );

  // The card chrome (glass surface) lives in the parent so an optional status
  // row can share the same card; this just renders the time/weather row with
  // its own padding. The parent card is a `@container`, so the row keys off the
  // card's own width: weather and clock sit either side of a divider at the
  // card's exact middle when it's wide enough, in equal halves so a place
  // above is centered over it, and stack vertically (divider hidden) when it
  // isn't — narrow cells stack instead of clipping. Side by side from 16rem,
  // where even a 320px phone's card is, since stacking left a lone column and
  // an empty half (#642): below 22rem the figures step down with the card, a
  // size smaller from 20rem (375 to 390px phones), two from 19rem (360px) and
  // three from 16rem (320px), the padding and gaps tighter with them, so
  // 100°F beside 12:55:13 PM still fits on one line; from 22rem they're full
  // size (#453: the stock span-8 card is 379px wide on a 1280px viewport,
  // a 13-inch laptop at 250% scaling), and a step roomier again from 24rem.
  // A half never shrinks below its content, so should the widest content
  // (100°F, 100% humidity, 12:55:13 PM) or a wider font outgrow it, the
  // divider gives way off center rather than clip. The place sits 11px under
  // the card's edge and 13px over the figures, nearer them than the edge so
  // it reads as theirs. Stacked, on a card under 16rem, everything sits at the
  // right edge, the status line below too (StatusSummary), at the 16rem
  // sizes: the smallest the figures get is where they start, and each step
  // grows them. When weather is on, the row links to the full forecast.
  const row = `flex flex-col items-end gap-3 px-4 ${place ? "pt-[11px] pb-4" : "py-4"} @min-[16rem]:grid @min-[16rem]:items-center @min-[16rem]:gap-x-2 ${
    place ? "@min-[16rem]:gap-y-[13px]" : ""
  } @min-[16rem]:px-3 @min-[19rem]:gap-x-2.5 @min-[19rem]:px-4 @min-[20rem]:gap-x-3 @min-[22rem]:gap-x-4 @min-[22rem]:px-5 @sm:gap-x-5 @sm:px-6 ${
    paired ? "@min-[16rem]:grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)]" : "@min-[16rem]:justify-items-center"
  }`;
  return weatherEnabled ? (
    <Link
      href="/weather"
      title="View forecast"
      className={`${row} transition-colors hover:bg-fg/[0.03]`}
    >
      {inner}
    </Link>
  ) : (
    <div className={row}>{inner}</div>
  );
}
