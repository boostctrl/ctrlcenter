"use client";

import { useEffect, useRef, useState } from "react";
import { VISITOR_ID, rememberViewAsFrom, viewAsHref } from "@/lib/what-they-see";
import { buttonClasses } from "@/lib/buttons";
import type { SaveState } from "./admin/useAutosave";

const leaveTo = (href: string) => window.location.assign(href);

// From the layout editor to its board as someone who isn't signed in gets it
// (#1206), with View as. A change still being saved is saved first, and one
// that couldn't be is tried again, or the page would show the board from
// before it and the change would be lost; if it still can't, the editor asks
// whether to go without it (#1392). A plain link, not the router's: Back from
// there loads the editor anew, where the router brought back the layout it
// first had, for the next change to save over the newer one.
export default function ViewAsVisitor({
  boardId,
  save,
  leaveFor = (go) => (go(), true),
  onLeave,
  open = leaveTo,
}: {
  boardId: string;
  save: SaveState;
  // The editor's own way out, which tries what failed to save again, and asks
  // before it goes without it. Whether it went.
  leaveFor?: (go: () => void) => boolean;
  // Just before the editor is left, to keep its Undo and Revert.
  onLeave?: () => void;
  // For tests, where a page can't be left.
  open?: (href: string) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const href = viewAsHref(VISITOR_ID, `/b/${encodeURIComponent(boardId)}`);
  const go = () =>
    void leaveFor(() => {
      onLeave?.();
      open(href);
    });
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  const settled = leaving && save !== "saving";
  useEffect(() => {
    if (!settled) return;
    // Once, when the save it waited for has settled.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLeaving(false);
    goRef.current();
  }, [settled]);
  return (
    <a
      href={href}
      data-saves-first
      onClick={(e) => {
        rememberViewAsFrom(`/b/${encodeURIComponent(boardId)}?edit=1`);
        // A new tab is the browser's to open.
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        if (save === "saving") setLeaving(true);
        else go();
      }}
      className={`${buttonClasses("ghost", "sm")} inline-flex shrink-0 items-center self-start whitespace-nowrap`}
    >
      {leaving ? "Saving first…" : "View as a visitor"}
    </a>
  );
}
