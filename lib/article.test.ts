import { describe, expect, it } from "vitest";
import { buildArticle, MAX_STEPS, type ArticleNode } from "./article";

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

// A formula is math of the browser's, or a drawing: neither is had here, so
// it's in the words it was written in, in the line it stood in.
describe("a formula in a story", () => {
  const text = (html: string) => {
    const flat = (nodes: readonly ArticleNode[]): string => nodes.map((n) => (typeof n === "string" ? n : n.tag === "code" ? `\`${flat(n.children ?? [])}\`` : n.tag === "img" ? `[${n.alt}]` : flat(n.children ?? []))).join("");
    return buildArticle(html, "https://news.example/story").article.nodes.map((n) => flat([n]));
  };
  const math = (inside: string, attrs = "") => `<math ${attrs}><semantics><mrow>${inside}</mrow></semantics></math>`;
  it.each([
    ["a drawing in an <object>", '<object class="latex-math" type="image/svg+xml" data="/n.svg">N</object>', "N"],
    ["one written in TeX", '<object type="image/svg+xml" data="/n.svg">\\(x^2\\)</object>', "`x^2`"],
    ["a picture whose words are the formula", '<img src="/n.svg" alt="{\\displaystyle a_{n}}">', "`a_{n}`"],
    ["math with its source beside it", `<span class="katex"><span class="katex-mathml">${math('<mi>x</mi><annotation encoding="application/x-tex">\\sqrt{x}</annotation>')}</span><span class="katex-html" aria-hidden="true">x\u200b</span></span>`, "`\\sqrt{x}`"],
    ["math with its source as its name", math("<msup><mi>x</mi><mn>2</mn></msup>", 'alttext="{\\displaystyle x^{2}}"'), "`x^{2}`"],
    ["math whose letters say it", math("<mi>a</mi> <mo>=</mo> <mn>4</mn>"), "a=4"],
    ["math that says nothing without its form", math("<mfrac><mn>1</mn><mn>2</mn></mfrac>"), "[formula]"],
  ])("is in its line: %s", (_, html, said) => {
    expect(text(`<p>Take ${html} of them.</p>`)).toEqual([`Take ${said} of them.`]);
  });

  it("is a line of its own where it stood alone", () => {
    expect(text(`<p>So:</p><object class="math" type="image/svg+xml" data="/n.svg">\\[x[n]=\\sum a_k\\]</object><p>That's all.</p>`)).toEqual(["So:", "`x[n]=\\sum a_k`", "That's all."]);
  });

  it("isn't any other picture in an <object>, or what plays there", () => {
    expect(text('<p>One</p><object type="image/png" data="/map.png"><p>The harbor from above</p></object><p>Two</p>')).toEqual(["One", "[The harbor from above]", "Two"]);
    expect(text('<p>One</p><object data="https://play.example/1"><p>Get a newer browser</p></object>')).toEqual(["One", "See what\u2019s shown here on news.example"]);
  });
});
