import type { ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { hostOf } from "@/lib/log";
import SitePage, { BackLink, PrevNext } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import { SiteLink } from "@/components/SiteHref";
import StoryHeader, { type StoryHead } from "@/components/reading/StoryHeader";
import { Picture } from "@/components/reading/Story";

// A story read in the app (#1430): its title, where it's from, and its text in
// a column narrow enough to read, with the stories either side of it in its
// feed at the end. `children` is the text (components/reading/ArticleBody.tsx),
// made of the few elements lib/article.ts allows and never of HTML; with none,
// the page says so and leads to the original.

export const storyHref = (card: string, story: string): string => `/reading/${encodeURIComponent(card)}/${encodeURIComponent(story)}`;

type Beside = { id: string; title: string } | null;
export type StoryOnPage = StoryHead & {
  // Its lead picture through this server, when its text shows none.
  picture?: string;
  // The language its feed says it's in.
  lang?: string;
  // What the feed says of it, for when that's all there is.
  summary?: string;
  // Its text is longer than what's kept of it.
  cut?: boolean;
  newer: Beside;
  older: Beside;
};

export default function StoryPage({
  card,
  story,
  now,
  bar,
  children,
}: {
  // The feed card it's read from, by id.
  card: string;
  story: StoryOnPage;
  now: number;
  bar: ReactNode;
  children?: ReactNode;
}) {
  const { url, feed, picture, lang, summary, cut } = story;
  const link = (beside: Beside) => beside && { href: storyHref(card, beside.id), title: beside.title };
  const original = (label: string) => (
    <a href={url} target="_blank" rel="noreferrer" className={buttonClasses("primary", "sm")}>
      {label}
    </a>
  );
  return (
    <SitePage width="text" bar={bar}>
      {/* A column of some seventy letters, all of it: the pictures and the way
          to the next story too. */}
      <div className="flex max-w-[40rem] flex-col gap-6 sm:gap-8">
        {/* By its key, so the next story starts afresh: read, and marked so. */}
        <StoryHeader key={story.key} story={story} lang={lang} now={now} whole={Boolean(children)} />
        {picture && <Picture src={picture} dim={false} lead={{ big: true, from: feed }} eager className="aspect-[2/1] w-full rounded-[var(--surface-radius-inner)]" />}
        {children ? (
          <article className="page-sheet story-text" lang={lang} dir="auto">
            {children}
          </article>
        ) : (
          summary && (
            <p className="page-sheet story-text" lang={lang} dir="auto">
              {summary}
            </p>
          )
        )}
        {!children ? (
          <EmptyState title="Its text isn't in its feed" action={url && original("Open the original")}>
            {url ? "The feed has only a summary of it. The whole story is on its own site." : "The feed has only a summary of it, and doesn't say where the rest is."}
          </EmptyState>
        ) : (
          cut && (
            <EmptyState title="There's more of this story" action={url && original(`Read the rest on ${hostOf(url)}`)}>
              It&apos;s longer than what&apos;s kept here.
            </EmptyState>
          )
        )}
        <PrevNext label="Next and previous stories" previous={link(story.newer)} next={link(story.older)} />
      </div>
    </SitePage>
  );
}

// A story that can't be shown: gone from its feed, which keeps only its latest,
// or in one that can't be read just now. `here` is this page's own address.
export function NoStory({ missing, here, bar }: { missing: "feed" | "story"; here: string; bar: ReactNode }) {
  const back = (
    <SiteLink href="/reading" className={buttonClasses(missing === "story" ? "primary" : "ghost", "sm")}>
      Open Reading
    </SiteLink>
  );
  return (
    <SitePage width="text" bar={bar}>
      <BackLink href="/reading">Reading</BackLink>
      {missing === "story" ? (
        <EmptyState as="h1" title="This story isn't in its feed any more" action={back}>
          A feed lists only its latest stories, and CtrlCenter keeps no others.
        </EmptyState>
      ) : (
        <EmptyState
          as="h1"
          title="Couldn't read this story's feed"
          action={
            <>
              {/* The page asked for afresh. */}
              <SiteLink href={here} prefetch={false} className={buttonClasses("primary", "sm")}>
                Try again
              </SiteLink>
              {back}
            </>
          }
        >
          Its site didn&apos;t answer just now.
        </EmptyState>
      )}
    </SitePage>
  );
}
