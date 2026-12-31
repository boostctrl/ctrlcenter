import { SiteLink } from "./SiteHref";
import { STATE_WORDS, type State } from "@/lib/status-style";

// A state in a word, in its color (#833): the pill of the pill style, and
// what every other mark but a dot has beside it when an app isn't simply up,
// so that color is never the only sign. `tag` puts it on the top edge of the
// card it's in, over the border, where it takes no room from what's in it.
// `word`: another for it, where the state isn't the app's own check's (#1231).
// `of`: the app it's of, whose status page it leads to (#1535).
export default function StateWord({ state, word = STATE_WORDS[state], tag = false, of }: { state: State; word?: string; tag?: boolean; of?: { id: string; name: string } }) {
  const look = `state-word state-is-${state} ${tag ? "state-word-tag" : ""}`;
  if (of)
    return (
      <StatusLink of={of} className={`${look} hover:underline`}>
        {word}
      </StatusLink>
    );
  return (
    <span aria-hidden className={look}>
      {word}
    </span>
  );
}

// An app's state as the way to its status page, where its tile opens an app
// that doesn't answer (#1535). Its reach goes down, off the app's name.
export function StatusLink({ of, className, children }: { of: { id: string; name: string }; className: string; children: string }) {
  return (
    <SiteLink href={`/status/${encodeURIComponent(of.id)}`} className={`accent-focus z-10 rounded outline-none before:absolute before:-inset-x-2 before:-top-1 before:-bottom-3 hover:decoration-current ${className}`}>
      {children}
      <span className="sr-only">: {of.name}&rsquo;s status</span>
    </SiteLink>
  );
}
