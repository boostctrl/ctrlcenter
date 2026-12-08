// What the site's search looks through: every page, split at its headings,
// as plain words. Fetched the first time someone opens the search.
import { getCollection } from "astro:content";
import type { APIRoute } from "astro";
import { slugOf } from "../../scripts/to-markdown.mjs";

// A page's Markdown as the words a reader sees.
function words(markdown: string): string {
  return markdown
    .replace(/^import .*$/gm, " ")
    .replace(/^```.*$/gm, " ")
    .replace(/^:::.*$/gm, " ")
    .replace(/<[^>\n]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?[\s:|-]+\|\s*$/gm, " ")
    .replace(/[*`|#]|\\(?=[[\]_*`<>|\\])/g, " ")
    .replace(/(^|\s)_([^_\n]+)_/g, "$1$2")
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:!?)])(?=\s|$)/g, "$1")
    .trim();
}

const titleWords = (heading: string) => words(heading).trim();

export const GET: APIRoute = async () => {
  const docs = await getCollection("docs");
  const pages = docs
    // A missing page isn't one to find, nor is a licence's small print.
    .filter((d) => d.id !== "404" && d.id !== "project/licences")
    .map((d) => {
      const parts: { title: string; anchor: string; text: string }[] = [];
      const seen = new Map<string, number>();
      let fence = false;
      let part = { title: "", anchor: "", lines: [] as string[] };
      const push = () => parts.push({ title: part.title, anchor: part.anchor, text: words(part.lines.join("\n")) });
      for (const line of (d.body ?? "").split("\n")) {
        if (/^\s*```/.test(line)) fence = !fence;
        const heading = fence ? null : /^#{2,4} (.+)$/.exec(line);
        if (!heading) {
          part.lines.push(line);
          continue;
        }
        push();
        const title = titleWords(heading[1]);
        // A heading repeated on a page gets a number, as its anchor does.
        const slug = slugOf(title);
        const n = seen.get(slug) ?? 0;
        seen.set(slug, n + 1);
        part = { title, anchor: n === 0 ? slug : `${slug}-${n}`, lines: [] };
      }
      push();
      return {
        path: d.id === "index" ? "" : `${d.id}/`,
        title: d.data.title,
        description: d.data.description ?? "",
        parts: parts.filter((p) => p.title || p.text),
      };
    });
  return new Response(JSON.stringify(pages), { headers: { "content-type": "application/json" } });
};
