import { NextRequest, NextResponse } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { activeFeeds } from "@/lib/nav";
import { feedUrls } from "@/lib/schema";
import { feedOf, fetchFeeds, type FeedItem } from "@/lib/feed";
import { feedPicture, pictureId } from "@/lib/feed-picture";
import { READING_PER_FEED } from "@/lib/reading";
import { storyCard, storyPicture } from "@/lib/story";

// A story's picture on the reading page (#841), or on a feed card that
// shows them (#1228), through CtrlCenter: the
// browser names a feed widget and a picture's id, never an address. The
// widget has to be one this viewer can see (on a board they can open, as the
// page decides), and the picture one of its stories', from the feed the
// server already reads; lib/feed-picture.ts holds the fetch to public
// addresses, or that feed's own, and raster pictures. Anything else answers as missing, so a
// feed on a private board says nothing of itself to a visitor. A card that
// doesn't show them, kept off Reading or off its pictures there (#1147), has
// none to give: its pictures' addresses are never fetched. Nor does Reading
// itself for someone whose permission set hasn't it (#1183).
//
// A picture in a story's text (#1432) names its story too, by its id, and is
// looked for in that text alone: for whoever may read the story, which is the
// Reading page's to say, and not from a card kept off its pictures.
export async function GET(request: NextRequest) {
  const pub = await readPublicConfig(request);
  const { config, viewer, access } = pub;
  const params = request.nextUrl.searchParams;
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const story = params.get("story");
  if (story !== null) {
    const card = storyCard(pub, params.get("feed") ?? "");
    const named = card && (await storyPicture(card, story, params.get("p") ?? ""));
    return named ? answer(named.address, [named.story], card.id) : missing();
  }
  const widget = activeFeeds(config, viewer).find((w) => w.id === params.get("feed") && ((w.reading === "shown" && access.can.has("readingPage")) || w.pictures));
  const id = params.get("p") ?? "";
  if (!widget || !/^[\w-]{1,64}$/.test(id)) return missing();
  const urls = feedUrls(widget);
  // The page's list of stories, then the card's own: with several feeds, one
  // of them not newest first, the shorter isn't always the longer's start.
  for (const count of [READING_PER_FEED, widget.count]) {
    const feed = await fetchFeeds(urls, count).catch(() => null);
    const stories = feed?.items.filter((i) => i.image && pictureId(i.image) === id) ?? [];
    if (stories[0]?.image) return answer(stories[0].image, stories, widget.id);
  }
  return missing();
}

// `stories`: those that name it, whose own feeds say how far it's trusted.
async function answer(address: string, stories: FeedItem[], card: string) {
  const picture = await feedPicture(address, stories.flatMap((story) => feedOf(story) ?? []), card);
  if (!picture) return NextResponse.json({ error: "Couldn't fetch it" }, { status: 502 });
  return new NextResponse(Buffer.from(picture.bytes), {
    headers: {
      "Content-Type": picture.type,
      // Who may see it depends on who asks.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
