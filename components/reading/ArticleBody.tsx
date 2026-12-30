import type { ReactNode } from "react";
import type { ArticleElement, ArticleNode } from "@/lib/article";

// A story's text (#1429), drawn from the tree lib/article.ts makes of it, each
// element of it as a React element and every word as text. Never as HTML:
// `dangerouslySetInnerHTML` has no place in this file, and a test says so.
//
// An element that isn't named here draws nothing but its words, and only the
// attributes named here are ever set. A picture is drawn only from this
// server's own address for it (lib/story.ts gives it that), so a story can't
// send a reader's browser anywhere, and a link says nothing of where it was
// followed from.
const PICTURES = "/api/feed/picture?";

function Element({ node }: { node: ArticleElement }): ReactNode {
  const inside = node.children && <ArticleNodes nodes={node.children} />;
  const { tag: Tag } = node;
  switch (Tag) {
    case "a":
      return node.href && /^https?:\/\//.test(node.href) ? (
        <a href={node.href} title={node.title} target="_blank" rel="noreferrer">
          {inside}
        </a>
      ) : (
        inside
      );
    case "img":
      return node.src?.startsWith(PICTURES) ? (
        // eslint-disable-next-line @next/next/no-img-element -- a story's picture through this server, not known at build time
        <img src={node.src} alt={node.alt ?? ""} title={node.title} width={node.width} height={node.height} loading="lazy" decoding="async" />
      ) : null;
    case "th":
    case "td":
      return (
        <Tag colSpan={node.colSpan} rowSpan={node.rowSpan}>
          {inside}
        </Tag>
      );
    case "br":
    case "hr":
      return <Tag />;
    case "p":
    case "h2":
    case "h3":
    case "h4":
    case "blockquote":
    case "pre":
    case "ul":
    case "ol":
    case "li":
    case "figure":
    case "figcaption":
    case "table":
    case "caption":
    case "thead":
    case "tbody":
    case "tfoot":
    case "tr":
    case "strong":
    case "em":
    case "s":
    case "code":
    case "sub":
    case "sup":
    case "q":
      return <Tag>{inside}</Tag>;
    default:
      return inside;
  }
}

function ArticleNodes({ nodes }: { nodes: readonly ArticleNode[] }): ReactNode {
  return nodes.map((node, n) => (typeof node === "string" ? node : <Element key={n} node={node} />));
}

// The text alone, in no frame of its own: the story's page gives it one.
export default function ArticleBody({ nodes }: { nodes: readonly ArticleNode[] }) {
  return <ArticleNodes nodes={nodes} />;
}
