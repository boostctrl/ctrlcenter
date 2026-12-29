import type { WidgetType } from "@/lib/layout";
import type { CardLook } from "@/lib/schema";
import type { PublicInstance } from "@/lib/widgets/public";
import { hasHeading } from "./sizing";

// A card's own look (#831): which parts of it a card has anything to wear
// them on, and the classes its place on the board gets for them
// (app/globals.css, "A card's own look"). They go on the cell, not on a box
// inside it: a card at a set height is found by its place under the cell
// (SizedCell), and a grid of cards wears them on each.

// The types whose heading is their title and nothing without one; the
// others have a name of their own to fall back on.
const TITLE_ONLY: readonly WidgetType[] = ["notes", "countdown", "worldClocks", "systemStats"];

export type LookParts = { fill: boolean; border: boolean; accent: boolean; title: boolean };

export function lookParts(type: WidgetType, instance?: PublicInstance, span?: number): LookParts {
  // The greeting is words on the page: nothing to fill or to draw a border on.
  const card = type !== "greeting";
  const untitled = TITLE_ONLY.includes(type) && (!instance || !("title" in instance) || instance.title.trim() === "");
  return { fill: card, border: card, accent: true, title: hasHeading(type, instance, span) && !untitled };
}

// `look`: the instance's own, unless it's being chosen (the layout editor's
// panel shows a choice before it's saved). `span`: how wide it is, where that
// decides what it is (sizing.ts).
export function lookClass(type: WidgetType, instance?: PublicInstance, look: CardLook | undefined = instance?.look, span?: number): string {
  if (!look) return "";
  const has = lookParts(type, instance, span);
  const classes = [
    has.fill && look.fill && `look-fill-${look.fill}`,
    has.border && look.border === "none" && "look-borderless",
    has.accent && look.accent && `look-accent look-accent-${look.accent}`,
    has.title && look.title && `look-title-${look.title}`,
  ].filter(Boolean);
  return classes.length > 0 ? ["card-look", ...classes].join(" ") : "";
}
