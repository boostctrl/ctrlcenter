import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginRequest, readPublicConfig } from "@/lib/api-auth";
import { clientKey, pruneRateLimit, rateLimit, refundRateLimit } from "@/lib/rate-limit";
import { fetchStory, mayFetch, readStory, storyCard } from "@/lib/story";

// The article of a story someone has opened, whose feed carries only a
// summary (#1435, #1437): the server fetches the story's page from its site,
// and answers with the text a page may show, or why there's none
// (lib/story.ts's StoryText). A browser names the feed card and the story by
// its id, never an address.
//
// This is the one place an article is fetched from, and four things have to
// hold: the card is one this viewer reads stories from, an admin set it to
// fetch articles, the viewer's permission set lets them, and they haven't
// asked for too many. A POST, so no link, picture or page made ready ahead of
// time starts one, and only this site's own pages can send it.
const MAX_FETCHES = 30;
const WINDOW_MS = 10 * 60_000;
const bodySchema = z.object({ feed: z.string(), story: z.string() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const pub = await readPublicConfig(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  // One answer for a card that isn't theirs, isn't set to, or isn't there.
  const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!parsed.success) return missing();
  const { feed, story } = parsed.data;
  const card = storyCard(pub, feed);
  if (!card || !mayFetch(card, pub.access)) return missing();

  // What's here already, or fetched in the last day, isn't a fetch.
  const known = await readStory(card, story, true);
  if ("missing" in known) return missing();
  const text = known.story.text;
  if (!("none" in text) || text.none !== "canFetch") return answer(text);

  pruneRateLimit();
  const key = clientKey(request, "article");
  const limit = rateLimit(key, MAX_FETCHES, WINDOW_MS);
  if (!limit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  const fetched = await fetchStory(card, story);
  // One turned away while others are fetched can be asked for again.
  if (fetched && "none" in fetched && fetched.none === "busy") refundRateLimit(key);
  return fetched ? answer(fetched) : missing();
}

// Who may have it depends on who asks.
const answer = (text: object) => NextResponse.json(text, { headers: { "Cache-Control": "private, no-store" } });
