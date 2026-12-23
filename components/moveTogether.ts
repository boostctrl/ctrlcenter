// Moving several cards of a list as one (#830). They land side by side, in the
// order they were in, wherever they started. Pure, and generic over the item.

// The members where the one at `from` would go on its own: a drag's drop.
export function gatherAt<T>(list: readonly T[], isMember: (item: T) => boolean, from: number, to: number): T[] {
  const members = list.filter(isMember);
  const moved = [...list];
  const [held] = moved.splice(from, 1);
  moved.splice(to, 0, held);
  return moved.flatMap((item) => (item === held ? members : isMember(item) ? [] : [item]));
}

// The members one place earlier or later, past the next card that isn't one
// of them. Ones apart come together first, at the end they're moving toward.
export function stepTogether<T>(list: readonly T[], isMember: (item: T) => boolean, dir: 1 | -1): T[] {
  const members = list.filter(isMember);
  const rest = list.filter((item) => !isMember(item));
  const edge = dir < 0 ? list.findIndex(isMember) : list.findLastIndex(isMember);
  if (edge < 0) return [...list];
  const before = list.slice(0, edge).filter((item) => !isMember(item)).length;
  const at = Math.min(rest.length, Math.max(0, before + dir));
  return [...rest.slice(0, at), ...members, ...rest.slice(at)];
}
