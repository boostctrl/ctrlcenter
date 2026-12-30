import type { ForOthers } from "./visibility";

// What a wall screen says of a board it has nothing of (#1343), by whose its
// cards are. An ambient one, under its clock, leaves out how an admin would
// change that.
export function wallWords(name: string, forOthers: ForOthers = null, ambient = false): string {
  if (!forOthers) return `Nothing on ${name} yet. Cards an admin puts on it show up here by themselves.`;
  const none = `No card on ${name} is shown to visitors, so none shows here.`;
  return ambient ? none : `${none} An admin can change who sees them.`;
}
