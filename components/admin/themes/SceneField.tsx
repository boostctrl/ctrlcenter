"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { deepenForLight } from "@/components/scenes/color";
import { OptionCard } from "@/components/theme-builder/OptionCard";
import { SCENE_ROWS } from "@/components/theme-builder/sceneFamilies";
import { SceneSwatch, SceneTiles, type SceneInk } from "@/components/theme-builder/SceneTiles";
import { SCENES, type ColorSet, type SceneId } from "@/lib/theme";
import { controlClasses, fieldLabelClasses } from "../ui";
import { TilesPanel } from "./TilesPanel";
import type { Mode } from "./themeDraft";

const NONE = SCENES.find((s) => s.id === "none")!;
// In the order they're drawn.
const ORDER = [NONE, ...SCENE_ROWS.flatMap((row) => row.scenes)];
// How long a pause ends the name being typed.
const TYPING_MS = 700;

// The scene of a site theme's look, picked from the builder's own tiles
// (#1287): it was a list of 29 names, with nothing to say what "Prisms" or
// "Wash" is. They open under the field, across its row, in the colors of the
// look being edited, no taller than a list (TilesPanel).
//
// To the keyboard it's the list it was: one Tab stop, the down arrow opens it
// at the scene in use, and typing a name goes to it.
export function SceneField({ value, colors, mode, onPick }: { value: SceneId; colors: ColorSet; mode: Mode; onPick: (scene: SceneId) => void }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const current = SCENES.find((s) => s.id === value) ?? NONE;
  // The accent deepened on light, as the scenes paint it there.
  const paint = (c: string) => (mode === "light" ? `rgb(${deepenForLight(c)})` : c);
  const ink: SceneInk = { from: paint(colors.accentFrom), to: paint(colors.accentTo), bg: colors.background };

  const goTo = (index: number) => {
    if (!open) flushSync(() => setOpen(true));
    panel.current?.querySelectorAll<HTMLElement>("[data-rove-item]")[index]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape" && open) {
      // The tiles close first, and the editor with the next press.
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target === button.current) {
      e.preventDefault();
      goTo(ORDER.indexOf(current));
    } else if (e.key.length === 1 && e.key !== " ") {
      const now = e.timeStamp;
      const text = (now - typed.current.at < TYPING_MS ? typed.current.text : "") + e.key.toLowerCase();
      typed.current = { text, at: now };
      const tiles = [...(panel.current?.querySelectorAll("[data-rove-item]") ?? [])];
      const from = Math.max(0, document.activeElement ? tiles.indexOf(document.activeElement) : -1);
      // One letter goes on to the next name it starts, a longer start may
      // still be the one it's at.
      const next = [...ORDER.keys()].map((i) => (from + i + (text.length === 1 ? 1 : 0)) % ORDER.length).find((i) => ORDER[i].name.toLowerCase().startsWith(text));
      if (next === undefined) return;
      e.preventDefault();
      goTo(next);
    }
  };

  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <span id={`${id}-label`} className={fieldLabelClasses}>
          Scene
        </span>
        <button
          ref={button}
          type="button"
          data-field="scene"
          aria-expanded={open}
          aria-controls={open ? `${id}-tiles` : undefined}
          onClick={() => setOpen(!open)}
          className={`${controlClasses} flex w-full items-center gap-2.5 text-left max-md:min-h-11 max-md:text-base pointer-coarse:min-h-11 pointer-coarse:text-base`}
        >
          <SceneSwatch id={current.id} ink={ink} className="-my-0.5 h-6 w-14 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            <span className="sr-only">Scene</span> {current.name}
            {current.still && <span className="text-ink-60"> (still)</span>}
          </span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 text-fg/50 transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {open && (
        <TilesPanel id={`${id}-tiles`} tiles={panel} className="col-span-full">
          <SceneTiles
            id={id}
            labelledBy={`${id}-label`}
            selected={current.id}
            onPick={onPick}
            ink={ink}
            columns={COLUMNS}
            first={
              <div className={COLUMNS}>
                <OptionCard selected={current.id === "none"} onClick={() => onPick("none")} name={NONE.name} desc={NONE.description} title={NONE.description}>
                  <SceneSwatch id="none" ink={ink} />
                </OptionCard>
              </div>
            }
          />
        </TilesPanel>
      )}
    </div>
  );
}

const COLUMNS = "grid grid-cols-2 gap-2 @[22rem]:grid-cols-3 @[44rem]:grid-cols-6";
