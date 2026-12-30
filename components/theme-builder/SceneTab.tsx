"use client";

import { useRef } from "react";
import {
  DEFAULT_SCENE_FX,
  MOTION_LEVELS,
  SCENES,
  isDefaultSceneFx,
  packScene,
  type MotionLevel,
} from "@/lib/theme";
import { ChipGroup } from "../ChipGroup";
import { buttonClasses } from "@/lib/buttons";
import { SectionHeading } from "./SectionHeading";
import { SceneSwatch, SceneTiles } from "./SceneTiles";
import { WallpaperFields } from "./WallpaperFields";
import type { ThemeDraft } from "./useThemeDraft";
import { Slider } from "./Slider";
import { DESIGN_NAMES } from "./constants";
import { isHidden } from "./tuneNotes";

// The Scene tab, in three blocks: the scene in use with its own controls
// (intensity, motion, off), the scenes to pick from in labelled family rows
// (SceneTiles.tsx), and the wallpaper behind it. Each block is a labelled
// region, so a screen reader hears which set a tile belongs to (#350).
export default function SceneTab({ d, canUpload = false }: { d: ThemeDraft; canUpload?: boolean }) {
  const {
    sceneFor,
    setScene,
    sceneFxFor,
    setSceneFx,
    wallpaperFor,
    setWallpaper,
    editMode,
    sceneFrom,
    sceneTo,
    designFor,
    tuneFor,
  } = d;
  const fx = sceneFxFor(editMode) ?? DEFAULT_SCENE_FX;
  const scene = sceneFor(editMode);
  const current = SCENES.find((s) => s.id === scene) ?? SCENES[0];
  // Each look has a scene of its own, where a palette is for both, and
  // nothing here said so (#1287).
  const other = editMode === "dark" ? "light" : "dark";
  const otherScene = sceneFor(other);
  const otherHas = otherScene === "none" ? "none" : `${SCENES.find((s) => s.id === otherScene)?.name}${otherScene === scene ? " too" : ""}`;
  // The one its theme came with, once another is picked (#1371), as Palette has
  // the theme's own colors to go back to.
  const from = d.base(editMode);
  const cameWith = from?.pack ? packScene(from.pack, editMode === "dark") : from?.theme && (editMode === "dark" ? from.theme.scene : from.theme.sceneLight);
  const ownScene = cameWith && cameWith !== scene ? (cameWith === "none" ? "no scene" : SCENES.find((s) => s.id === cameWith)?.name) : undefined;
  // The scene as designed is an explicit "none", so it holds even when the
  // site default calms or dims the scene (#395).
  const update = (patch: Partial<typeof fx>) => {
    const next = { ...fx, ...patch };
    setSceneFx(isDefaultSceneFx(next) ? "none" : next, editMode);
  };
  const ink = { from: sceneFrom, to: sceneTo };
  const intensityId = `tb-scene-intensity-${editMode}`;
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      role="tabpanel"
      id="tb-panel-scene"
      aria-labelledby="tb-tab-scene"
      className="space-y-6"
    >
      {/* What's behind the page now, and its own controls (#327): how
          strongly it shows and how much it moves, for the mode being edited,
          saved with the theme. */}
      <section aria-labelledby="tb-scene-current" className="space-y-3">
        <SectionHeading id="tb-scene-current" eyebrow="Scene">
          The backdrop behind your {editMode} theme, moving or still.
        </SectionHeading>
        <div
          ref={box}
          tabIndex={-1}
          role="group"
          aria-label="The scene in use"
          className="accent-focus grid gap-x-6 gap-y-3 rounded-lg border border-fg/10 p-3 outline-none @[36rem]:grid-cols-[minmax(0,1fr)_auto] @[36rem]:items-center"
        >
          <div className="flex min-w-0 items-center gap-3">
            <SceneSwatch id={current.id} ink={ink} className="h-12 w-20 shrink-0" />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-semibold text-ink-90">{current.name}</span>
                <span className="rounded bg-fg/10 px-1.5 text-[length:calc(11px*var(--text-grow))] font-medium tracking-wide text-ink-60 uppercase md:text-[length:calc(10px*var(--text-grow))]">
                  {current.id === "none" ? "Off" : current.still ? "Still" : "Animated"}
                </span>
              </span>
              <span className="block text-xs text-ink-50">{current.description}</span>
              {/* Nothing said why it was gone (#1335). */}
              {isHidden(designFor(editMode), current.id, tuneFor(editMode)?.glow) && (
                <span className="block text-xs text-ink-70">
                  The {DESIGN_NAMES[designFor(editMode)]} design hides it. Scene glow past 100%, on the Tune tab, shows it.
                </span>
              )}
            </span>
          </div>
          {current.id === "none" ? (
            <p className="text-xs text-ink-40 @[36rem]:text-right">Pick a scene below to put one behind the page.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @[36rem]:flex-row-reverse">
              <button
                type="button"
                onClick={() => {
                  setScene("none", editMode);
                  // The button goes with the scene, and the keyboard's place
                  // went with it to the top of the page (#1287).
                  box.current?.focus();
                }}
                className={`${buttonClasses("ghost", "sm")} w-fit`}
              >
                Turn the scene off
              </button>
              {/* Of the intensity and the motion both, so beside neither
                  (#1287: over "This scene never moves" for an intensity). */}
              {!isDefaultSceneFx(sceneFxFor(editMode)) && !(current.still && fx.intensity === DEFAULT_SCENE_FX.intensity) && (
                <button
                  type="button"
                  onClick={() => {
                    setSceneFx("none", editMode);
                    box.current?.focus();
                  }}
                  className="min-h-11 text-xs text-ink-60 underline underline-offset-2 transition-colors hover:text-fg sm:min-h-0"
                >
                  Reset to the scene
                </button>
              )}
            </div>
          )}
          {current.id !== "none" && (
            <div className="grid gap-x-6 gap-y-3 border-t border-fg/10 pt-3 @[36rem]:col-span-2 @[36rem]:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={intensityId} className="text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]">
                    Intensity
                  </label>
                  <output htmlFor={intensityId} className="font-mono text-xs text-ink-40 tabular-nums md:text-[length:calc(11px*var(--text-grow))]">
                    {fx.intensity}%
                  </output>
                </div>
                <Slider
                  id={intensityId}
                  min={0}
                  max={100}
                  step={5}
                  value={fx.intensity}
                  onChange={(e) => update({ intensity: Number(e.target.value) })}
                />
                <p className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">How strongly the backdrop shows through.</p>
              </div>
              <div className="space-y-1">
                <span className="block text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]">Motion</span>
                {current.still ? (
                  <p className="text-xs text-ink-50">This scene never moves.</p>
                ) : (
                  <ChipGroup
                    label="Scene motion"
                    size="xs"
                    fit
                    options={MOTION_LEVELS.map((m) => ({ value: m.id, label: m.name }))}
                    value={fx.motion}
                    onChange={(motion: MotionLevel) => update({ motion })}
                  />
                )}
                <p className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">
                  {current.still
                    ? "Motion set to Reduced, in your look, stills every other scene regardless."
                    : `${MOTION_LEVELS.find((m) => m.id === fx.motion)?.description}. Motion set to Reduced, in your look, stills every scene regardless.`}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* The scenes to pick from, a labelled row per family so the set can
          be scanned by kind, each row in registry order. */}
      <section aria-labelledby="tb-scene-pick" className="space-y-4">
        <SectionHeading id="tb-scene-pick" eyebrow="Choose a scene">
          Every scene takes your palette&apos;s colors. Still scenes never move. One picked here is for your {editMode} theme alone: your {other}{" "}
          one has {otherHas}.{ownScene && ` ${(from?.pack ?? from?.theme)?.name} came with ${ownScene}.`}
        </SectionHeading>
        <SceneTiles
          id="tb-scene"
          selected={scene}
          onPick={(id) => setScene(id, editMode)}
          ink={ink}
          columns="grid grid-cols-2 gap-2 @[24rem]:grid-cols-3 @[34rem]:grid-cols-4 @[46rem]:grid-cols-6"
        />
      </section>

      {/* A wallpaper (#333): an image behind the scene for the mode being
          edited, saved with the theme. Removing it hides an admin default
          wallpaper too. */}
      <section aria-labelledby="tb-scene-wallpaper" className="space-y-3 border-t border-fg/10 pt-5">
        <SectionHeading id="tb-scene-wallpaper" eyebrow="Wallpaper">
          An image behind the scene, blurred and dimmed to taste: a bundled pattern, a photo by
          its web address{canUpload ? ", or an upload" : ""}.
        </SectionHeading>
        <WallpaperFields
          value={wallpaperFor(editMode)}
          onChange={(wp) => setWallpaper(wp ?? "none", editMode)}
          idPrefix={`tb-wallpaper-${editMode}`}
          canUpload={canUpload}
        />
      </section>
    </div>
  );
}
