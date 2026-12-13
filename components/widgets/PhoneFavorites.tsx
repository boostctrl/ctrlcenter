"use client";

import Icon from "../Icon";
import { useCustomize } from "../Customize";
import type { AppItem } from "@/lib/schema";

// Favorites on a phone (#642): first on the board, four across as icons,
// with Customize beside the title, which puts a pin on every app (#633).
// There even before anything is pinned, since that is where pinning starts.
export default function PhoneFavorites({ apps, showTitle }: { apps: AppItem[]; showTitle: boolean }) {
  const { locked } = useCustomize();
  return (
    <div className="md:hidden">
      <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
        {showTitle ? <h2 className="text-xs font-bold tracking-[0.16em] text-ink-70 uppercase">Favorites</h2> : <span />}
        <CustomizeToggle />
      </div>
      {apps.length === 0 ? (
        <p className="text-sm text-ink-60">{locked ? "Nothing pinned." : "Nothing pinned yet. Press Customize, then the star on an app."}</p>
      ) : (
        <ul className="grid grid-cols-4 gap-1">
          {apps.map((app) => (
            <li key={app.id}>
              <a href={app.url} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1.5 rounded-xl py-1.5 text-center text-xs font-semibold text-ink-90">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-fg/5 ring-1 ring-fg/10" aria-hidden>
                  <Icon icon={app.icon} name={app.name} size={30} />
                </span>
                <span className="line-clamp-1 w-full break-all">{app.name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Customize, beside the Favorites title: on a phone here, on a larger
// screen in the title's place for an action (#643).
export function CustomizeToggle() {
  const { on, set, locked } = useCustomize();
  if (locked) return null;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => set(!on)}
      // Ink with an accent underline: the accent itself is too pale for
      // text on a light surface.
      className="min-h-11 rounded-lg px-1 text-sm font-semibold tracking-normal text-ink-90 normal-case underline md:min-h-0 decoration-[var(--accent-from)] decoration-2 underline-offset-4"
    >
      Customize
    </button>
  );
}
