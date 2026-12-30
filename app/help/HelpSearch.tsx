"use client";

// The help's search box. A form that works without a script; on the help's
// front page it also narrows the results as it's typed in (#1039), a
// moment after the typing stops. In a topic's side bar it waits for Enter,
// so a reader isn't taken off the page they're on mid-word.
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const SETTLE_MS = 250;

export function HelpSearch({ query = "", compact = false }: { query?: string; compact?: boolean }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const narrow = (typed: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const q = typed.trim();
      router.replace(q ? `/help?q=${encodeURIComponent(q)}` : "/help", { scroll: false });
    }, SETTLE_MS);
  };
  return (
    <form action="/help" method="get" role="search" aria-label="Search help" className="w-full">
      <label
        className={`page-control flex items-center gap-3 rounded-2xl border accent-focus-within border-fg/15 bg-fg/5 px-4 ${compact ? "h-11 md:not-pointer-coarse:h-10" : "h-13"}`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span className="sr-only">Search help</span>
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={100}
          onChange={compact ? undefined : (e) => narrow(e.target.value)}
          placeholder={compact ? "Search help" : "Search help: passkeys, bangs…"}
          className={`h-full min-h-0 min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-ink-50 ${compact ? "text-sm" : "text-[0.95rem]"}`}
        />
      </label>
    </form>
  );
}
