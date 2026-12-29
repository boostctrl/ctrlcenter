"use client";

import { useCallback, useMemo, useState } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import {
  cardForecast,
  cardForecastIn,
  fetchForecast,
  fetchWeather,
  temperatureIn,
  type CardForecast,
  type CurrentWeather,
  type Forecast,
  type Units,
} from "@/lib/weather";
import type { AmbientForecast } from "@/lib/ambient";

// A reading with the units it was read in: the server's is in the site's,
// and one fetched here in the viewer's as they were then. Shown in the
// viewer's units now, whatever it was read in, so a figure never wears the
// other system's sign (#1030: "54°C" showed for a moment, °F's figure with
// the account's unit). And where it was read for, and when.
type Reading<T> = { value: T; units: Units; of: string; at: number };
// How long a reading made here stands as the weather now while newer ones
// fail. The server's is then the better one, which a board draws again every
// minute, but only for the site's place.
const KEEP_MS = 60 * 60 * 1000;
type Read<T> = (latitude: number, longitude: number, units: Units, signal: AbortSignal) => Promise<T | null>;
type Convert<T> = (value: T, from: Units, to: Units) => T;

// A reading for the visitor's effective location and units: the server's
// first, then fetched live on mount and every ten minutes while the tab is
// visible, rather than relying on the server-cached seed. This keeps a card
// current and in step with the /weather page, which refetches the same way.
// `read` and `convert` are each one function, not made anew at each render.
// `ahead`: it holds hours to come, which outlast its weather now.
function useLive<T>(initial: T | null, enabled: boolean, read: Read<T>, convert: Convert<T>, ahead = false) {
  const { location, units, siteUnits } = useLocalePrefs();
  const ownPlace = location.isDefault === false;
  const here = `${location.latitude},${location.longitude}`;
  const [fetched, setFetched] = useState<Reading<T> | null>(null);
  // The place the last read got nothing for, if it did.
  const [failedOf, setFailedOf] = useState<string | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const value = await read(location.latitude, location.longitude, units, signal);
      if (signal.aborted) return;
      setFailedOf(value ? null : here);
      if (value) setFetched({ value, units, of: here, at: Date.now() });
      else if (!(ahead && ownPlace)) setFetched((f) => (f && Date.now() - f.at > KEEP_MS ? null : f));
    },
    [read, here, ahead, ownPlace, location.latitude, location.longitude, units]
  );
  const failed = failedOf === here;
  const own = fetched?.of === here ? fetched : null;
  // The server's is for the site's place, never shown under the name of the
  // visitor's own. Until theirs comes it's `waiting`: what to keep room for,
  // unseen, so the board doesn't move when it does.
  const value = own ? own.value : ownPlace ? null : initial;
  const waiting = !value && !failed ? initial : null;
  const from = own ? own.units : siteUnits;
  // Every ten minutes, or every one while there's nothing to show.
  usePolling(load, (failed && !value ? 1 : 10) * 60 * 1000, { enabled });
  const shown = useMemo(() => (value ? convert(value, from, units) : null), [value, convert, from, units]);
  return { shown, from, waiting, failed, location, units };
}

const currentIn: Convert<CurrentWeather> = (w, from, to) =>
  from === to ? w : { ...w, temperature: temperatureIn(w.temperature, from, to) };
const ambientIn: Convert<AmbientForecast> = (f, from, to) =>
  from === to
    ? f
    : {
        current: currentIn(f.current, from, to),
        daily: f.daily.map((d) => ({ ...d, max: temperatureIn(d.max, from, to), min: temperatureIn(d.min, from, to) })),
      };
// The forecast, asked for once between the cards that show one place: a
// board with several asked for each, every ten minutes (#1252). An answer is
// shared for half a minute, or until everyone waiting for it has gone, and a
// failure with nobody but those who waited.
const SHARED_MS = 30_000;
type Asked = { at: number; answer: Promise<Forecast | null>; waiting: Set<AbortSignal>; stop: AbortController };
const asked = new Map<string, Asked>();
const readForecast: Read<Forecast> = (latitude, longitude, units, signal) => {
  const key = `${latitude},${longitude},${units}`;
  let one = asked.get(key);
  if (!one || one.stop.signal.aborted || Date.now() - one.at > SHARED_MS) {
    const stop = new AbortController();
    const made: Asked = { at: Date.now(), answer: fetchForecast(latitude, longitude, units, stop.signal), waiting: new Set(), stop };
    asked.set(key, made);
    void made.answer.then((f) => {
      if (!f && asked.get(key) === made) asked.delete(key);
    });
    one = made;
  }
  const { waiting, stop, answer } = one;
  waiting.add(signal);
  signal.addEventListener("abort", () => waiting.delete(signal) && waiting.size === 0 && stop.abort(), { once: true });
  return answer;
};
const readAmbient: Read<AmbientForecast> = async (...at) => {
  const f = await readForecast(...at);
  return f && { current: f.current, daily: f.daily };
};
const readCard: Read<CardForecast> = async (...at) => {
  const f = await readForecast(...at);
  return f && cardForecast(f);
};

// The current weather, for the header card.
export function useLiveWeather(initial: CurrentWeather | null, enabled: boolean) {
  const { shown: weather, waiting, location, units } = useLive(initial, enabled, fetchWeather, currentIn);
  return { weather, waiting, location, units };
}

// The same for the kiosk's ambient view (#847), which shows the week's
// forecast under the reading: the forecast the /weather page fetches, for
// the visitor's own place and units, kept as current as it is there.
export function useLiveForecast(initial: AmbientForecast | null, enabled: boolean) {
  const { shown: forecast, location, units } = useLive(initial, enabled, readAmbient, ambientIn);
  return { forecast, location, units };
}

// The whole forecast, for the /weather page: as it was read, with the units
// it's in, since the wind and the rain have theirs too.
const asRead: Convert<Forecast> = (f) => f;
export function usePageForecast(initial: Forecast | null) {
  const { shown: forecast, from: readIn, failed, location } = useLive(initial, true, readForecast, asRead, true);
  return { forecast, readIn, failed, location };
}

// And for a weather card (#1226), which has the hours too.
export function useCardForecast(initial: CardForecast | null) {
  const { shown: forecast, waiting, failed, location, units } = useLive(initial, true, readCard, cardForecastIn, true);
  return { forecast, waiting, failed, location, units };
}
