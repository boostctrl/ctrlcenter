import { describe, expect, it } from "vitest";
import { readingMinutes } from "./story-time";

// How long a story takes to read (#1433).
const of = (text: string) => readingMinutes([{ tag: "p", children: [text] }]);

describe("a story's reading time", () => {
  it("is by its words, wherever they are, and a minute at the least", () => {
    expect(of("")).toBe(1);
    expect(of("One two three.")).toBe(1);
    expect(of("word ".repeat(690))).toBe(3);
    const half = "l'été, it's well-known: 1,000 — ".repeat(58);
    expect(readingMinutes([{ tag: "blockquote", children: [{ tag: "p", children: [half, { tag: "em", children: [half] }] }] }, { tag: "hr" }])).toBe(2);
  });

  it("goes by characters where words aren't set apart", () => {
    expect(of("公園が再開した。".repeat(150))).toBe(4);
    expect(of("สวนสาธารณะเปิดแล้ว".repeat(128))).toBe(2);
    // Hangul has spaces.
    expect(of("공원이 다시 ".repeat(345))).toBe(3);
  });
});
