import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";

// A list that keeps its order while it's in use (#1530): sorted by CPU, each
// refresh moved the rows, and the button under a resting pointer, or the menu
// that was open, became another container's.

type Named = { id: string; name: string };
// `before`: those left out before it, by key. `gone`: no longer among them,
// and it keeps its place, so that nothing under it moves up.
export type Row<C> = { item: C; before: string[]; gone?: true };

export const keyOf = (c: Named) => c.id || c.name;

// The rows as they were, each as it is now, and any other that's listed after
// them. One made anew under its name, as an update does, is in its old place.
function inPlace<C extends Named>(rows: Row<C>[], now: C[], listed: Row<C>[]): Row<C>[] {
  const byKey = new Map(now.map((c) => [keyOf(c), c]));
  const byName = new Map(now.map((c) => [c.name, c]));
  const placed = new Set(rows.map((r) => keyOf(r.item)));
  const kept = rows.map(({ item, before }): Row<C> => {
    const anew = byName.get(item.name);
    const c = byKey.get(keyOf(item)) ?? (anew && !placed.has(keyOf(anew)) ? anew : undefined);
    if (!c) return { item, before, gone: true };
    placed.add(keyOf(c));
    return { item: c, before };
  });
  return [...kept, ...listed.filter((r) => !placed.has(keyOf(r.item))).map(({ item }) => ({ item, before: [] }))];
}
const orderOf = <C extends Named>(rows: Row<C>[]) => JSON.stringify(rows.map((r) => [keyOf(r.item), r.gone]));

// `listed`: the rows as they'd be, of `now`, all there are. `picked`: what the
// person chose to list them by, which is done at once. `sorted`: whether what
// they're sorted by has been read yet, as the first time is worth a change of
// place, but not from under a press (`pressing`).
export function useHeldRows<C extends Named>(listed: Row<C>[], now: C[], { inUse, pressing, picked, sorted }: { inUse: boolean; pressing: boolean; picked: string; sorted: boolean }): Row<C>[] {
  const [held, setHeld] = useState<{ rows: Row<C>[]; picked: string; sorted: boolean } | null>(null);
  if (!inUse) {
    if (held) setHeld(null);
    return listed;
  }
  const holds = held !== null && held.picked === picked && (held.sorted === sorted || pressing);
  const rows = holds ? inPlace(held.rows, now, listed) : listed;
  if (!holds || orderOf(rows) !== orderOf(held.rows)) setHeld({ rows, picked, sorted: holds ? held.sorted : sorted });
  return rows;
}

// Whether a list is in use: a pointer or the keyboard's focus is in it, or one
// of its rows' menus is open (`setMenu`). Not for the focus a mouse leaves on
// what it pressed, or the order would be held long after. `props` go on
// something around the list that stays when it's empty. `pressing`: it's on a
// button, not just over the rows.
export function useInUse<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  const [pointer, setPointer] = useState<"row" | "button" | null>(null);
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const watched = pointer !== null || focused;
  useEffect(() => {
    if (!watched) return;
    // What was under the pointer, or had the focus, may have been taken off
    // the page, and then nothing says it left.
    const elsewhere = (e: Event) => {
      if (ref.current?.contains(e.target as Node)) return;
      if (e.type === "focusin") setFocused(false);
      else setPointer(null);
    };
    document.addEventListener("pointerover", elsewhere);
    document.addEventListener("focusin", elsewhere);
    return () => {
      document.removeEventListener("pointerover", elsewhere);
      document.removeEventListener("focusin", elsewhere);
    };
  }, [watched]);
  const props = {
    ref,
    onPointerOver: (e: PointerEvent<E>) => setPointer((e.target as Element).closest("button") ? "button" : "row"),
    onPointerLeave: () => setPointer(null),
    onFocus: (e: FocusEvent<E>) => setFocused(e.target.matches(":focus-visible")),
    // The window left for another keeps its focus.
    onBlur: () => setFocused((was) => was && ref.current!.contains(document.activeElement)),
  };
  return { inUse: watched || menu, pressing: pointer === "button" || focused || menu, setMenu, props };
}
