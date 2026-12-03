// A kiosk's ways (#548): a board on a wall tablet, as a visitor sees it, with
// no page chrome. Pure, for the client component and its tests.

// The night dims the screen: from 22:00 to 07:00 on the tablet's own clock.
export const NIGHT_FROM = 22;
export const NIGHT_TO = 7;
export const isNight = (hour: number): boolean => hour >= NIGHT_FROM || hour < NIGHT_TO;

// The slow drift that keeps a fixed layout from burning in: a few pixels
// around a small square, a step every few minutes.
export const DRIFT = [
  [0, 0],
  [6, 0],
  [6, 6],
  [0, 6],
  [-6, 6],
  [-6, 0],
  [-6, -6],
  [0, -6],
  [6, -6],
] as const;
export const driftAt = (step: number): readonly [number, number] => DRIFT[((step % DRIFT.length) + DRIFT.length) % DRIFT.length];

// How long a corner is held to leave, and how long the pointer rests before
// it hides.
export const HOLD_MS = 3000;
export const IDLE_MS = 3000;
