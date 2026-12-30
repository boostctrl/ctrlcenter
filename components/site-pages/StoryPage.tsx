import type { ReactNode } from "react";
import type { PublicConfig } from "@/lib/api-auth";
import { buttonClasses } from "@/lib/buttons";
import { hostOf } from "@/lib/log";
import { READING_WAIT_MS } from "@/lib/reading";
import { mayFetch, readStory, type Story, type storyCard } from "@/lib/story";
import { storyHref } from "@/lib/story-href";
import { within } from "@/lib/within";
import SitePage, { BackLink, PrevNext } from "@/components/kit/SitePage";
import { EmptyState } from "@/components/kit/states";
import { SiteLink } from "@/components/SiteHref";
import StoryHeader from "@/components/reading/StoryHeader";
import StoryText from "@/components/reading/StoryText";

// A story read in the app (#1430): its title, where it's from, and its text in
// a column narrow enough to read, with the stories either side of it in its
// feed at the end.
//
// `card` is one this viewer reads stories from (lib/story.ts's storyCard), and
// `bar` the site bar, or nothing under View as (#948). Its feed is waited for
// as long as the Reading page waits for one.
export async function StoryRoutePage({
  card,
  story,
  access,
  here,
  bar,
}: {
  card: NonNullable<ReturnType<typeof storyCard>>;
  // Its id, as the address has it.
  story: string;
  access: PublicConfig["access"];
  // This page's own address on the site.
  here: string;
  bar: ReactNode;
}) {
  const answer = await within(readStory(card, story, mayFetch(card, access)), READING_WAIT_MS);
  if (answer.late) return <NoStory missing="feed" here={here} bar={bar} />;
  if ("missing" in answer.value) return <NoStory missing={answer.value.missing} here={here} bar={bar} />;
  return <StoryPage card={card.id} story={answer.value.story} now={new Date().getTime()} bar={bar} />;
}

export default function StoryPage({ card, story, now, bar }: { card: string; story: Story; now: number; bar: ReactNode }) {
  const { text, newer, older, ...head } = story;
  const { id, key, url } = head;
  const link = (beside: Story["newer"]) => beside && { href: storyHref(card, beside.id), title: beside.title };
  return (
    <SitePage width="text" bar={bar}>
      {/* A column of some seventy letters, all of it: the pictures and the way
          to the next story too. By the story's key, so the next one starts
          afresh: read, marked so, and with a text of its own. */}
      <div key={key} className="flex max-w-[40rem] flex-col gap-6 sm:gap-8">
        <StoryHeader story={head} lang={"article" in text ? text.lang : undefined} now={now} />
        <StoryText card={card} id={id} given={text} url={url} host={url && hostOf(url)} feed={story.feed} picture={story.picture} summary={story.summary} />
        <PrevNext label="Next and previous stories" previous={link(newer)} next={link(older)} />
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
