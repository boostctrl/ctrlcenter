"use client";

import { HEADING_FACE } from "@/lib/fonts";
import { DESIGN_ROWS } from "@/lib/theme";
import { OptionCard, OptionGrid } from "./OptionCard";
import type { ThemeDraft } from "./useThemeDraft";

export default function DesignTab({ d }: { d: ThemeDraft }) {
  const {
    designFor,
    setDesign,
    activeAccent,
    editMode,
  } = d;
  return (
    <div
      role="tabpanel"
      id="tb-panel-design"
      aria-labelledby="tb-tab-design"
      className="space-y-3"
    >
      {/* The line introducing the tiles names their group too, so a screen
          reader hears what the set is before its buttons (#350). */}
      <p id="tb-design-pick" className="text-xs text-ink-40">
        How cards &amp; panels are drawn — the surface style of your{" "}
        {editMode} theme.
      </p>
      {/* A named group inside that one for each kind (#834), and one Tab stop
          for the lot, as the palettes have (#835). */}
      <OptionGrid labelledBy="tb-design-pick" className="space-y-4">
        {DESIGN_ROWS.map((row) => (
          <div key={row.id} role="group" aria-labelledby={`tb-designs-${row.id}`} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span id={`tb-designs-${row.id}`} className="text-sm font-semibold text-ink-70" style={HEADING_FACE}>
                {row.name}
              </span>
              <span className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">{row.description}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 @[24rem]:grid-cols-3 @[34rem]:grid-cols-4 @[46rem]:grid-cols-6">
              {row.designs.map((d) => (
                <OptionCard
                  key={d.id}
                  selected={designFor(editMode) === d.id}
                  onClick={() => setDesign(d.id, editMode)}
                  name={d.name}
                  desc={d.description}
                  title={d.description}
                >
                  <span className={`design-preview pointer-events-none block ${d.id === "glass" ? "" : `design-${d.id}`}`}>
                    <span className="glass-card flex h-10 w-full items-center justify-center">
                      <span
                        className="h-1.5 w-9 rounded-full"
                        style={{
                          backgroundImage: `linear-gradient(to right, ${activeAccent.from}, ${activeAccent.to})`,
                        }}
                        aria-hidden
                      />
                    </span>
                  </span>
                </OptionCard>
              ))}
            </div>
          </div>
        ))}
      </OptionGrid>
    </div>
  );
}
