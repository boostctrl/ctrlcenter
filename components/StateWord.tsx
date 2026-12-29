import { STATE_WORDS, type State } from "@/lib/status-style";

// A state in a word, in its color (#833): the pill of the pill style, and
// what every other mark but a dot has beside it when an app isn't simply up,
// so that color is never the only sign. `tag` puts it on the top edge of the
// card it's in, over the border, where it takes no room from what's in it.
// `word`: another for it, where the state isn't the app's own check's (#1231).
export default function StateWord({ state, word = STATE_WORDS[state], tag = false }: { state: State; word?: string; tag?: boolean }) {
  return (
    <span aria-hidden className={`state-word state-is-${state} ${tag ? "state-word-tag" : ""}`}>
      {word}
    </span>
  );
}
