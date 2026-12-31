"use client";

import { Reason } from "../AppFigures";
import IconTile from "../IconTile";
import { useCustomize } from "../Customize";
import { useFavorites } from "../PrefsProvider";
import { PinStar } from "../PinStar";
import { useEditMode } from "../EditMode";
import { useInSection } from "../SectionTitle";
import { pressAway } from "../handFocus";
import { StatusLink } from "../StateWord";
import { TileMark } from "../StatusProvider";
import { useAppLink } from "../useAppLink";
import { useAppState } from "../useAppState";
import { nameLines } from "@/lib/name-lines";
import type { AppFiguresRead } from "@/lib/widgets/app-figures";
import type { PublicApp } from "@/lib/widgets/public";

// Favorites on a phone (#642): first on the board, four across as icons,
// with Customize beside the title, which puts a pin on every app (#633).
// There even before anything is pinned, since that is where pinning starts.
export default function PhoneFavorites({ apps, services = {}, showTitle }: { apps: PublicApp[]; services?: Readonly<Record<string, AppFiguresRead>>; showTitle: boolean }) {
  const { on, locked } = useCustomize();
  const { toggleFavorite } = useFavorites();
  const Heading = useInSection() ? "h3" : "h2";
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
            <li key={app.id} className="relative">
              <Favorite app={app} service={services[app.id]} />
              {/* Unpinned where it is (#1392), as on a larger screen: its
                  app may be on another board, or in a folded group. */}
              {on && (
                <button
                  type="button"
                  onClick={(e) => {
                    const section = e.currentTarget.closest(".phone-favorites");
                    pressAway(e.currentTarget, 'button[aria-label^="Unpin "]', () => toggleFavorite(app.id), () => section?.querySelector<HTMLElement>("button"));
                  }}
                  aria-pressed
                  aria-label={`Unpin ${app.name}`}
                  title="Unpin"
                  className="absolute top-0 right-0 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-fg/25 bg-[var(--background)] shadow-sm before:absolute before:-inset-2.5"
                  style={{ color: "var(--accent-from)" }}
                >
                  <PinStar size={14} filled />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One of them: its icon with how it is at its corner, its name, and under it
// what's wrong, in the words its card has on a larger screen (#1486: an app
// that was down looked like any other). Down leads to its status page, as on
// the card (#1535).
function Favorite({ app, service }: { app: PublicApp; service?: AppFiguresRead }) {
  const link = useAppLink();
  const { mark, says, theirs } = useAppState(app.id, service);
  const ring = mark?.style === "ring";
  const down = mark?.state === "down" ? says : null;
  return (
    <>
      <a href={app.url} {...link} className="flex flex-col items-center gap-1.5 rounded-xl pt-1.5 text-center text-xs font-semibold text-ink-90">
        <span className="relative" aria-hidden>
          {/* No wider than its column on the narrowest phone. */}
          <IconTile
            icon={app.icon}
            name={app.name}
            className={`[--glyph:30px] [--tile-max:21vw] [--tile-radius:1rem] [--tile:calc(var(--spacing)*14)] ${ring ? `state-ring state-is-${mark.state}` : ""}`}
          />
          {/* An icon has no edge for the other styles' (rowStyle): they have the
              dot. */}
          {mark && !ring && <TileMark mark={{ ...mark, style: "dot" }} />}
        </span>
        <span className="w-full">
          {/* "Home Assist…" on one line (#1102). */}
          <span className={`on-page-plain w-full ${nameLines(app.name)}`}>{app.name}</span>{" "}
          {/* A line of its room is kept, so nothing under it moves as a check
              says an app is down. */}
          {!down && <span className="on-page line-clamp-4 min-h-3.5 text-[11px] leading-3.5 font-normal text-ink-70">{says && <Reason says={says} />}</span>}
          {/* The check's own words, after the state's. */}
          {mark && !theirs && <span className="sr-only">{says ? `${down ?? ""}, ${mark.label}` : mark.label}</span>}
        </span>
      </a>
      {down && (
        <StatusLink of={app} className="on-page relative mx-auto block w-fit text-[11px] leading-3.5 font-semibold text-status-down underline decoration-current/40 underline-offset-2">
          {down}
        </StatusLink>
      )}
    </>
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
