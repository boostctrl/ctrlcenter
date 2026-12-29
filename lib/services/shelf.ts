// What a media server says was added, as the household's Media page (#840)
// shows it: each item by its own name and year, an episode or a season by
// its show's, and where its artwork is on that server (a Plex artwork path,
// a Jellyfin item id), never the server's name or address.
// What there is to watch: never music, photos or home videos.
export type MediaShelfKind = "movie" | "show" | "episode" | "season";
export type ShelfItem = {
  id: string;
  kind: MediaShelfKind;
  name: string;
  year: number | null;
  // What's under the name: "S02E10 · Cold Harbor", "Season 2".
  detail: string;
  at: number | null;
  image: string | null;
};

// A library on a media server, to choose from (#1151): by its id there, which
// stays as it's renamed.
export type ShelfLibrary = { id: string; name: string };

// Libraries to choose from, with those of one name told apart (#1478): by
// what's in them ("Kids (films)", "Kids (shows)"), and with a number, in the
// server's order, where that's the same too.
type HeldLibrary = ShelfLibrary & { holds: "films" | "shows" | "films and shows" };
export function namedApart(found: HeldLibrary[]): ShelfLibrary[] {
  const name = (l: HeldLibrary) => l.name.trim().toLowerCase();
  return found.map((l) => {
    const namesakes = found.filter((x) => name(x) === name(l));
    if (namesakes.length === 1) return { id: l.id, name: l.name };
    const alike = namesakes.filter((x) => x.holds === l.holds);
    return { id: l.id, name: `${l.name} (${l.holds}${alike.length > 1 ? ` ${alike.indexOf(l) + 1}` : ""})` };
  });
}

// A title as it's shown. One a server never matched can be the file's own
// path, which is the server's business (#1151): its last part, without the
// extension.
export function shelfTitle(title: string): string {
  if (!/^(?:\/|\\\\|[a-z]:[\\/])/i.test(title)) return title;
  const parts = title.split(/[\\/]/).filter(Boolean);
  return parts.length < 2 ? title : parts.at(-1)!.replace(/\.[a-z0-9]{2,4}$/i, "");
}
