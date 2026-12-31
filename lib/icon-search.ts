// What a search of the icon sets finds (#1418), for the admin's icon picker.
// Its words can come in any order, together or apart, whatever the icon's own
// are: "light bulb" finds lightbulb, and "3d printer" finds printer-3d.
import { ICON_SETS } from "./icon-sets";

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Whether letters typed together are some of a name's words, in any order
// ("3dprinter"), the last of them perhaps only begun.
const spells = (typed: string, words: string[]): boolean =>
  typed === "" || words.some((w, i) => w.startsWith(typed) || (typed.startsWith(w) && spells(typed.slice(w.length), words.filter((_, j) => j !== i))));

const NONE = 5;

// How well a name's words answer those typed: 0 for the name itself, in any
// order; 1 for one that starts so; 2 for one with words that do; 3 with what
// else the icon goes by (`also`); and 4 for one with them anywhere in it.
function rank(words: string[], typed: string[], also: string[] = []): number {
  const whole = words.join("");
  const q = typed.join("");
  if (whole === q || (whole.length === q.length && spells(q, words))) return 0;
  if (whole.startsWith(q)) return 1;
  const begun = (among: string[]) => typed.every((t) => among.some((w) => w.startsWith(t)));
  if (begun(words) || spells(q, words)) return 2;
  if (also.length > 0 && begun([...words, ...also])) return 3;
  return typed.every((t) => whole.includes(t)) ? 4 : NONE;
}

// Whether a search finds an image of the admin's own, by its file's name.
export function findsName(name: string, query: string): boolean {
  const typed = wordsOf(query);
  return typed.length > 0 && rank(wordsOf(name), typed) < NONE;
}

// What a set's icons go by beside their names, as its list has it: words by
// name ("washing-machine": "laundrette laundry washer"). An icon made from
// another ("washing-machine-off") goes by that one's too, and the list doesn't
// say so again.
export type AlsoKnown = Readonly<Record<string, string>>;

// A set's names taken apart, kept as long as its list is: some 7,000 of them,
// at each letter typed.
type Taken = { name: string; words: string[]; also: string[] };
const taken = new WeakMap<string[], Taken[]>();

function takenApart(names: string[], also: AlsoKnown): Taken[] {
  let list = taken.get(names);
  if (!list) {
    list = names.map((name) => {
      const words = name.split("-");
      return { name, words, also: words.flatMap((_, i) => also[words.slice(0, i + 1).join("-")]?.split(" ") ?? []) };
    });
    taken.set(names, list);
  }
  return list;
}

// A set's icons a search finds, the likeliest first, and of those alike the
// plainest ("printer-alert" before "printer-3d-nozzle"). It can start with the
// set's own letters, as the icon field has them ("mdi-printer") or as Home
// Assistant does ("mdi:printer"), and then it's for that set alone.
export function iconMatches(names: string[], prefix: string, query: string, also: AlsoKnown = {}): string[] {
  const asked = query.trim().toLowerCase().replace(/[\s:]+/g, "-");
  const said = ICON_SETS.find((set) => set.prefix && asked.startsWith(set.prefix));
  if (said && said.prefix !== prefix) return names.filter((name) => name.startsWith(asked));
  const rest = said ? asked.slice(prefix.length) : asked;
  if (!rest) return names;
  const typed = wordsOf(rest);
  if (typed.length === 0) return [];
  return takenApart(names, also)
    .map((icon) => ({ ...icon, rank: rank(icon.words, typed, icon.also) }))
    .filter((icon) => icon.rank < NONE)
    .sort((a, b) => a.rank - b.rank || a.words.length - b.words.length)
    .map((icon) => icon.name);
}
