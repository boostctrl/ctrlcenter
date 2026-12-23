import { expect, it } from "vitest";
import { MAX_FEED_CARDS, MAX_WIDGET_INSTANCES, capReached } from "@/lib/schema";

it("says when a site has all the widgets of a kind it can, or in all (#1241)", () => {
  const list = (n: number, type: string) => Array.from({ length: n }, () => ({ type }));
  expect(capReached(list(MAX_FEED_CARDS - 1, "feed"), "feed")).toBeNull();
  expect(capReached(list(MAX_FEED_CARDS, "feed"), "feed")).toBe("All 8 RSS feed cards a site can have are in use.");
  expect(capReached(list(MAX_FEED_CARDS, "feed"), "note")).toBeNull();
  expect(capReached(list(MAX_WIDGET_INSTANCES, "note"), "feed")).toBe("All 100 widgets a site can have, on all its boards together, are in use.");
});
