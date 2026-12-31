"use client";

import IconTile from "./IconTile";
import AppFigures from "./AppFigures";
import { PinStar } from "./PinStar";
import { StatusLink } from "./StateWord";
import { TileMark } from "./StatusProvider";
import { useAppState } from "./useAppState";
import { stateCard } from "@/lib/status-style";
import { useFavorites, useMyDashboard } from "./PrefsProvider";
import { useCustomize } from "./Customize";
import { pressAway } from "./handFocus";
import { useAppLink } from "./useAppLink";
import { nameLines } from "@/lib/name-lines";
import type { PublicApp } from "@/lib/widgets/public";
import type { AppFiguresRead } from "@/lib/widgets/app-figures";

// `top` marks the search's top match — the card Enter opens — with the same
// ring keyboard focus uses (#274). `hideable` gives it Customize's hide badge
// (#643): an apps group's cards; the favorites' have their star for that.
// `service` is what its integration says (#1231), for its mark and a row of
// figures; `figures` false leaves the row out.
export default function AppCard({
  app,
  top = false,
  hideable = false,
  service: read,
  figures = true,
}: {
  app: PublicApp;
  top?: boolean;
  hideable?: boolean;
  service?: AppFiguresRead;
  figures?: boolean;
}) {
  const { favorites, toggleFavorite } = useFavorites();
  const { on: customizing, locked } = useCustomize();
  const { canHide, hiddenApps, hideApp, showApp } = useMyDashboard();
  const link = useAppLink();
  const favorited = favorites.includes(app.id);
  // Only Customize shows a hidden app (#643), faded, to show it again. Not
  // the editor, whose board is everyone's: faded there, it read as hidden for
  // them too (#1392).
  const hidden = hideable && customizing && hiddenApps.has(app.id);
  // How the site shows its status (#833).
  const { service, mark, says, theirs } = useAppState(app.id, read);
  const row = figures && service && (service.note !== undefined || service.figures.length > 0) ? service : null;
  // Its second line says so in place of what the app is (#1486): "Old NAS ·
  // Backups" beside a small red ring read as well as any. Not what the row of
  // figures says already, nor the word the other styles have on its edge.
  const why = (theirs ? !row : mark?.style === "dot") ? says : null;

  return (
    // The whole card is clickable via a "stretched link" (the name's <a> with an
    // ::after overlay), so the star button can be a real, separately-clickable
    // button without nesting interactive content inside an anchor.
    <div
      // A compact tile on a phone, two across (#642): the icon, the name,
      // what it's for and the status dot.
      // With figures the name and icon are the first line of it and they're the
      // second, at its foot, level with those of the cards beside it (#1231).
      className={`glass-card group relative flex ${row ? "flex-wrap content-between gap-y-3 on-phone:gap-y-2" : ""} [--app-icon:calc(var(--tile)*var(--icon-scale,1))] [--app-text:calc(var(--app-icon)+var(--spacing)*4)] on-phone:[--app-text:calc(var(--app-icon)+var(--spacing)*2.5)] [--tile:2.75rem] on-phone:[--tile:2rem] on-phone:[--state-bar-at:0.25rem] on-phone:[--state-bar-width:0.1875rem] items-center gap-4 px-5 py-4 on-phone:min-h-14 on-phone:gap-2.5 on-phone:px-3 on-phone:py-2 ${
        top ? "outline-2 outline-offset-2 outline-[color:var(--scene-from)]" : ""
      } ${hidden ? "border-dashed" : ""} ${mark ? stateCard(mark.style, mark.state) : ""}`}
      data-hidden={hidden || undefined}
      // What its status says under a pointer, from anywhere on the tile: the
      // name's link lies over all of it, the dot too (#1400).
      title={mark?.title}
    >
      {/* Customize's corner badge for a member (#643): − hides the app from
          their dashboard, + on a hidden one shows it again. Small on the
          corner so a phone's compact tile keeps its name, with a 44px
          reach around it. */}
      {customizing && canHide && hideable && (
        <button
          type="button"
          onClick={() => (hidden ? showApp(app.id) : hideApp(app.id))}
          aria-label={hidden ? `Show ${app.name}` : `Hide ${app.name}`}
          title={hidden ? "Show it again" : "Hide it, just for you"}
          className="absolute -top-2 -left-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-fg/25 bg-[var(--background)] text-ink-80 shadow-sm before:absolute before:-inset-2.5 hover:text-fg"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
            <path d={hidden ? "M12 5v14M5 12h14" : "M5 12h14"} />
          </svg>
        </button>
      )}
      <IconTile
        icon={app.icon}
        name={app.name}
        className={`[--glyph:26px] [--tile-radius:0.75rem] on-phone:[--tile-radius:0.5rem] ${mark?.style === "ring" ? `state-ring state-is-${mark.state}` : ""} ${hidden ? "opacity-40" : ""}`}
      />
      <div className={`app-name min-w-0 flex-1 ${hidden ? "opacity-50" : ""}`}>
        {/* Two lines before ellipsizing: the column ladder keeps tiles wide
            enough for most names, and wrapping absorbs the rest, so a name
            like "Password Manager" never shows as "Passw…" (#145). */}
        {/* Focus rings the whole card (via the stretched ::after), not just
            the name. P pins or unpins the focused card: the pin button is out
            of the Tab order so each card costs one stop, not two (#274),
            except in Customize (#707). */}
        <a
          href={app.url}
          {...link}
          aria-keyshortcuts="P"
          onKeyDown={(e) => {
            if ((e.key === "p" || e.key === "P") && !locked && !hidden && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              pressAway(e.currentTarget, 'a[aria-keyshortcuts="P"]', () => toggleFavorite(app.id));
            }
          }}
          className={`${nameLines(app.name)} font-semibold text-ink-90 outline-none on-phone:text-sm after:absolute after:inset-0 after:rounded-[var(--surface-radius)] group-hover:text-fg focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[color:var(--scene-from)]`}
        >
          {app.name}
        </a>
        {/* On a phone too, smaller and on one line (#819: "Photos" was
            left off a phone's tile, and Immich was found only by searching). */}
        {why && mark?.state === "down" ? (
          <p className="text-sm on-phone:text-xs">
            <StatusLink of={app} className="relative text-status-down underline decoration-current/40 underline-offset-2">
              {why}
            </StatusLink>
          </p>
        ) : (
          (why || app.subtitle) && <p className="truncate text-sm text-ink-55 type-wrap on-phone:text-xs">{why ?? app.subtitle}</p>
        )}
      </div>
      {/* After the name, whose link is the card's first. */}
      {mark && <TileMark mark={mark} of={app} />}
      {/* Nothing to pin in a read-only View as (#786), but its room is kept,
          so a name wraps there where it does for them (#1206). */}
      {!hidden && locked && (
        <span aria-hidden className="shrink-0 p-1 pointer-coarse:hidden on-phone:hidden">
          <span className="block w-[18px]" />
        </span>
      )}
      {!hidden && !locked && (
        <button
          type="button"
          // Out of the Tab order on the dashboard, where P pins the focused
          // card (#274); in Customize, where pinning is the point, a stop of
          // its own (#707).
          tabIndex={customizing ? 0 : -1}
          onClick={(e) => pressAway(e.currentTarget, 'button[aria-label^="Unpin "]', () => toggleFavorite(app.id))}
          aria-pressed={favorited}
          aria-label={favorited ? `Unpin ${app.name}` : `Pin ${app.name} to favorites`}
          title={favorited ? "Unpin" : "Pin to favorites"}
          style={favorited ? { color: "var(--accent-from)" } : undefined}
          // In Customize (#642) every app shows it, at a touch-sized 44px, so
          // pinning works on a phone (#633); otherwise it appears on hover or
          // focus, and a phone's compact tile leaves it out. So does any card
          // for a finger, which nothing shows it to: a tap at a card's end on
          // a tablet pinned the app, where it was to open it.
          className={`relative z-10 shrink-0 rounded-md transition hover:bg-fg/10 ${
            customizing
              ? `-my-2 -mr-2 inline-flex h-11 w-11 items-center justify-center opacity-100 ${favorited ? "" : "text-ink-60"}`
              : favorited
                ? "p-1 opacity-100 on-phone:hidden"
                : "p-1 text-ink-35 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink-70 pointer-coarse:hidden on-phone:hidden"
          }`}
        >
          <PinStar filled={favorited} />
        </button>
      )}
      {row && <AppFigures app={app} service={row} faded={hidden} />}
    </div>
  );
}
