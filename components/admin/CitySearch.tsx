"use client";

import { useEffect, useId, useRef, useState } from "react";
import { keptPlace } from "@/lib/weather";
import { controlClasses } from "./ui";

type Result = {
  id: number;
  name: string;
  admin1?: string;
  country_code?: string;
  latitude: number;
  longitude: number;
  // The place's IANA time zone (#684).
  timezone?: string;
};

function label(r: Result): string {
  return [r.name, r.admin1, r.country_code].filter(Boolean).join(", ");
}


// City search via Open-Meteo's geocoding API, so a weather location can be set
// by name instead of raw coordinates. Used by setup, the admin's default
// location and My account's weather location; `label` names the field as the
// caller's visible label does, and the pick's display name ("City, Region,
// CC") goes to callers that store one, with its time zone.
//
// A combobox (#683): the arrows move through the cities, Enter picks one (the
// first, before any arrow), Escape closes the list, and how many came back is announced. With `zone`
// (#684), a city picked in another time zone than the one set offers its own.
// `savedOnPick`: a pick is saved as it's made (My account), so the box then
// holds nothing a load of the page would lose, unlike a form's (whenFree.ts).
export default function CitySearch({
  label: name,
  onSelect,
  zone,
  savedOnPick = false,
}: {
  label: string;
  onSelect: (latitude: number, longitude: number, label: string, timezone?: string) => void;
  zone?: { current: string; onUse: (timezone: string) => void };
  savedOnPick?: boolean;
}) {
  const id = useId();
  const listId = `${id}-cities`;
  const optionId = (i: number) => `${id}-city-${i}`;
  const [query, setQuery] = useState("");
  // What is searched for: only what's typed, so a pick filling the box
  // doesn't search again and reopen the list (#683).
  const [term, setTerm] = useState("");
  // The last search's answer, kept while the next one runs; and whether the
  // search service couldn't be reached.
  const [found, setFound] = useState<{ term: string; results: Result[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<{ city: string; timezone: string } | null>(null);
  // The box holds a city picked, not what was typed.
  const [isPick, setIsPick] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as { results?: unknown };
        setFound({ term: q, results: Array.isArray(data.results) ? (data.results as Result[]) : [] });
        setFailed(false);
        setActive(-1);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const results = found?.results ?? [];
  const shown = open && results.length > 0;
  // Said under the field when nothing came back; else how many did, for a
  // screen reader alone.
  const message = failed ? "Couldn't reach the city search." : found && results.length === 0 ? `No city matches “${found.term}”.` : null;
  // Enter takes the first of them, as the site's search does, once they're for
  // what's in the box: it did nothing until an arrow was pressed, and said
  // nothing of it.
  const first = shown && found?.term === query.trim() ? results[0] : undefined;
  const status = message ?? (found ? `${results.length} ${results.length === 1 ? "city" : "cities"} found${first ? `. Enter picks ${label(first)}` : ""}` : "");

  function type(value: string) {
    setQuery(value);
    setTerm(value);
    setActive(-1);
    setPicked(null);
    setIsPick(false);
    setOpen(true);
    if (value.trim().length < 2) {
      setFound(null);
      setFailed(false);
    }
  }

  function pick(r: Result) {
    onSelect(r.latitude, r.longitude, keptPlace(label(r)), r.timezone);
    setQuery(label(r));
    setIsPick(true);
    setOpen(false);
    setActive(-1);
    setPicked(r.timezone ? { city: r.name, timezone: r.timezone } : null);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const n = results.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (n === 0) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (!shown || i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n));
    } else if (e.key === "Enter" && shown) {
      // Picks the city, and doesn't send the form it's in.
      const at = active >= 0 && active < n ? results[active] : first;
      if (!at) return;
      e.preventDefault();
      pick(at);
    } else if (e.key === "Escape" && shown) {
      // Closes the list alone, not a dialog around it.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  }

  const suggest = zone && picked && picked.timezone !== zone.current.trim() ? picked : null;

  return (
    <div ref={ref} className="relative flex flex-col gap-1.5">
      <input
        role="combobox"
        aria-label={name}
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        value={query}
        onChange={(e) => type(e.target.value)}
        onFocus={() => results.length > 0 && setOpen(true)}
        onKeyDown={onKeyDown}
        // A search holds a load of the page while it holds what was typed
        // (whenFree.ts); a city picked and saved is nothing to lose.
        data-text-kept={savedOnPick && isPick ? "true" : undefined}
        placeholder="Search a city…"
        className={`${controlClasses} w-full`}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Cities"
        hidden={!shown}
        className="absolute top-full z-20 mt-1 w-full overflow-hidden rounded-lg border border-fg/10 bg-[var(--background)] shadow-lg"
      >
          {results.map((r, i) => (
            <li
              key={r.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              // The input keeps focus: the list is read from it.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(r)}
              className={`marks-chosen block w-full cursor-pointer px-3 py-2 text-left text-sm text-ink-80 transition-colors ${i === active ? "bg-fg/10" : ""}`}
            >
              {label(r)}
            </li>
          ))}
      </ul>
      {/* How many came back, or that none did, said once the search is
          done. */}
      <p role="status" className={message ? "text-xs text-ink-60" : "sr-only"}>
        {status}
      </p>
      {suggest && zone && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-60">
          <span>
            {suggest.city} is in {suggest.timezone}
            {zone.current.trim() ? `, not ${zone.current.trim()}` : ""}.
          </span>
          <button
            type="button"
            onClick={() => zone.onUse(suggest.timezone)}
            className="font-medium text-ink-90 underline underline-offset-2 hover:text-fg"
          >
            Use {suggest.timezone}
          </button>
        </p>
      )}
    </div>
  );
}
