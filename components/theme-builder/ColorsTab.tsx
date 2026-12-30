"use client";

import { ChipGroup } from "../ChipGroup";
import { DEFAULT_SEMANTIC, SEMANTIC_FIELDS } from "@/lib/theme";
import { buttonClasses } from "@/lib/buttons";
import { BASE_FIELDS } from "./constants";
import { PaletteTiles } from "./PaletteTiles";
import type { ThemeDraft } from "./useThemeDraft";

// A color well on the accent's bar. For a finger it's as tall as the bar, in
// room around a well that looks the same size (#1309).
const ACCENT_WELL =
  "color-well absolute top-1/2 h-11 w-11 -translate-y-1/2 cursor-pointer rounded-full p-2! md:not-pointer-coarse:h-7 md:not-pointer-coarse:w-7 md:not-pointer-coarse:p-0! md:not-pointer-coarse:shadow-md";

export default function ColorsTab({ d }: { d: ThemeDraft }) {
  const {
    applyPalette,
    editMode,
    draft,
    accentStyle,
    updateBase,
    updateAccent,
    chooseAccentStyle,
    paletteActive,
    asWorn,
    statusFor,
    setStatusColors,
    safe,
    toggleSafe,
    autoPair,
  } = d;
  const status = statusFor(editMode);
  const statusShown = status ?? DEFAULT_SEMANTIC[editMode];
  return (
    <div
      role="tabpanel"
      id="tb-panel-colors"
      aria-labelledby="tb-tab-colors"
      className="space-y-5"
    >
      <div className="space-y-2">
        <div>
          <span
            id="tb-colors-palettes"
            className="text-[10px] font-semibold tracking-[0.15em] text-ink-45 section-label"
          >
            Palettes
          </span>
          <p className="text-xs text-ink-40">
            Ready-made color sets — one press recolors both modes (each swatch
            shows its dark and light halves). The status colors stay as they
            are.
          </p>
        </div>
        {/* A named group, so a screen reader hears "Palettes" before the
            tiles (#350), with a named group inside it for each kind (#835).
            One Tab stop for the lot: the arrows go across the groups. */}
        <PaletteTiles id="tb" labelledBy="tb-colors-palettes" selected={paletteActive} onPick={applyPalette} look={asWorn} />
      </div>

      <div className="space-y-3 border-t border-fg/10 pt-4">
        <div>
          <span className="text-[10px] font-semibold tracking-[0.15em] text-ink-45 section-label">
            Custom
          </span>
          <p className="text-xs text-ink-40">
            Or pick each color yourself — changes apply instantly.
          </p>
        </div>
        <div className="grid gap-x-6 gap-y-4 @[38rem]:grid-cols-2">
          <div className="space-y-2">
            <span id="tb-colors-surface" className="block text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]">
              Surface — {editMode} theme only
            </span>
            {/* Named groups, as the palettes are, so a screen reader hears
                which set a color well belongs to (#435). */}
            <div role="group" aria-labelledby="tb-colors-surface" className="grid grid-cols-2 gap-2">
              {BASE_FIELDS.map(({ key, label }) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-fg/10 bg-fg/5 p-2 transition-colors hover:border-fg/25"
                >
                  <input
                    type="color"
                    value={draft[key]}
                    onChange={(e) => updateBase(key, e.target.value)}
                    aria-label={label}
                    className="color-well h-9 w-9 shrink-0 cursor-pointer rounded-full"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs text-ink-75">
                      {label}
                    </span>
                    <span className="block font-mono text-xs text-ink-40 uppercase md:text-[length:calc(11px*var(--text-grow))]">
                      {draft[key]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {/* Live sample of the mode being edited, so even the half you're
                not looking at gets feedback as you pick. */}
            <div
              className="flex h-11 items-center justify-between overflow-hidden rounded-lg px-3 ring-1 ring-fg/10 forced-color-adjust-none"
              style={{
                background: `radial-gradient(120% 150% at 80% -30%, ${draft.accentFrom}, transparent 55%), ${draft.background}`,
              }}
            >
              <span
                className="text-xs font-medium capitalize"
                style={{ color: draft.foreground }}
              >
                {editMode} preview · Aa
              </span>
              <span
                className="h-1.5 w-12 shrink-0 rounded-full"
                style={{
                  backgroundImage: `linear-gradient(to right, ${draft.accentFrom}, ${draft.accentTo})`,
                }}
                aria-hidden
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]">
                Accent — {editMode} theme only
              </span>
              <ChipGroup
                label="Accent style"
                size="2xs"
                rounded="md"
                capitalize
                options={(["gradient", "solid"] as const).map((s) => ({
                  value: s,
                  label: s,
                }))}
                value={accentStyle}
                onChange={chooseAccentStyle}
              />
            </div>
            {/* The accent editor IS the gradient: a bar with a color well at
                each end (or one centered well when solid). */}
            <div
              className="relative h-11 rounded-full ring-1 ring-fg/10 forced-color-adjust-none"
              style={{
                backgroundImage: `linear-gradient(to right, ${draft.accentFrom}, ${draft.accentTo})`,
              }}
            >
              <input
                type="color"
                value={draft.accentFrom}
                onChange={(e) => updateAccent("accentFrom", e.target.value)}
                aria-label={
                  accentStyle === "solid"
                    ? "Accent color"
                    : "Accent start color"
                }
                className={`${ACCENT_WELL} ${
                  accentStyle === "solid"
                    ? "left-1/2 -translate-x-1/2"
                    : "left-0 md:not-pointer-coarse:left-2"
                }`}
              />
              {accentStyle === "gradient" && (
                <input
                  type="color"
                  value={draft.accentTo}
                  onChange={(e) => updateAccent("accentTo", e.target.value)}
                  aria-label="Accent end color"
                  className={`${ACCENT_WELL} right-0 md:not-pointer-coarse:right-2`}
                />
              )}
            </div>
            <div
              className={`flex font-mono text-xs text-ink-40 uppercase md:text-[length:calc(11px*var(--text-grow))] ${
                accentStyle === "gradient"
                  ? "justify-between"
                  : "justify-center"
              }`}
            >
              <span>{draft.accentFrom}</span>
              {accentStyle === "gradient" && <span>{draft.accentTo}</span>}
            </div>
            <p className="text-xs text-ink-40">
              Colors buttons, highlights &amp; the scene glow.
            </p>
            {/* Auto-pair (#332): everything else from this one accent. */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button type="button" onClick={() => autoPair()} className={buttonClasses("ghost", "sm")}>
                Build a palette from this accent
              </button>
              <button
                type="button"
                onClick={() => autoPair(180)}
                className={buttonClasses("ghost", "sm")}
                title="The second accent stop on the opposite hue"
              >
                … with a complementary second stop
              </button>
            </div>
            <p className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">
              Surfaces, ink, the second stop and the status colors for both
              modes, each checked for contrast.
            </p>
          </div>
        </div>
      </div>

      {/* Semantic colors (#331): the status dots, errors and notices in the
          theme's own hues rather than the stock ones. */}
      <div className="space-y-3 border-t border-fg/10 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span
              id="tb-colors-status"
              className="text-[10px] font-semibold tracking-[0.15em] text-ink-45 section-label"
            >
              Status colors — {editMode} theme only
            </span>
            <p className="text-xs text-ink-40">
              Up, down, warning and info: how apps are doing, errors, badges and notices.
            </p>
          </div>
          {/* "none": the stylesheet's standard colors, even when the site
              default carries its own (#395). */}
          {status && (
            <button
              type="button"
              onClick={() => setStatusColors("none", editMode)}
              className={buttonClasses("ghost", "sm")}
            >
              Reset to standard
            </button>
          )}
        </div>
        <div role="group" aria-labelledby="tb-colors-status" className="grid grid-cols-2 gap-2 @[38rem]:grid-cols-4">
          {SEMANTIC_FIELDS.map((f) => (
            <label
              key={f.key}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-fg/10 bg-fg/5 p-2 transition-colors hover:border-fg/25"
            >
              <input
                type="color"
                value={statusShown[f.key]}
                onChange={(e) =>
                  setStatusColors({ ...statusShown, [f.key]: e.target.value }, editMode)
                }
                aria-label={`${f.label} color`}
                className="color-well h-9 w-9 shrink-0 cursor-pointer rounded-full"
              />
              <span className="min-w-0">
                <span className="block truncate text-xs text-ink-75">{f.label}</span>
                <span className="block text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">{f.description}</span>
              </span>
            </label>
          ))}
        </div>
        {/* A set that every kind of color vision tells apart (#833): both
            modes at once, as whoever needs it needs it in both. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            aria-pressed={safe}
            onClick={toggleSafe}
            className={`marks-chosen ${buttonClasses("ghost", "sm")} aria-pressed:bg-fg/15 aria-pressed:text-fg aria-pressed:ring-1 aria-pressed:ring-fg/40`}
          >
            {safe && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mr-1.5 inline-block">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
            Color-blind safe
          </button>
          <p className="min-w-0 flex-1 basis-56 text-xs text-ink-60">
            Four colors easier to tell apart with any kind of color vision, in dark and light at once.
          </p>
        </div>
      </div>
    </div>
  );
}
