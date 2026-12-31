"use client";

import { useRouter } from "next/navigation";
import { useSiteNavigate } from "./navigate";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import IconTile from "@/components/IconTile";
import { fetchWithReauth } from "@/components/admin/reauth";
import { openApp } from "@/lib/open-apps";
import { useAppsOpen } from "@/components/useAppLink";
import { useCustomize } from "@/components/Customize";
import { useEditMode } from "@/components/EditMode";
import { siteSearch, type SearchGroup, type SearchIndex, type SearchResult } from "@/lib/site-search";
import { LAYOUT_EDITOR } from "@/lib/admin-search";
import type { PaletteAction } from "@/lib/palette";
import { wentSaid } from "@/lib/seerr-place";
import { MAYBE_DONE, TIMED_OUT } from "@/lib/service-errors";
import type { SeerrWent } from "@/lib/services/seerr";
import { Glyph } from "./glyphs";
import type { SiteBarProps } from "./SiteBarClient";
import { CURRENT, GROUP, ITEM } from "./styles";

// A result's icon, or the mark of what kind of thing it is, in the same tile
// (#832), so the names line up whatever the theme makes of its icons.
const TILE = "[--glyph:20px] [--tile-fill:6%] [--tile-line:0%] [--tile-radius:0.5rem] [--tile:1.875rem]";

// How long after an action a second press is still its own.
const AGAIN_MS = 1_000;

// A destructive action asking to be pressed again, named with the
// integration it goes through: "Stop sonarr?" didn't say on which of two
// Unraids, and the line that would has "Press again to confirm" in its
// place (#1138).
const asked = (r: SearchResult) => (r.action?.on ? `${r.label} on ${r.action.on}?` : `${r.label}?`);

// What the search says of an action it ran, or is running (#546).
export type SearchNotice = { tone: "busy" | "ok" | "error"; text: string };

// How long the actions read when the search opens are used before they are
// read again: they are what the integrations hold, which moves.
const ACTIONS_FRESH_MS = 30_000;

// The board whose Customize the search finds (#1392): the one it's on, or on
// another page their home board, at `/`, where there's one for them to open.
// None on a page that is no page (`current` null).
export function searchedBoard({ onBoard, here, boards, current }: Pick<SiteBarProps, "onBoard" | "here" | "boards" | "current">) {
  if (onBoard) return { here, away: false };
  return boards.length > 0 && current !== null ? { here: "/", away: true } : undefined;
}

// The search the site bar (#640) and the phone's bottom bar (#641) share:
// what is typed, the results in groups, the one highlighted, and going to
// one. An admin's runs actions too (#546): read once typing starts, run on
// Enter, and a destructive one only on a second Enter.
// `refocus` brings the field back once an action is done: a "Confirm it's
// you" dialog takes the focus, which closes the results, and with them the
// action's outcome (#656). `done` closes the search once a result is gone
// to; one opened in a new tab leaves this one where it was, the keyboard
// with it, which `done` is told (#794). `board`: the address of the board it's
// on, whose Customize it finds (#1392), or, `away` from one, of their home
// board, where they can open one.
export function useSiteSearchState(site: SearchIndex, done: (r: SearchResult) => void, refocus?: () => void, board?: { here: string; away: boolean }) {
  const router = useRouter();
  const navigate = useSiteNavigate();
  const appsOpen = useAppsOpen();
  const { leaveFor } = useEditMode();
  // Nothing is customized under View as.
  const { canChoose, choose, on: customizing, locked } = useCustomize();
  const { here, away } = board ?? {};
  const index = useMemo(
    () => (here === undefined || locked ? site : { ...site, board: { here, edits: away ? site.admin !== undefined : canChoose, away } }),
    [site, here, away, locked, canChoose]
  );
  const [query, setQueryState] = useState("");
  const [active, setActiveState] = useState(0);
  const [actions, setActions] = useState<PaletteAction[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<SearchNotice | null>(null);
  const readAt = useRef(0);
  // "request <title>" (#546): what Seerr finds for the title, held with the
  // title it was found for, so a list for an older one never shows.
  const [found, setFound] = useState<{ q: string; actions: PaletteAction[] }>({ q: "", actions: [] });
  const asking = index.actions ? (/^request\s+(.{2,})$/i.exec(query.trim())?.[1] ?? "") : "";
  useEffect(() => {
    if (!asking) return;
    const controller = new AbortController();
    // Once typing pauses, so Seerr isn't asked a letter at a time.
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/monitor/palette/request?q=${encodeURIComponent(asking)}`, { signal: controller.signal }).catch(() => null);
      const body = res ? ((await res.json().catch(() => null)) as { actions?: PaletteAction[] } | null) : null;
      if (!controller.signal.aborted && Array.isArray(body?.actions)) setFound({ q: asking, actions: body.actions });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [asking]);
  const everything = useMemo(() => (found.q === asking ? [...found.actions, ...actions] : actions), [found, asking, actions]);
  const groups = useMemo(() => siteSearch(query, index, everything), [query, index, everything]);
  const results = groups.flatMap((g) => g.results);
  // The highlighted row, held inside the list as it changes underneath
  // (#656); the arrows step from this one.
  const current = Math.max(0, Math.min(active, results.length - 1));
  const activeResult = results[current];
  // An action being run: a second Enter or tap meanwhile isn't a second run
  // (#656).
  const running = useRef(false);
  // Nor is one a moment after it: the list has moved up by then, and the next
  // is somebody else's request (#985).
  const ranAt = useRef(0);

  const readActions = useCallback(async () => {
    readAt.current = Date.now();
    const res = await fetch("/api/monitor/palette", { cache: "no-store" }).catch(() => null);
    const body = res?.ok ? ((await res.json().catch(() => null)) as { actions?: PaletteAction[] } | null) : null;
    if (Array.isArray(body?.actions)) setActions(body.actions);
  }, []);
  const wantsActions = Boolean(index.actions) && query.trim() !== "";
  useEffect(() => {
    if (wantsActions && Date.now() - readAt.current > ACTIONS_FRESH_MS) void readActions();
  }, [wantsActions, readActions]);

  // Whether the highlighted result was chosen (the arrows, the pointer)
  // rather than being first: an offered action runs on Enter only then.
  const [chosen, setChosen] = useState(false);
  const suggested = new Set(groups.filter((g) => g.suggested).flatMap((g) => g.results.map((r) => r.id)));

  const setQuery = (q: string) => {
    setQueryState(q);
    setChosen(false);
    setActiveState(0);
    setConfirming(null);
    setNotice(null);
  };
  const setActive = (i: number) => {
    setActiveState(i);
    setChosen(true);
    setConfirming(null);
  };

  async function run(a: PaletteAction) {
    if (running.current) return;
    running.current = true;
    setConfirming(null);
    setNotice({ tone: "busy", text: `${a.label}…` });
    // Its own route (the Monitor's, or the buttons'), with its checks; a
    // destructive one asks the admin to confirm it's them if they haven't
    // lately.
    const res = await fetchWithReauth(a.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(a.request),
    }).catch(() => null);
    if (res?.ok) {
      // A route may say what was done in its own words: a wake packet is
      // sent, and that's all anyone can say of it.
      const body = (await res.json().catch(() => null)) as { said?: string; went?: SeerrWent } | null;
      setNotice({ tone: "ok", text: body?.said ?? `Done: ${a.label}.${wentSaid(body?.went)}` });
      // A title asked for is no longer one to ask for.
      setFound((f) => ({ ...f, actions: f.actions.filter((x) => x.id !== a.id) }));
      void readActions();
    } else {
      const body = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
      const unsure = body?.error === MAYBE_DONE || body?.error === TIMED_OUT;
      setNotice({ tone: "error", text: unsure ? `${a.label}: no answer in time, but it may have been done.` : `${a.label} didn't work${body?.error ? `: ${body.error}` : "."}` });
    }
    running.current = false;
    ranAt.current = Date.now();
    refocus?.();
  }

  // `apart`: in a new tab whatever it is, as Ctrl, Shift or the middle
  // button asks of any link (#1407's try-out: they were ignored here).
  function go(r: SearchResult, apart = false) {
    if (r.action) {
      if (running.current || Date.now() - ranAt.current < AGAIN_MS) return;
      if (r.action.destructive && confirming !== r.id) setConfirming(r.id);
      else void run(r.action);
      return;
    }
    setQuery("");
    done(apart ? { ...r, newTab: true } : r);
    if (r.side && !apart) {
      // Open already, it's its bar they're after.
      if (r.side === "me" && customizing) document.querySelector<HTMLElement>("[data-customize-banner]")?.focus();
      else choose(r.side);
      return;
    }
    if (apart) openApp(r.card ? `${r.href}#${r.card}` : r.href, "new-tab");
    else if (r.newTab) openApp(r.href, appsOpen);
    else if (navigate) {
      if (navigate(r.href, r.card)) router.push(r.href);
    } else {
      // From outside the admin, a setting's card rides in the address,
      // for the admin's frame to land on once it's up.
      leaveFor(() => router.push(r.card ? `${r.href}#${r.card}` : r.href));
    }
  }

  // Arrows move, Enter goes; Escape takes back a confirmation, then clears,
  // and on an empty field leaves.
  function onKey(e: KeyboardEvent<HTMLInputElement>, leave: () => void) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      setActive((current + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (e.key === "Enter") {
      if (activeResult) {
        e.preventDefault();
        // An action the search only offered isn't run by Enter as it
        // stands first: the arrows choose it (#656).
        if (activeResult.action && suggested.has(activeResult.id) && !chosen) return;
        // Held down, it's still the one press.
        if (activeResult.action && e.repeat) return;
        go(activeResult, wantsNewTab(e));
      }
    } else if (e.key === "Escape") {
      if (confirming) setConfirming(null);
      else if (query) setQuery("");
      else leave();
    }
  }

  return { query, setQuery, groups, results, activeResult, setActive, go, onKey, confirming, notice };
}

// Whether a press asks for a new tab, as it does on a link.
const wantsNewTab = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => e.ctrlKey || e.metaKey || e.shiftKey;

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
  confirming = null,
  notice = null,
}: {
  id: string;
  groups: SearchGroup[];
  results: SearchResult[];
  activeResult: SearchResult | undefined;
  setActive: (i: number) => void;
  go: (r: SearchResult, apart?: boolean) => void;
  className: string;
  // The destructive action waiting for a second Enter, and what the last
  // one did (#546).
  confirming?: string | null;
  notice?: SearchNotice | null;
}) {
  // The keyboard stays in the field and the arrows move the active result
  // (aria-activedescendant), so the list brings it into sight itself: one
  // past the bottom was chosen out of view.
  const activeId = activeResult ? optionId(id, activeResult) : null;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);
  return (
    // A result is picked with a press; the field keeps its focus till then.
    // The listbox is what scrolls, not this box around it: it's the
    // field's popup, which a screen reader and axe know is reached from the
    // field (scrollable-region-focusable), where a box around it scrolling
    // reads as content the keyboard can't reach.
    <div onMouseDown={(e) => e.preventDefault()} className={`flex flex-col ${className}`}>
      {/* What an action did (#546), said where the eye is, outside the
          list, which holds results alone. */}
      <p
        role="status"
        className={notice ? `px-3 pt-2 pb-1 text-sm ${notice.tone === "error" ? "text-status-down" : notice.tone === "ok" ? "text-status-up" : "text-ink-70"}` : "sr-only"}
      >
        {notice?.text ?? ""}
      </p>
      <div id={id} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto">
      {groups.length === 0 ? (
        <p className="px-3 py-4 text-sm text-ink-60">Nothing here matches.</p>
      ) : (
        groups.map((g) => (
          // How many matched past those listed (#875), said to a screen
          // reader by the group's name.
          <div key={g.name} role="group" aria-label={g.more ? `${g.name}, ${g.more} more not listed` : g.name}>
            <div className={GROUP} aria-hidden>
              {g.name}
            </div>
            {g.results.map((r) => {
              const on = r === activeResult;
              const asking = confirming === r.id;
              return (
                <div
                  key={r.id}
                  id={optionId(id, r)}
                  role="option"
                  aria-selected={on}
                  onClick={(e) => go(r, wantsNewTab(e))}
                  onAuxClick={(e) => e.button === 1 && go(r, true)}
                  onMouseEnter={() => setActive(results.indexOf(r))}
                  className={`${ITEM} cursor-pointer ${on ? CURRENT : ""}`}
                >
                  {r.kind === "app" || r.kind === "bookmark" || (r.kind === "setting" && r.icon) ? (
                    <IconTile icon={r.icon ?? ""} name={r.label} className={TILE} />
                  ) : (
                    <span className={`icon-tile text-ink-80 ${TILE}`} aria-hidden>
                      <Glyph
                        className="icon-glyph"
                        name={
                          r.side || r.id === `admin:${LAYOUT_EDITOR}`
                            ? "customize"
                            : r.kind === "board"
                              ? "board"
                              : r.kind === "web"
                                ? "search"
                                : r.kind === "action"
                                  ? "action"
                                  : r.kind === "setting"
                                    ? r.channel
                                      ? "bell"
                                      : "admin"
                                    : "link"
                        }
                      />
                    </span>
                  )}
                  {r.kind === "action" ? (
                    // What it's on goes under a name too long to sit beside
                    // (#1138): squeezed there, "Tower · Up 3 days" was a
                    // stray "…", and the question lost its "on Tower?". The
                    // name wraps, as what tells two apart may be its end.
                    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                      <span className={`min-w-0 max-w-full [overflow-wrap:anywhere] ${asking ? "" : "line-clamp-3"}`}>{asking ? asked(r) : r.label}</span>
                      {/* "Press": Enter, or a tap on a phone. */}
                      {asking ? (
                        <span className="text-[0.8125rem] font-semibold text-status-warning">Press again to confirm</span>
                      ) : (
                        r.meta && <span className="min-w-0 max-w-full truncate text-[0.8125rem] text-ink-55">{r.meta}</span>
                      )}
                    </span>
                  ) : r.why ? (
                    // Why it was found, when its name doesn't say (#875).
                    <span className="min-w-0 py-1.5">
                      <span className="block truncate">{r.label}</span>
                      <span className="line-clamp-2 text-[0.8125rem] text-ink-55">{r.why}</span>
                    </span>
                  ) : (
                    <span className="min-w-0 truncate">{r.label}</span>
                  )}
                  {/* The details give way before the name does. */}
                  {r.kind !== "action" && r.meta && (
                    <span className="ml-auto min-w-0 shrink-[3] truncate pl-3 text-[0.8125rem] text-ink-55">{r.meta}</span>
                  )}
                </div>
              );
            })}
            {g.more ? (
              <p aria-hidden className="px-3 pt-0.5 pb-1.5 text-[0.8125rem] text-ink-55">
                {g.more} more. Type more to narrow it down.
              </p>
            ) : null}
          </div>
        ))
      )}
      </div>
    </div>
  );
}
