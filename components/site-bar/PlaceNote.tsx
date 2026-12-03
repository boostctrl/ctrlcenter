// A place's note, at the end of its line in the menu and the phone's
// sheet: My board's "Only you" (#643).
export default function PlaceNote({ note }: { note: string }) {
  return (
    <span className="ml-auto shrink-0 rounded-full border border-fg/15 px-2 py-0.5 text-[0.6875rem] font-medium text-ink-60">
      {/* Read as "My board, Only you". */}
      <span className="sr-only">, </span>
      {note}
    </span>
  );
}
