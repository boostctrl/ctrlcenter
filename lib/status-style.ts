// How an app's status shows (#833): a dot, or one of the other marks. The
// site chooses one for its boards and one for its Status page, apart from
// each other and from the theme, so changing how the site looks never changes
// how status reads.
//
// Color is never the only sign (WCAG 1.4.1): anything but up has its word
// beside the mark, whatever the mark is, and a screen reader is told the state
// in words by all of them.
import type { AppStatus } from "./status";

export const BOARD_STATUS_STYLES = ["dot", "border", "ring", "pill", "bar", "glow"] as const;
export type BoardStatusStyle = (typeof BOARD_STATUS_STYLES)[number];

// A row on the Status page isn't a card of its own, and on a phone it has no
// icon: what suits one is a dot, a word or a bar.
export const PAGE_STATUS_STYLES = ["dot", "pill", "bar"] as const;
export type PageStatusStyle = (typeof PAGE_STATUS_STYLES)[number];

export const STATUS_STYLE_NAMES: Record<BoardStatusStyle, { name: string; description: string }> = {
  dot: { name: "Dot", description: "A dot in the corner" },
  border: { name: "Border", description: "The card's border takes the color, so a card needs no room for a dot" },
  ring: { name: "Ring", description: "A ring around the app's icon" },
  pill: { name: "Pill", description: "The word on the card's edge: Up, Down, Needs a look or Maintenance" },
  bar: { name: "Bar", description: "A bar along the card's left edge" },
  glow: { name: "Glow", description: "A glow around the card" },
};

// What a mark shows. Null while nothing is known: an app that isn't checked,
// one still waiting for its first check, or before the first answer.
export type State = "up" | "warning" | "maintenance" | "down";

export function stateOf(s: Pick<AppStatus, "up" | "warning" | "maintenance" | "pending"> | undefined): State | null {
  if (!s || s.pending) return null;
  if (s.up) return s.warning ? "warning" : "up";
  return s.maintenance ? "maintenance" : "down";
}

// And on a board's card, and a phone's favorite (#1486): one that still
// answers during its maintenance has the maintenance's mark and word too. The
// Status page, which has the window's own words, and all that counts what's
// up go by stateOf.
export function cardState(s: Pick<AppStatus, "up" | "warning" | "maintenance" | "planned" | "pending"> | undefined): State | null {
  const state = stateOf(s);
  return state && s?.planned ? "maintenance" : state;
}

export const STATE_WORDS: Record<State, string> = { up: "Up", warning: "Needs a look", maintenance: "Maintenance", down: "Down" };

// What a check's answer says past the word that's there already: "Up · HTTP
// 200" beside "Up" is "HTTP 200", "Under maintenance" beside "Maintenance" is
// nothing, and "Unreachable" beside "Down" is all of it.
export function pastWord(text: string): string | null {
  const rest = text.replace(/^(Up|Down|Working|Not working|Under maintenance)(, | · |$)/, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : null;
}

// The classes a card takes for the marks that are drawn on the card itself
// (.state-border and the rest, app/globals.css).
export function stateCard(style: BoardStatusStyle, state: State | null): string {
  if (!state || (style !== "border" && style !== "bar" && style !== "glow")) return "";
  return `state-${style} state-is-${state}`;
}

// What a row can wear of a board's style: it has no border and no icon of its
// own, so those styles leave it its dot.
export const rowStyle = (style: BoardStatusStyle): PageStatusStyle => (style === "pill" || style === "bar" ? style : "dot");
