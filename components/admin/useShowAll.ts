import { useRef, useState } from "react";
import { flushSync } from "react-dom";

// A long list's names: the first `few`, and a press for the rest. The press can
// put its button a screen away, so the focus goes to the first name it brought,
// which takes a tabIndex of -1; and showing fewer brings the button back.
export function useShowAll(few: number) {
  const [all, setAll] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  function toggle() {
    flushSync(() => setAll(!all));
    if (all) buttonRef.current?.scrollIntoView?.({ block: "nearest" });
    else (listRef.current?.children[few] as HTMLElement | undefined)?.focus();
  }
  return { all, toggle, listRef, buttonRef };
}
