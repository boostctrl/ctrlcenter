"use client";

import type { RefObject } from "react";
import { buttonClasses } from "@/lib/buttons";
import type { StoryText as Text, Words } from "@/lib/story";
import { EmptyState } from "@/components/kit/states";
import ArticleBody from "./ArticleBody";
import Larger from "./Larger";
import { Picture } from "./Story";

// A story's text on its page (#1430), its lead picture over it, or why there's
// none and the way to the original.

const ALL_IT_HAS = "This is all its feed has";

// What's said of a text that isn't all of its story, or may not be, over it and
// under it. The first that's so, from the surest on. Of one that may be only
// its start, what's said is true either way.
type Missing = { above?: string; title: string; line: string; label: string };
function missingFrom({ article: { cut }, start }: Words, host: string): Missing | null {
  const above = "This isn't the whole story. The original has the rest.";
  if (cut) return { above, title: "There's more of this story", line: "It's longer than what's kept here.", label: `Read the rest on ${host}` };
  if (start === "surely") return { above, title: "There's more of this story", line: "This is all its feed has.", label: `Read the rest on ${host}` };
  return start ? { title: ALL_IT_HAS, line: "There may be more of it on its site.", label: `Read it on ${host}` } : null;
}

const pictured = (nodes: readonly unknown[]): boolean =>
  nodes.some((n) => typeof n === "object" && n !== null && ((n as { tag: string }).tag === "img" || pictured((n as { children?: unknown[] }).children ?? [])));

export default function StoryText({
  text,
  article,
  url,
  host,
  feed,
  picture,
  summary,
  lang,
}: {
  text: Text;
  // The text's own element, for who measures it.
  article: RefObject<HTMLElement | null>;
  url: string;
  // The original's site, by name.
  host: string;
  feed: string;
  picture?: string;
  summary?: string;
  // The language of the summary, when its feed says.
  lang?: string;
}) {
  const original = (label: string) => (
    <a href={url} target="_blank" rel="noreferrer" className={buttonClasses("primary", "sm")}>
      {label}
    </a>
  );
  const words = "article" in text ? text : null;
  const lead = picture && !(words && pictured(words.article.nodes)) && (
    // Its frame cuts it to a banner, so all of it is a press away too (#1523).
    <Larger as="div">
      <Picture src={picture} dim={false} lead={{ big: true, from: feed }} eager className="aspect-[2/1] w-full rounded-[var(--surface-radius-inner)]" />
    </Larger>
  );
  // What's under the text, or in its place: a line, and the way to the original.
  const end = (title: string, line: string, label = `Read it on ${host}`) => (
    <EmptyState title={title} action={url && original(label)}>
      {line}
    </EmptyState>
  );
  if (words) {
    const missing = missingFrom(words, host);
    return (
      <>
        {/* Under the button for the original (StoryHeader). */}
        {missing?.above && url && (
          <p data-missing className="on-page -my-2 text-sm text-ink-70 sm:-my-4">
            {missing.above}
          </p>
        )}
        {lead}
        <article ref={article} className="page-sheet story-text" lang={words.lang} dir={words.dir ?? "auto"}>
          <ArticleBody nodes={words.article.nodes} />
        </article>
        {missing && end(missing.title, url ? missing.line : "Its feed gives no address for it.", missing.label)}
      </>
    );
  }
  return (
    <>
      {lead}
      {summary && (
        <p className="page-sheet story-text" lang={lang} dir="auto">
          {summary}
        </p>
      )}
      {end(ALL_IT_HAS, "The rest is on its site.")}
    </>
  );
}
