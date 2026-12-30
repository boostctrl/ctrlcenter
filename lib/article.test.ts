import { describe, expect, it } from "vitest";
import { buildArticle, MAX_STEPS } from "./article";

// What building a story's text takes, in the steps it counts and never in
// time, which is the machine's as much as the story's.
const SIZE = 100_000;
const story = (open: string, depth: number, unit: string, size = SIZE) => {
  const start = `<${open}>`.repeat(depth);
  return buildArticle(start + unit.repeat(Math.floor((size - start.length) / unit.length)), "https://news.example/story");
};

describe("the steps a story's text takes", () => {
  it.each([
    ["blockquote", "&lt;"],
    ["table", "&lt;"],
    ["ul", "&lt;"],
    ["a href=/x", "&lt;"],
    ["b", "&lt;"],
    ["div", "&lt;"],
    ["blockquote", "<br>"],
    ["blockquote", "<td></td>"],
    ["ul", "<b>x</b>"],
  ])("are as many in 240 nested <%s> as in 20: %s", (open, unit) => {
    const deep = story(open, 240, unit).steps;
    expect(deep).toBeLessThan(story(open, 20, unit).steps * 1.5);
    expect(deep).toBeLessThan(MAX_STEPS);
  });

  it("are a few for each thing in an ordinary one", () => {
    const page = '<h2>A heading</h2><p>Some words, <b>bold</b> and <a href="/x">linked</a>.</p><ul><li>One</li><li>Two</li></ul><blockquote><p>Said.</p></blockquote>'.repeat(100);
    const { article, steps } = buildArticle(page, "https://news.example/story");
    expect(article.cut).toBeUndefined();
    expect(steps).toBeLessThan(100 * 100);
  });

  it("end the text where they run out, as its other caps do", () => {
    const { article, steps } = story("blockquote", 240, "&lt;", 3_000_000);
    expect(article.cut).toBe(true);
    expect(article.nodes).toHaveLength(1);
    expect(steps).toBeLessThan(MAX_STEPS + 100);
  });
});
