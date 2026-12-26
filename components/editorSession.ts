// The layout editor's Undo, Redo and Revert across a look at the board as a
// visitor (#1206): that's a page of its own, and coming back opened a new
// editor, with nothing to undo and Revert going back only as far as the
// look. Kept in the tab as the editor is left for it, and taken up when that
// board's editor next opens on the very layout it was left with; after a
// change made anywhere else, it's let go. Kept for Customize's Just for me
// (#1389), it's for this page alone: a reload ends Customize, and coming back
// to its editor afterwards started from that old session (#1389's review).
import { toSections } from "@/lib/layout";
import { valueText } from "@/lib/same-value";
import type { Device, EditableLayout } from "./useLayoutEditor";

export type EditorSession = {
  // What Revert goes back to.
  entry: EditableLayout;
  undo: EditableLayout[];
  redo: EditableLayout[];
  selected: string | null;
  // Where the page was; null when it stays on this page, scrolled as it is
  // now (Just for me, #1389's review).
  scroll: number | null;
  // Which screen was being arranged (#828).
  device?: Device;
};

const KEY = "ctrlcenter:editor-session";
// This page, until it's loaded again.
const PAGE = Math.random().toString(36).slice(2);

// A layout as text, whichever order its values are listed in: the page
// builds a row's from what's stored, the editor in the order they were set.
function sameAs({ sections, phone, areas, scale, gap, topGap }: EditableLayout): string {
  return valueText([toSections(sections), phone ?? null, areas ?? null, scale, gap, topGap]);
}

export function keepEditorSession(board: string, layout: EditableLayout, session: EditorSession, { thisPage = false } = {}): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ board, left: sameAs(layout), session, page: thisPage ? PAGE : undefined }));
  } catch {
    // No storage, or no room in it: coming back starts afresh.
    dropEditorSession();
  }
}

export function dropEditorSession(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {}
}

export function takeEditorSession(board: string, layout: EditableLayout): EditorSession | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as { board: string; left: string; session: EditorSession; page?: string } | null;
    dropEditorSession();
    return kept && kept.board === board && kept.left === sameAs(layout) && (!kept.page || kept.page === PAGE) ? kept.session : null;
  } catch {
    return null;
  }
}
