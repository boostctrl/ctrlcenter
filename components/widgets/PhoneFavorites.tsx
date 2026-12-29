"use client";

import IconTile from "../IconTile";
import { useCustomize } from "../Customize";
import { useEditMode } from "../EditMode";
import { useInSection } from "../SectionTitle";
import { useAppLink } from "../useAppLink";
import { nameLines } from "@/lib/name-lines";
import type { PublicApp } from "@/lib/widgets/public";

// Favorites on a phone (#642): first on the board, four across as icons,
// with Customize beside the title, which puts a pin on every app (#633).
// There even before anything is pinned, since that is where pinning starts.
export default function PhoneFavorites({ apps, showTitle }: { apps: PublicApp[]; showTitle: boolean }) {
  const { on, locked } = useCustomize();
  const Heading = useInSection() ? "h3" : "h2";
  const link = useAppLink();
  return (
    <div className="phone-favorites off-phone:hidden">
      <div className="on-page mb-1 flex min-h-11 items-center justify-between gap-3">
        {showTitle ? <Heading className="card-title text-sm font-semibold tracking-[0.2em] text-ink-60 section-label">Favorites</Heading> : <span />}
        <CustomizeToggle />
      </div>
      {apps.length === 0 ? (
        <p className="on-page text-sm text-ink-60">{/* In a read-only View as, as long as what they read (#1206). */}
          No favorites pinned. {locked ? "They're asked to press Customize, then the star on an app." : on ? "Press the star on an app." : "Press Customize, then the star on an app."}</p>
      ) : (
        <ul className="grid grid-cols-4 gap-1">
          {apps.map((app) => (
            <li key={app.id}>
              <a href={app.url} {...link} className="flex flex-col items-center gap-1.5 rounded-xl py-1.5 text-center text-xs font-semibold text-ink-90">
                {/* No wider than its column on the narrowest phone. */}
                <IconTile icon={app.icon} name={app.name} className="[--glyph:30px] [--tile-max:21vw] [--tile-radius:1rem] [--tile:calc(var(--spacing)*14)]" />
                {/* "Home Assist…" on one line (#1102). */}
                <span className={`on-page-plain w-full ${nameLines(app.name)}`}>{app.name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Customize, beside the Favorites title: on a phone here, on a larger
// screen in the title's place for an action (#643). Not in the layout editor,
// where the card is a picture and it did nothing (#1392).
export function CustomizeToggle() {
  const { on, set, locked } = useCustomize();
  const { editing } = useEditMode();
  if (locked || editing) return null;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => set(!on)}
      // Ink with an accent underline: the accent itself is too pale for
      // text on a light surface.
      className="min-h-11 rounded-lg px-1 text-sm font-semibold tracking-normal text-ink-90 normal-case underline off-phone:min-h-0 decoration-[var(--accent-from)] decoration-2 underline-offset-4"
    >
      Customize
    </button>
  );
}
