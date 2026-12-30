import { NextRequest, NextResponse } from "next/server";
import { readPublicConfig } from "@/lib/api-auth";
import { activeFeeds } from "@/lib/nav";
import { feedUrls } from "@/lib/schema";
import { fetchFeeds } from "@/lib/feed";
import { feedPicture, pictureId } from "@/lib/feed-picture";
import { READING_PER_FEED } from "@/lib/reading";
import { mayFetch, storyCard, storyPicture } from "@/lib/story";

// A story's picture on the reading page (#841), or on a feed card that
// shows them (#1228), through CtrlCenter: the
// browser names a feed widget and a picture's id, never an address. The
// widget has to be one this viewer can see (on a board they can open, as the
// page decides), and the picture one of its stories', from the feed the
// server already reads; lib/feed-picture.ts holds the fetch to public
// addresses and raster pictures. Anything else answers as missing, so a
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
    const found = card && (await storyPicture(card, story, params.get("p") ?? "", mayFetch(card, access)));
    return found ? answer(found.address, found.feeds, card.id) : missing();
  }
  const widget = activeFeeds(config, viewer).find((w) => w.id === params.get("feed") && ((w.reading === "shown" && access.can.has("readingPage")) || w.pictures));
  const id = params.get("p") ?? "";
  if (!widget || !/^[\w-]{1,64}$/.test(id)) return missing();
  const urls = feedUrls(widget);
  // The page's list of stories, then the card's own: with several feeds, one
  // of them not newest first, the shorter isn't always the longer's start.
  let image: string | undefined;
  for (const count of [READING_PER_FEED, widget.count]) {
    const feed = await fetchFeeds(urls, count).catch(() => null);
    image = feed?.items.find((i) => i.image && pictureId(i.image) === id)?.image;
    if (image) break;
  }
  return image ? answer(image, urls, widget.id) : missing();
}

async function answer(address: string, urls: string[], card: string) {
  const picture = await feedPicture(address, urls, card);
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
