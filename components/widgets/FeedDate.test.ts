import { describe, it, expect } from "vitest";
import { feedDateLabel } from "./FeedDate";

describe("a feed story's date", () => {
  // #851: 7:58 PM on Dec 7 in Chicago is 01:58 on Dec 8 in UTC.
  it("is the reader's day, not UTC's", () => {
    const ms = Date.parse("2026-12-08T01:58:00Z");
    expect(feedDateLabel(ms, "America/Chicago")).toBe("Dec 7");
    expect(feedDateLabel(ms, "Europe/Berlin")).toBe("Dec 8");
  });
});
