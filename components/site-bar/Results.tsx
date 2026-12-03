"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type KeyboardEvent } from "react";
import Icon from "@/components/Icon";
import { siteSearch, type SearchGroup, type SearchIndex, type SearchResult } from "@/lib/site-search";
import { Glyph } from "./glyphs";
import { CURRENT, GROUP, ITEM, ITEM_ICON } from "./styles";

// The search the site bar (#640) and the phone's bottom bar (#641) share:
// what is typed, the results in groups, the one highlighted, and going to
// one.
export function useSiteSearchState(index: SearchIndex, done: () => void) {
  const router = useRouter();
  const [query, setQueryState] = useState("");
  const [active, setActive] = useState(0);
  const groups = useMemo(() => siteSearch(query, index), [query, index]);
  const results = groups.flatMap((g) => g.results);
  const activeResult = results[Math.min(active, results.length - 1)];

  const setQuery = (q: string) => {
    setQueryState(q);
    setActive(0);
  };

  function go(r: SearchResult) {
    setQuery("");
    done();
    if (r.newTab) window.open(r.href, "_blank", "noopener,noreferrer");
    else router.push(r.href);
  }

  // Arrows move, Enter goes; Escape clears, and on an empty field leaves.
  function onKey(e: KeyboardEvent<HTMLInputElement>, leave: () => void) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (e.key === "Enter") {
      if (activeResult) {
        e.preventDefault();
        go(activeResult);
      }
    } else if (e.key === "Escape") {
      if (query) setQuery("");
      else leave();
    }
  }

  return { query, setQuery, groups, results, activeResult, setActive, go, onKey };
}

export const optionId = (listId: string, r: SearchResult) => `${listId}-${r.id}`;

// The results, in their groups, as a listbox the field controls.
export function ResultsList({
  id,
  groups,
  results,
  activeResult,
  setActive,
  go,
  className,
}: {
  id: string;
  groups: SearchGroup[];
  results: SearchResult[];
  activeResult: SearchResult | undefined;
  setActive: (i: number) => void;
  go: (r: SearchResult) => void;
  className: string;
}) {
  return (
    <div
      id={id}
      role="listbox"
      aria-label="Results"
      // A result is picked with a press; the field keeps its focus till then.
      onMouseDown={(e) => e.preventDefault()}
      className={className}
    >
      {groups.length === 0 ? (
        <p className="px-3 py-4 text-sm text-ink-60">Nothing here matches.</p>
      ) : (
        groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className={GROUP} aria-hidden>
              {g.name}
            </div>
            {g.results.map((r) => {
              const on = r === activeResult;
              return (
                <div
                  key={r.id}
                  id={optionId(id, r)}
                  role="option"
                  aria-selected={on}
                  onClick={() => go(r)}
                  onMouseEnter={() => setActive(results.indexOf(r))}
                  className={`${ITEM} cursor-pointer ${on ? CURRENT : ""}`}
                >
                  <span className={ITEM_ICON} aria-hidden>
                    {r.kind === "app" || r.kind === "bookmark" ? (
                      <Icon icon={r.icon ?? ""} name={r.label} size={20} />
                    ) : (
                      <Glyph name={r.kind === "board" ? "board" : r.kind === "web" ? "search" : "link"} />
                    )}
                  </span>
                  <span className="min-w-0 truncate">{r.label}</span>
                  {r.meta && <span className="ml-auto shrink-0 pl-3 text-[0.8125rem] text-ink-55">{r.meta}</span>}
                </div>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}
