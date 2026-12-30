import { useFavorites, useMyDashboard } from "../PrefsProvider";

// A place's note, at the end of its line in the menu and the phone's
// sheet: My board's "Only you" (#643), and for an admin a board only admins
// see, or an empty one (#1343). `unlessPinned`: one whose Favorites are all it
// has is empty for whoever has none pinned, and `pinned`, if anything, for
// whoever has some.
export default function PlaceNote({ note, unlessPinned = false, pinned }: { note: string; unlessPinned?: boolean; pinned?: string }) {
  return unlessPinned ? <UnlessPinned note={note} pinned={pinned} /> : <Note note={note} />;
}

function UnlessPinned({ note, pinned }: { note: string; pinned?: string }) {
  const { favorites } = useFavorites();
  const { hiddenApps } = useMyDashboard();
  const said = favorites.every((id) => hiddenApps.has(id)) ? note : pinned;
  return said ? <Note note={said} /> : null;
}

function Note({ note }: { note: string }) {
  return (
    <span className="ml-auto shrink-0 rounded-full border border-fg/15 px-2 py-0.5 text-[0.6875rem] font-medium text-ink-60">
      {/* Read as "My board, Only you". */}
      <span className="sr-only">, </span>
      {note}
    </span>
  );
}
