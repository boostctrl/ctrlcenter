"use client";

// A card's own look in its settings (#831): its fill, border, accent and
// heading size, each as the theme has it until it's set. The same fields in
// the panel beside a board (WidgetPanel) and on Admin → Boards & widgets, and
// part of the widget they edit, saved with the rest of it. A card is offered
// only what it has something to wear it on (components/widgets/look.ts).
import type { ReactNode } from "react";
import { ChipGroup } from "@/components/ChipGroup";
import { lookParts } from "@/components/widgets/look";
import { GROUP_COLORS, setLook, type CardLook, type WidgetInstance } from "@/lib/schema";
import { Button, Hint, fieldLabelClasses } from "../../ui";

// Whether its heading shows on the board it's being edited on, which is that
// board's to say and not the look's (`hideLabel`); none where it's on none.
// Without `setHidden` it can't be said here: beside a phone's view.
export type HeadingOnBoard = { hidden: boolean; setHidden?: (hidden: boolean) => void };

const AS_THEMED = { value: "", label: "As themed" } as const;
const nameOf = (word: string) => word[0].toUpperCase() + word.slice(1);

// What an accent colors on this card, which in most themes is nothing at
// rest but this.
function accentHint(w: WidgetInstance, headingShows: boolean): string {
  const rest = "whatever your theme draws in its accent: a meter, a glow, a card’s edge or all of it";
  switch (w.type) {
    case "greeting":
      return "Colors the “!” of the greeting. A board that shows its name there has none.";
    case "clock":
      return `Colors the time, and ${rest}.`;
    case "weather":
      return `Colors the temperature, and ${rest}.`;
    case "headerCard":
      return `Colors the time and the temperature, and ${rest}.`;
    case "integration":
      return `Colors its ${w.view === "list" ? "heading" : "name"}, and ${rest}.`;
    default:
      return headingShows
        ? `Colors its heading, and ${rest}.`
        : "This card shows no heading to color, so it’s seen only where your theme draws a card’s edge or glow in its accent.";
  }
}

export default function CardLookSettings({
  w,
  heading,
  onChange,
}: {
  w: WidgetInstance;
  heading?: HeadingOnBoard;
  onChange: (look: CardLook | undefined) => void;
}) {
  const has = lookParts(w.type, w);
  const look = w.look ?? {};
  const set = (part: Partial<CardLook>) => onChange(setLook({ ...look, ...part }));
  const several = w.type === "apps" || w.type === "bookmarks" || w.type === "favorites";
  return (
    <>
      <Hint>
        How {several ? "its cards look" : "it looks"}, on every board it&apos;s on but not in a kiosk&apos;s Ambient view. “As themed” follows the theme, whichever one that is.
      </Hint>
      {has.fill && (
        <Part
          label="Fill"
          hint={
            look.fill === "none"
              ? "What’s in it stands on the page itself, edged in the page’s color so it reads over a scene or a wallpaper."
              : w.type === "favorites" && (look.fill || look.border)
                ? "On a phone your favorites are icons with no card, so a fill or a border shows on larger screens."
                : null
          }
        >
          <ChipGroup
            label="Fill"
            options={[AS_THEMED, { value: "solid", label: "Solid" }, { value: "glass", label: "Glass" }, { value: "none", label: "None" }]}
            value={look.fill ?? ""}
            onChange={(v) => set({ fill: v || undefined })}
            fit
          />
        </Part>
      )}
      {has.border && (
        <Part label="Border">
          <ChipGroup
            label="Border"
            options={[AS_THEMED, { value: "none", label: "None" }]}
            value={look.border ?? ""}
            onChange={(v) => set({ border: v || undefined })}
            fit
          />
        </Part>
      )}
      <Part label="Accent" hint={accentHint(w, has.title && !heading?.hidden)}>
        <ChipGroup
          label="Accent"
          options={[
            AS_THEMED,
            ...GROUP_COLORS.map((c) => ({
              value: c,
              label: (
                <>
                  <span aria-hidden className={`group-color-${c} h-2.5 w-2.5 rounded-full bg-current`} />
                  {nameOf(c)}
                </>
              ),
            })),
          ]}
          value={look.accent ?? ""}
          onChange={(v) => set({ accent: v || undefined })}
          fit
        />
      </Part>
      {has.title && (
        <Part
          label="Heading"
          hint={
            !heading?.hidden
              ? look.title === "large"
                ? "Large is written as you typed it, not in capitals."
                : null
              : heading.setHidden
                ? "Hidden on this board only. Any other board it’s on decides for itself."
                : "Hidden on this board, on every screen. Under Wide screen it can be shown again."
          }
        >
          <ChipGroup
            label="Heading"
            options={[
              AS_THEMED,
              { value: "small", label: "Small" },
              { value: "large", label: "Large" },
              ...(heading?.setHidden ? [{ value: "hidden", label: "Hidden" } as const] : []),
            ]}
            value={heading?.hidden && heading.setHidden ? "hidden" : (look.title ?? "")}
            onChange={(v) => {
              if (v === "hidden") return heading?.hidden ? undefined : heading?.setHidden?.(true);
              if (heading?.hidden) heading.setHidden?.(false);
              if (v !== (look.title ?? "")) set({ title: v || undefined });
            }}
            fit
          />
        </Part>
      )}
      {/* The parts it has nothing to wear on aren't offered, and don't count. */}
      {lookSummary(w) !== "As themed" && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={(e) => {
            // It goes once it's pressed, and a keyboard with it: to the
            // “As themed” just before it.
            e.currentTarget.previousElementSibling?.querySelector("button")?.focus();
            onChange(undefined);
          }}
        >
          Set all as themed
        </Button>
      )}
    </>
  );
}

function Part({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {/* The chips' group carries the same name for a screen reader. */}
      <span aria-hidden className={fieldLabelClasses}>
        {label}
      </span>
      {children}
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

// In a few words, for the tab it's behind: "No fill, no border, sky".
export function lookSummary(w: WidgetInstance, headingHidden = false): string {
  const has = lookParts(w.type, w);
  const { fill, border, accent, title } = w.look ?? {};
  const parts = [
    has.fill && fill && (fill === "none" ? "no fill" : `${fill} fill`),
    has.border && border && "no border",
    accent,
    has.title && (headingHidden ? "no heading" : title && `${title} heading`),
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? nameOf(parts.join(", ")) : "As themed";
}
