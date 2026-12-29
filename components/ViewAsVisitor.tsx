"use client";

import { useEffect, useState } from "react";
import { VISITOR_ID, rememberViewAsFrom, viewAsHref } from "@/lib/what-they-see";
import { buttonClasses } from "@/lib/buttons";
import type { SaveState } from "./admin/useAutosave";

const leaveTo = (href: string) => window.location.assign(href);

// From the layout editor to its board as someone who isn't signed in gets it
// (#1206), with View as. A change still being saved is saved first, and one
// that couldn't be is tried again, or the page would show the board from
// before it and the change would be lost; if it still can't, the editor
// stays open, where its error is. A plain link, not the router's: Back from
// there loads the editor anew, where the router brought back the layout it
// first had, for the next change to save over the newer one.
export default function ViewAsVisitor({
  boardId,
  save,
  saveNow,
  onLeave,
  open = leaveTo,
}: {
  boardId: string;
  save: SaveState;
  // Tries a save that failed again.
  saveNow?: () => void;
  // Just before the editor is left, to keep its Undo and Revert.
  onLeave?: () => void;
  // For tests, where a page can't be left.
  open?: (href: string) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const href = viewAsHref(VISITOR_ID, `/b/${encodeURIComponent(boardId)}`);
  const go = leaving && save !== "saving";
  useEffect(() => {
    if (!go) return;
    // Once, when the save it waited for has settled.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLeaving(false);
    if (save === "error") return;
    onLeave?.();
    open(href);
  }, [go, save, open, onLeave, href]);
  return (
    <a
      href={href}
      data-saves-first
      onClick={(e) => {
        rememberViewAsFrom(`/b/${encodeURIComponent(boardId)}?edit=1`);
        // A new tab is the browser's to open.
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (save !== "saving" && save !== "error") return onLeave?.();
        e.preventDefault();
        if (save === "error") saveNow?.();
        setLeaving(true);
      }}
      className={`${buttonClasses("ghost", "sm")} inline-flex shrink-0 items-center self-start whitespace-nowrap`}
    >
      {leaving ? "Saving first…" : "View as a visitor"}
    </a>
  );
}
