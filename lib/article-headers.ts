import type { ArticleElement, ArticleNode } from "./article";

// A story's tables with their headers marked (#1433), so a screen reader says
// which column and row a cell is in: the cells of a table's head, those its
// page made headers, and a first row it only set in bold; and what each heads.
// A table with none of these is left as it is: which of its cells head it would
// be a guess.
//
// Marked in the tree itself, as lib/article.ts finishes it.
export function markHeaders(nodes: readonly ArticleNode[]): void {
  for (const node of nodes) {
    if (typeof node === "string" || !node.children) continue;
    if (node.tag === "table") markTable(node);
    markHeaders(node.children);
  }
}

function markTable(table: ArticleElement): void {
  let first = true;
  for (const part of elements(table)) {
    for (const row of part.tag === "tr" ? [part] : elements(part)) {
      if (row.tag !== "tr") continue;
      const cells = elements(row);
      const said = cells.filter((c) => !isEmpty(c));
      // One bold cell on a row of its own is a title, not a header.
      const heads = part.tag === "thead" || (first && said.length > 1 && said.every((c) => c.tag === "th" || isBold(c)));
      first = false;
      for (const cell of cells) {
        // An empty one, in the corner say, heads nothing.
        if (heads) cell.tag = isEmpty(cell) ? "td" : "th";
        if (cell.tag === "th") cell.scope = heads ? "col" : "row";
      }
    }
  }
}

const elements = (node: ArticleElement): ArticleElement[] => (node.children ?? []).filter((n) => typeof n !== "string");
const isBlank = (n: ArticleNode) => typeof n === "string" && n.trim() === "";
const isEmpty = (cell: ArticleElement) => (cell.children ?? []).every(isBlank);
// Nothing in it but bold words.
function isBold(cell: ArticleElement): boolean {
  const inside = (cell.children ?? []).filter((n) => !isBlank(n));
  return inside.length > 0 && inside.every((n) => typeof n !== "string" && (n.tag === "strong" || (n.tag === "p" && isBold(n))));
}
