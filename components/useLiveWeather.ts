"use client";

import { useCallback, useState } from "react";
import { useLocalePrefs } from "./PrefsProvider";
import { usePolling } from "./usePolling";
import { fetchForecast, fetchWeather, type CurrentWeather } from "@/lib/weather";
import type { AmbientForecast } from "@/lib/ambient";

// The current weather for the visitor's effective location and units: the
// server's reading first, then fetched live on mount and every ten minutes
// while the tab is visible, rather than relying on the server-cached seed.
// This keeps the header card current and in step with the /weather page,
// which refetches the same way.
export function useLiveWeather(initial: CurrentWeather | null, enabled: boolean) {
  const { location, units } = useLocalePrefs();
  const [fetched, setFetched] = useState<CurrentWeather | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const w = await fetchWeather(location.latitude, location.longitude, units, signal);
      if (w && !signal.aborted) setFetched(w);
    },
    [location.latitude, location.longitude, units]
  );
  usePolling(load, 10 * 60 * 1000, { enabled });
  return { weather: fetched ?? initial, location, units };
}

// The same for the kiosk's ambient view (#847), which shows the week's
// forecast under the reading: the forecast the /weather page fetches, for
// the visitor's own place and units, kept as current as it is there.
export function useLiveForecast(initial: AmbientForecast | null, enabled: boolean) {
  const { location, units } = useLocalePrefs();
  const [fetched, setFetched] = useState<AmbientForecast | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const f = await fetchForecast(location.latitude, location.longitude, units, signal);
      if (f && !signal.aborted) setFetched({ current: f.current, daily: f.daily });
    },
    [location.latitude, location.longitude, units]
  );
  usePolling(load, 10 * 60 * 1000, { enabled });
  return { forecast: fetched ?? initial, location, units };
}
