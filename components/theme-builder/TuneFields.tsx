"use client";

import { DEFAULT_TUNE, TUNE_FIELDS, isDefaultTune, type Tune, type TuneKey } from "@/lib/theme";
import { buttonClasses } from "@/lib/buttons";
import { Slider } from "./Slider";

// The six fine-tune sliders (#326), shared by the theme builder's Tune tab and
// the admin pack editor. `value` null means the design untouched (every knob
// at 100%); a change always yields a full Tune, and a tune back at all-100 is
// reported as null so nothing is stored for "untouched".
export function TuneFields({
  value,
  onChange,
  idPrefix,
  compact = false,
  notes,
}: {
  value: Tune | null;
  onChange: (tune: Tune | null) => void;
  idPrefix: string;
  compact?: boolean;
  // What to say under a slider in place of its description.
  notes?: Partial<Record<TuneKey, string>>;
}) {
  const tune = value ?? DEFAULT_TUNE;
  const set = (key: TuneKey, v: number) => {
    const next = { ...tune, [key]: v };
    onChange(isDefaultTune(next) ? null : next);
  };
  return (
    <div className={compact ? "space-y-2" : "grid gap-x-6 gap-y-3 @[28rem]:grid-cols-2"}>
      {TUNE_FIELDS.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        const said = notes?.[f.key] ?? (compact ? null : f.description);
        return (
          <div key={f.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor={id} className={compact ? "text-xs text-ink-60" : "text-xs font-medium text-ink-55 md:text-[length:calc(11px*var(--text-grow))]"}>
                {f.label}
              </label>
              <output htmlFor={id} className="font-mono text-xs text-ink-40 tabular-nums md:text-[length:calc(11px*var(--text-grow))]">
                {tune[f.key]}%
              </output>
            </div>
            <Slider
              id={id}
              min={0}
              max={f.max}
              step={5}
              value={tune[f.key]}
              onChange={(e) => set(f.key, Number(e.target.value))}
              aria-describedby={said ? `${id}-desc` : undefined}
            />
            {said && (
              <p id={`${id}-desc`} className="text-xs text-ink-40 md:text-[length:calc(11px*var(--text-grow))]">
                {said}
              </p>
            )}
          </div>
        );
      })}
      {value && (
        <div className={compact ? "" : "@[28rem]:col-span-2"}>
          <button type="button" onClick={() => onChange(null)} className={buttonClasses("ghost", "sm")}>
            Reset to the design
          </button>
        </div>
      )}
    </div>
  );
}
