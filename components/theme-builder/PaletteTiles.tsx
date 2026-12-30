"use client";

import type { ReactNode } from "react";
import { PALETTE_ROWS, type ModeColors, type Palette, type PaletteGroupId } from "@/lib/theme";
import { HEADING_FACE } from "@/lib/fonts";
import { OptionCard, OptionGrid } from "./OptionCard";

// Palettes recolor BOTH modes at once, so their swatch shows both halves —
// dark surface left, light surface right, each with its ink — over an accent
// strip that blends from the dark half's accent pair into the light half's.
// In a contrast theme of the system's too, where a color sample is blank.
export function PaletteSwatch({ look }: { look: ModeColors }) {
  return (
    <span
      className="relative block h-10 w-full overflow-hidden rounded-md ring-1 ring-fg/10 forced-color-adjust-none"
      aria-hidden
    >
      {(
        [
          ["dark", "left-0"],
          ["light", "right-0"],
        ] as const
      ).map(([m, side]) => (
        <span
          key={m}
          className={`absolute inset-y-0 ${side} w-1/2`}
          style={{ background: look[m].background }}
        >
          <span
            className="absolute top-1.5 left-1/2 -translate-x-1/2 text-[10px] leading-none font-semibold"
            style={{ color: look[m].foreground }}
          >
            A
          </span>
        </span>
      ))}
      <span
        className="absolute inset-x-0 bottom-0 h-2.5"
        style={{
          backgroundImage: `linear-gradient(to right, ${look.dark.accentFrom}, ${look.dark.accentTo} 48%, ${look.light.accentFrom} 52%, ${look.light.accentTo})`,
        }}
      />
    </span>
  );
}

// The palettes as tiles, by family: in the theme builder, and in a site
// theme's editor in Admin (#937). `id` tells one page's from another's;
// `first` stands before the families, `look` is a palette as it goes on, and
// `words` describes a family where the builder's words aren't true.
export function PaletteTiles({
  id,
  labelledBy,
  selected,
  onPick,
  look = (p) => p,
  first,
  words,
}: {
  id: string;
  labelledBy: string;
  selected: (p: Palette) => boolean;
  onPick: (p: Palette) => void;
  look?: (p: Palette) => ModeColors;
  first?: ReactNode;
  words?: Partial<Record<PaletteGroupId, string>>;
}) {
  return (
    <OptionGrid labelledBy={labelledBy} className="@container space-y-4">
      {first}
      {PALETTE_ROWS.map((row) => (
        <div key={row.id} role="group" aria-labelledby={`${id}-palettes-${row.id}`} className="space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span id={`${id}-palettes-${row.id}`} className="text-sm font-semibold text-ink-70" style={HEADING_FACE}>
              {row.name}
            </span>
            <span className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">{words?.[row.id] ?? row.description}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 @[16rem]:grid-cols-3 @[24rem]:grid-cols-4 @[30rem]:grid-cols-5 @[44rem]:grid-cols-7">
            {row.palettes.map((t) => (
              <OptionCard key={t.name} onClick={() => onPick(t)} selected={selected(t)} name={t.name} title={t.name}>
                <PaletteSwatch look={look(t)} />
              </OptionCard>
            ))}
          </div>
        </div>
      ))}
    </OptionGrid>
  );
}
