"use client";

// The visitor's look state (useLook) and its live mirror. React state is what
// renders read; the mirror is what every paint reads, written by the setter
// before React commits. A handler that calls several setters in one click
// then paints each from the values the earlier ones just set, not from the
// render's closure — the bug behind #363, #373, #394 and #429, which each
// setter used to dodge with a part passed alongside the paint.
import { useCallback, useRef, useState } from "react";
import {
  NO_ACCENT_OVERRIDES,
  NO_ALONG,
  type AccentOverrides,
  type Along,
  type DensityBefore,
  type FirstLook,
  type HeadingChoice,
  type LookNames,
  type ModePair,
  type PutOn,
  type SceneFxChoice,
  type StatusChoice,
  type TuneChoice,
  type TypographyChoice,
  type UnderPalettes,
  type IconsChoice,
  type WallpaperChoice,
  saveActiveTheme,
} from "@/lib/prefs";
import type { Density, DesignId, ModeColors, SceneId } from "@/lib/theme";
import type { FontId } from "@/lib/fonts";
import type { TextSize } from "@/lib/typography";
import type { Mode, Theme } from "./themeApply";

// Everything a paint reads: the saved mode and a builder preview of another,
// each per-mode part the visitor chose (null = the site default; the parts
// with a "none"/"body" sentinel can also be cleared outright, over the site
// default, #395), the custom colors, the standalone accents, and whether the
// site's day/night schedule (#336) is followed.
export type LookState = {
  theme: Theme;
  previewMode: Mode | null;
  designs: ModePair<DesignId | null>;
  scenes: ModePair<SceneId | null>;
  fonts: ModePair<FontId | null>;
  tunes: ModePair<TuneChoice | null>;
  sceneFxs: ModePair<SceneFxChoice | null>;
  reduceMotion: boolean;
  // The reader's own text size (#824), or null for the theme's.
  textSize: TextSize | null;
  headings: ModePair<HeadingChoice | null>;
  densities: ModePair<Density | null>;
  // What each was before a theme's took its place (#1297). Here as well as
  // in the browser's storage, which can be blocked (#1371).
  densityBefore: DensityBefore;
  typographies: ModePair<TypographyChoice | null>;
  icons: ModePair<IconsChoice | null>;
  statuses: ModePair<StatusChoice | null>;
  wallpapers: ModePair<WallpaperChoice | null>;
  activeLook: ModeColors | null;
  // The saved theme each mode's colors came from, by name (#1051).
  lookNames: LookNames;
  // The look of the reader's own that waits while they may pick only from the
  // site's themes, by its theme's name (#1371).
  waiting: LookNames;
  // The theme last put on each mode, of any that have its look (#1197).
  putOn: PutOn;
  accentOverride: AccentOverrides;
  // What each mode wore under the palette on it (#937).
  under: UnderPalettes;
  // What a press that changes both modes at once took the place of (#1353).
  along: Along;
  followSchedule: boolean;
};

// The colors, and what's kept beside them, as the state has them.
export const storeLook = (s: LookState) => saveActiveTheme(s.activeLook, s.lookNames, s.under, s.putOn);

// No visitor choice for either mode.
export const NO_CHOICE: ModePair<null> = { dark: null, light: null };

// The look before anything stored is read: the site's mode, nothing chosen;
// but for a signed-in account's own mode, motion and text size, which the
// server read for the page (#1108).
export function initialLookState(mode: Theme, first: FirstLook = {}): LookState {
  return {
    theme: first.mode ?? mode,
    previewMode: null,
    designs: NO_CHOICE,
    scenes: NO_CHOICE,
    fonts: NO_CHOICE,
    tunes: NO_CHOICE,
    sceneFxs: NO_CHOICE,
    reduceMotion: first.reduceMotion ?? false,
    textSize: first.textSize ?? null,
    headings: NO_CHOICE,
    densities: NO_CHOICE,
    densityBefore: {},
    typographies: NO_CHOICE,
    icons: NO_CHOICE,
    statuses: NO_CHOICE,
    wallpapers: NO_CHOICE,
    activeLook: null,
    lookNames: {},
    waiting: {},
    putOn: {},
    accentOverride: NO_ACCENT_OVERRIDES,
    under: {},
    along: NO_ALONG,
    followSchedule: true,
  };
}

// The visitor's choice of a per-mode part for a mode.
export function forMode<T>(pair: ModePair<T>, dark: boolean): T {
  return dark ? pair.dark : pair.light;
}

// The slices to write: given outright, or built from the latest state (for a
// per-mode part, which keeps the other mode's choice).
export type LookPatch = Partial<LookState> | ((latest: LookState) => Partial<LookState>);
// Writes the patch to the mirror and to React state; returns the state it made.
export type UpdateLook = (patch: LookPatch) => LookState;

export function useLookState(initial: LookState): {
  state: LookState;
  // The latest state: every write lands here first, so a paint in the same
  // handler as an earlier setter sees that setter's value. A reader rather
  // than the ref, so a caller's callbacks depend on one stable function.
  latest: () => LookState;
  update: UpdateLook;
} {
  const [state, setState] = useState(initial);
  const ref = useRef(initial);
  const latest = useCallback(() => ref.current, []);
  const update = useCallback<UpdateLook>((patch) => {
    const next: LookState = {
      ...ref.current,
      ...(typeof patch === "function" ? patch(ref.current) : patch),
    };
    ref.current = next;
    setState(next);
    return next;
  }, []);
  return { state, latest, update };
}
