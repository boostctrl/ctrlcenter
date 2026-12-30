import { describe, expect, it } from "vitest";
import { PLACES_KEEP, parsePlaces, placeAt, placeOf, rememberPlace, type StoryPlaces } from "./story-place";

// Where a reader has got to in a story (#1433).
describe("a place in a story", () => {
  it("is the block at the line being read, and how far into it", () => {
    const blocks = [
      { top: -500, bottom: -100 },
      { top: -80, bottom: 120 },
      { top: 140, bottom: 400 },
    ];
    expect(placeAt(blocks, 20)).toEqual({ block: 1, into: 0.5 });
    // In the space over the third.
    expect(placeAt(blocks, 130)).toEqual({ block: 2, into: 0 });
    expect(placeAt(blocks, 400)).toBeNull();
    expect(placeAt([], 0)).toBeNull();
  });

  it("is kept for the last stories, not by their links, and let go at the end", () => {
    let places: StoryPlaces = [];
    for (let n = 0; n < PLACES_KEEP + 5; n++) places = rememberPlace(places, `https://news.example/${n}`, { block: n, into: 1 / 3 });
    expect(places).toHaveLength(PLACES_KEEP);
    expect(JSON.stringify(places)).not.toContain("news.example");
    expect(placeOf(places, "https://news.example/4")).toBeNull();
    expect(placeOf(places, "https://news.example/5")).toEqual({ block: 5, into: 0.33 });
    // One read again is the newest, once.
    places = rememberPlace(places, "https://news.example/5", { block: 9, into: 0 });
    expect(places).toHaveLength(PLACES_KEEP);
    expect(places.at(-1)!.slice(1)).toEqual([9, 0]);
    expect(placeOf(rememberPlace(places, "https://news.example/5", null), "https://news.example/5")).toBeNull();
  });

  it("is read back from the device, and nothing else there is", () => {
    const places = rememberPlace([], "a", { block: 3, into: 0.5 });
    expect(parsePlaces(JSON.stringify(places))).toEqual(places);
    for (const raw of [null, "", "{", "{}", "7", '[["a"],["a",-1,0],["a",1.5,0],["a",1,2],["a",1,null],[1,1,1],null]']) expect(parsePlaces(raw), String(raw)).toEqual([]);
  });
});
