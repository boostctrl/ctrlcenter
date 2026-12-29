import { useFavorites } from "../PrefsProvider";

// A place's note, at the end of its line in the menu and the phone's
// sheet: My board's "Only you" (#643), and for an admin a board only admins
// see, or an empty one (#1343). `unlessPinned`: one whose Favorites are all it
// has is empty for whoever has none pinned.
export default function PlaceNote({ note, unlessPinned = false }: { note: string; unlessPinned?: boolean }) {
  return unlessPinned ? <UnlessPinned note={note} /> : <Note note={note} />;
}

function UnlessPinned({ note }: { note: string }) {
  const { favorites } = useFavorites();
  return favorites.length === 0 ? <Note note={note} /> : null;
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
