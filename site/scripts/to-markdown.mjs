// A Help topic's React tree as Markdown. The topics are plain functions of
// plain elements (app/help/ui.tsx), so each component is called for what it
// renders, and what's left is the handful of HTML elements below. Anything
// else stops the build: a topic that starts using one needs a line here.
import { marked } from "./markdown-escape.mjs";

const isElement = (n) => n !== null && typeof n === "object" && "type" in n && "props" in n;

// A heading's anchor, as Astro writes it (github-slugger).
export const slugOf = (title) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

export function toMarkdown(tree, { Part, link = (href) => href, onPart = () => {} }) {
  const inline = (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (typeof n === "string" || typeof n === "number") return marked(String(n).replace(/\s+/g, " "));
    if (Array.isArray(n)) return n.map(inline).join("");
    if (!isElement(n)) throw new Error(`The Help holds something this can't read: ${String(n)}`);
    const { type, props } = n;
    if (typeof type === "function") return inline(type(props));
    if (typeof type === "symbol") return inline(props.children);
    const kids = () => inline(props.children);
    // Markdown's marks must touch the words they mark.
    const wrap = (mark) => {
      const text = kids();
      const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
      return words ? `${before}${mark}${words}${mark}${after}` : text;
    };
    switch (type) {
      case "strong":
        return wrap("**");
      case "em":
        // Not "_", which can't end in the middle of a word.
        return wrap("*");
      case "code":
        return `\`${plain(props.children)}\``;
      case "kbd":
        return `<kbd>${kids()}</kbd>`;
      case "span":
        return props.className?.includes("font-mono") ? `\`${plain(props.children)}\`` : kids();
      case "div":
      case "p":
        return kids();
      case "br":
        return " ";
      case "a": {
        const href = link(props.href);
        return href === null ? `**${kids().replaceAll("**", "")}**` : `[${kids()}](${href})`;
      }
      default:
        throw new Error(`The Help uses <${type}>, which to-markdown.mjs doesn't know.`);
    }
  };

  // Text with no Markdown of its own, for code.
  const plain = (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return n.map(plain).join("");
    if (isElement(n)) return plain(n.props.children);
    return String(n).replace(/\s+/g, " ");
  };

  const block = (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return [];
    if (Array.isArray(n)) return n.flatMap(block);
    if (typeof n === "string") return n.trim() ? [inline(n).trim()] : [];
    const { type, props } = n;
    if (type === Part) {
      onPart(props.title);
      return [`## ${marked(props.title)}`, ...block(props.children)];
    }
    if (typeof type === "function") return block(type(props));
    if (typeof type === "symbol" || type === "section") return block(props.children);
    if (type === "ul" || type === "ol") {
      const items = [props.children].flat(Infinity).flatMap((c) => (Array.isArray(c) ? c : [c])).filter(isElement);
      const text = (li) => {
        // A key beside what it does, laid out as two columns.
        if (li.props.className?.includes("flex")) return [li.props.children].flat().map((c) => inline(c).trim()).filter(Boolean).join(": ");
        return inline(li.props.children).trim();
      };
      return [items.map((li, i) => `${type === "ol" ? `${i + 1}.` : "-"} ${text(li)}`).join("\n")];
    }
    // A row of chips (the search bangs): a line of them.
    if (type === "div") {
      const parts = block(props.children);
      return props.className?.includes("flex-wrap") ? [parts.join(" · ")] : parts;
    }
    return [inline(n).trim()].filter(Boolean);
  };

  return block(tree).join("\n\n");
}
