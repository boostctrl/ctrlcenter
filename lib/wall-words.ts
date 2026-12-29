import type { ForOthers } from "./visibility";

// What a wall screen says of a board it has nothing of (#1343), by whose its
// cards are. An ambient one, under its clock, leaves out how an admin would
// change that.
export function wallWords(name: string, forOthers: ForOthers = null, ambient = false): string {
  if (!forOthers) return `Nothing on ${name} yet. Cards an admin puts on it show up here by themselves.`;
  const none = `None of the cards on ${name} are shown to visitors, so a wall screen shows none of them.`;
  return ambient ? none : `${none} An admin can choose who sees each card, and what everyone sees on it under Permissions: everyone includes a wall screen.`;
}
