import type { CSSProperties } from "react";
import type { LayoutWidget } from "@/lib/layout";
import { SIZED_WIDGET_TYPES, TITLED_WIDGET_TYPES } from "@/lib/layout";
import { isMediaCard } from "@/lib/media-access";
import { LIST_SPAN } from "@/lib/widgets/list-span";
import type { PublicInstance } from "@/lib/widgets/public";

// How a grid cell takes a widget's explicit height (#353), shared by the live
// cell in Dashboard and the editor's preview box in LayoutEditor so the frame
// measures exactly what ships.
//
// The content widgets (`sized` in lib/widgets/defs.ts) keep their heading and
// scroll the rest inside it — the card itself, or a tile grid's own scroll box
// (.widget-sized in globals.css). They take the height at every size: they
// can't crop. But for the weather card, the one for the sky (#1229) and an API
// card (#1416), whose few rows are as tall as they are: a height tuned beside
// its neighbours on a desktop left a phone's with a gap or cut short, so they
// take one on lg+ only (#1226). The others center their content in it (so a sized greeting
// sits centered beside the header card, restoring the classic header) on lg+
// only, like spans: below lg cells stack full-width, contents grow taller
// (the header card's rows stack), and a height tuned against the desktop
// row would silently crop them (#105) — auto height is what a phone wants
// there. Their content sits in a clip box (`clip`: the caller wraps the node
// in .widget-clip) that stands off the cell by --cell-bleed above and below
// and half the column gap beside, so the card's shadow isn't cut flat at the
// cell edge in any engine — an inner box, not overflow-clip-margin, which
// Safari lacks (#354).
// A status card is one or the other (#1227): a line, centered as it always
// was, or a list, which scrolls. So is an integration's (#1232): its tile, or
// where the card is wide enough for one, a list. `span`: how wide it is on
// the board; wide enough when it's not said.
// `scrolls`: the cell's own box scrolls (SizedCell).
const isList = (w: PublicInstance | undefined, span: number = LIST_SPAN): boolean =>
  (w?.type === "status" && w.view === "list") || (w?.type === "integration" && w.view === "list" && span >= LIST_SPAN);

// Whether a widget has a heading to hide or show: a status card where it's a
// list, or its line has been given one; an integration's where it's a list.
export function hasHeading(type: LayoutWidget["type"], instance?: PublicInstance, span?: number): boolean {
  if (type === "status") return isList(instance) || (instance?.type === "status" && instance.title.trim() !== "");
  if (type === "integration") return isList(instance, span);
  return TITLED_WIDGET_TYPES.includes(type);
}

// The least height (px) with room for a poster and its words under it, with
// the card's heading over them.
export const MEDIA_CARD_TALL = 380;

// Under this (px), its heading counted, a card was mostly its own padding and
// the fade at its foot, and its first row was cut short (#1478): it has less
// of both (.widget-low).
export const CARD_LOW = 140;
// And under this its heading is one line, and closer to it (.widget-least):
// there was hardly a row's room left under two of them (#1500).
export const CARD_LEAST = 100;

export type CellSizing = { className: string; style?: CSSProperties; clip?: boolean; scrolls?: boolean };

// Whether a card's height is kept below lg, where its editor offers one: a
// greeting's buttons said "120px" on a phone, and nothing moved (#1211).
export function sizedOnPhones(type: LayoutWidget["type"], instance?: PublicInstance, span?: number): boolean {
  return type !== "weather" && type !== "sky" && type !== "api" && (SIZED_WIDGET_TYPES.includes(type) || isList(instance, span));
}

// `onPhone`: as below lg, on a screen that isn't: the editor's picture of a
// phone (#828).
export function cellSizing(widget: Pick<LayoutWidget, "type" | "height"> & { span?: number }, instance?: PublicInstance, onPhone = false): CellSizing {
  const onPhones = sizedOnPhones(widget.type, instance, widget.span);
  if (!widget.height || (onPhone && !onPhones)) return { className: "" };
  if (SIZED_WIDGET_TYPES.includes(widget.type) || isList(instance, widget.span)) {
    // `-wide`: only on a large screen, as its height is there alone.
    const low = (widget.height < CARD_LEAST ? ["low", "least"] : widget.height < CARD_LOW ? ["low"] : []).map((k) => ` widget-${k}${onPhones ? "" : "-wide"}`).join("");
    if (!onPhones) {
      return {
        className: `widget-sized lg:h-[var(--widget-height)]${low}`,
        style: { "--widget-height": `${widget.height}px` } as CSSProperties,
        scrolls: true,
      };
    }
    // The Media page's cards (#1246): a poster and its words under it need more
    // than this, so below it the words go beside it, and the poster is as tall
    // as there's room for.
    if (isMediaCard(widget.type) && widget.height < MEDIA_CARD_TALL) {
      return { className: `widget-sized widget-short${low}`, style: { height: widget.height, "--widget-height": `${widget.height}px` } as CSSProperties, scrolls: true };
    }
    return { className: `widget-sized${low}`, style: { height: widget.height }, scrolls: true };
  }
  return {
    className: "widget-centered lg:flex lg:h-[var(--widget-height)] lg:flex-col lg:justify-center",
    style: { "--widget-height": `${widget.height}px` } as CSSProperties,
    clip: true,
  };
}

// The most a sized cell's shadow allowance reaches past its edge (px): far
// enough for every design's resting shadow, short enough that a cut-off row's
// fade stays a hint. Within the row gap, so it never crosses a neighbour.
export const MAX_CELL_BLEED = 40;

// The --cell-bleed value for a grid with this row gap (px): the gap, capped.
// A plain length, never calc()/min() — Chromium rejects those in
// overflow-clip-margin (the safety net in globals.css), and a rejected value
// clips at the edge again.
export function cellBleed(gap: number): string {
  return `${Math.max(0, Math.min(Math.round(gap), MAX_CELL_BLEED))}px`;
}
