import { describe, expect, it } from "vitest";
import { nearest } from "./near";

// What a misspelled setting was probably meant to be (#1459).
describe("nearest", () => {
  const known = ["title", "timezone", "openApps", "url", "id", "on"];
  it("knows a word by one slip of the keyboard", () => {
    for (const [word, meant] of [
      ["tittle", "title"],
      ["titel", "title"],
      ["ttle", "title"],
      ["titla", "title"],
      ["itle", "title"],
      ["titles", "title"],
      ["ulr", "url"],
      ["Title", "title"],
      ["open_apps", "openApps"],
      ["time-zone", "timezone"],
    ])
      expect(nearest(word, known), word).toBe(meant);
  });

  it("knows a longer one by two that starts the same, and the closest of several", () => {
    const more = ["boards", "bookmarks", "visibility", "widgets", "integrations", "integration"];
    for (const [word, meant] of [
      ["bordes", "boards"],
      ["visiblity", "visibility"],
      ["visiblty", "visibility"],
      ["visibiltiy", "visibility"],
      ["wigdet", "widgets"],
      ["integrationz", "integrations"],
      ["intergration", "integration"],
    ])
      expect(nearest(word, more), word).toBe(meant);
    for (const word of ["cordes", "bosses", "visual", "hidden"]) expect(nearest(word, more), word).toBeNull();
  });

  it("makes nothing of two slips in a short one, or of a word of two letters", () => {
    for (const word of ["titttle", "tilte1", "later", "timer", "ur", "ib", "in", "", "subtitle"]) expect(nearest(word, known), word).toBeNull();
  });
});
