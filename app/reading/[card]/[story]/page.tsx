import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { requirePage } from "@/lib/page-access";
import { storyCard, storyTitle } from "@/lib/story";
import { storyHref } from "@/lib/story-href";
import SiteBar from "@/components/site-bar/SiteBar";
import { StoryRoutePage } from "@/components/site-pages/StoryPage";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ card: string; story: string }> };

// Its own title, in a tab and in the browser's history: for whoever may read
// it, and otherwise the page's name alone.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { card: id, story } = await params;
  const card = storyCard(await readPublicConfig(), id);
  return { title: (card && (await storyTitle(card, story))) || "Reading" };
}

// A story of a feed card's, read in the app (#1430): for whoever may open the
// Reading page and has the card on it. For anyone else its address is one that
// was never there.
export default async function Story({ params }: Props) {
  const { card: id, story } = await params;
  const here = storyHref(id, story);
  const pub = await readPublicConfig();
  requirePage(pub, "readingPage", here);
  const card = storyCard(pub, id);
  if (!card) notFound();
  return <StoryRoutePage card={card} story={story} access={pub.access} here={here} bar={<SiteBar site={pub} current="reading" here={here} />} />;
}
