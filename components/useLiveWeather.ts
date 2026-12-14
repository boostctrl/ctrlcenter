"use client";

import { useCallback, useMemo, useState } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { fetchForecast, fetchWeather, temperatureIn, type CurrentWeather, type Units } from "@/lib/weather";
import type { AmbientForecast } from "@/lib/ambient";

// A reading with the units it was read in: the server's is in the site's,
// and one fetched here in the viewer's as they were then. Shown in the
// viewer's units now, whatever it was read in, so a figure never wears the
// other system's sign (#1030: "54°C" showed for a moment, °F's figure with
// the account's unit).
type Reading<T> = { value: T; units: Units };

const currentIn = (w: CurrentWeather, from: Units, to: Units): CurrentWeather =>
  from === to ? w : { ...w, temperature: temperatureIn(w.temperature, from, to) };
const forecastIn = (f: AmbientForecast, from: Units, to: Units): AmbientForecast =>
  from === to
    ? f
    : {
        current: currentIn(f.current, from, to),
        daily: f.daily.map((d) => ({ ...d, max: temperatureIn(d.max, from, to), min: temperatureIn(d.min, from, to) })),
      };

// The current weather for the visitor's effective location and units: the
// server's reading first, then fetched live on mount and every ten minutes
// while the tab is visible, rather than relying on the server-cached seed.
// This keeps the header card current and in step with the /weather page,
// which refetches the same way.
export function useLiveWeather(initial: CurrentWeather | null, enabled: boolean) {
  const { location, units, siteUnits } = useLocalePrefs();
  const [fetched, setFetched] = useState<Reading<CurrentWeather> | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const w = await fetchWeather(location.latitude, location.longitude, units, signal);
      if (w && !signal.aborted) setFetched({ value: w, units });
    },
    [location.latitude, location.longitude, units]
  );
  usePolling(load, 10 * 60 * 1000, { enabled });
  const value = fetched ? fetched.value : initial;
  const from = fetched ? fetched.units : siteUnits;
  const weather = useMemo(() => (value ? currentIn(value, from, units) : null), [value, from, units]);
  return { weather, location, units };
}

// The same for the kiosk's ambient view (#847), which shows the week's
// forecast under the reading: the forecast the /weather page fetches, for
// the visitor's own place and units, kept as current as it is there.
export function useLiveForecast(initial: AmbientForecast | null, enabled: boolean) {
  const { location, units, siteUnits } = useLocalePrefs();
  const [fetched, setFetched] = useState<Reading<AmbientForecast> | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const f = await fetchForecast(location.latitude, location.longitude, units, signal);
      if (f && !signal.aborted) setFetched({ value: { current: f.current, daily: f.daily }, units });
    },
    [location.latitude, location.longitude, units]
  );
  usePolling(load, 10 * 60 * 1000, { enabled });
  const value = fetched ? fetched.value : initial;
  const from = fetched ? fetched.units : siteUnits;
  const forecast = useMemo(() => (value ? forecastIn(value, from, units) : null), [value, from, units]);
  return { forecast, location, units };
}
