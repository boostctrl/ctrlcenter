"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { ArticleElement, ArticleNode } from "@/lib/article";
import { useEdgeFade } from "@/components/useEdgeFade";
import Larger from "./Larger";

// A story's text (#1429), drawn from the tree lib/article.ts makes of it, each
// element of it as a React element and every word as text. Never as HTML:
// `dangerouslySetInnerHTML` has no place in this file, and a test says so.
//
// An element that isn't named here draws nothing but its words, and only the
// attributes named here are ever set. A picture is drawn only from this
// server's own address for it (lib/story.ts gives it that), so a story can't
// send a reader's browser anywhere, and a link says nothing of where it was
// followed from.
//
// A table can be wider than the page and scrolls in a place of its own, as code
// does (.story-text, in app/globals.css). One that's cut off fades at that edge,
// as a table that ended between two columns looked like all of it, and the
// keyboard reaches it, to scroll it by its arrows.
const PICTURES = "/api/feed/picture?";

// A picture, in the room it will take: by its own size where the story gives it,
// and by a guess at one until it's here, for one that stands alone, so the
// words under it don't jump. One among words is most often a small one, a face
// or a badge, and gets none.
//
// One that can't be had is said in words, its own when it has some, where the
// browser drew a broken one.
//
// Pressed, it opens as large as the screen allows (#1523), but for one that's a
// link in the story: that goes where the story says it does.
const Figure = createContext<ArticleElement | null>(null);
const InLink = createContext(false);
function StoryPicture({ node, alone }: { node: ArticleElement; alone: boolean }) {
  const figure = useContext(Figure);
  const isLink = useContext(InLink);
  const [here, setHere] = useState(false);
  const [lost, setLost] = useState(false);
  if (lost) return alone ? <span data-lost="">{node.alt ? `A picture that couldn\u2019t be had: ${node.alt}` : "A picture that couldn\u2019t be had"}</span> : node.alt;
  const guess = alone && !here && !(node.width && node.height);
  const picture = (
    // eslint-disable-next-line @next/next/no-img-element -- a story's picture through this server, not known at build time
    <img
      // One that came before the page did fired its event with nobody
      // listening: it's found here. No width isn't enough to call it lost: a
      // drawing may have none, and so has one further down that isn't asked for
      // yet, which decode() waits for.
      ref={(img) => {
        if (!img?.complete) return;
        if (img.naturalWidth > 0) setHere(true);
        else
          img.decode().then(
            () => setHere(true),
            () => setLost(true)
          );
      }}
      src={node.src}
      alt={node.alt ?? ""}
      title={node.title}
      width={node.width}
      height={node.height}
      loading="lazy"
      decoding="async"
      data-guess={guess || undefined}
      data-alone={alone || undefined}
      onLoad={() => setHere(true)}
      onError={() => setLost(true)}
    />
  );
  if (isLink) return picture;
  const caption = figure && captionIn(figure);
  return (
    <Larger name={(figure && captionOf(figure)) || node.alt} alt={node.alt} caption={caption && <InLink value>{caption.children && <ArticleNodes nodes={caption.children} />}</InLink>}>
      {picture}
    </Larger>
  );
}

// What a figure is called (#1433): its caption's words, so a screen reader says
// what the picture is as it comes to it, and not only in words after it.
const MAX_NAME = 300;
const wordsOf = (node: ArticleNode): string => (typeof node === "string" ? node : (node.children ?? []).map(wordsOf).join(""));
const captionIn = (figure: ArticleElement) => figure.children?.find((n): n is ArticleElement => typeof n !== "string" && n.tag === "figcaption");
function captionOf(figure: ArticleElement): string | undefined {
  const caption = captionIn(figure);
  return (caption && wordsOf(caption).replace(/\s+/g, " ").trim().slice(0, MAX_NAME)) || undefined;
}

// Wide enough to show in the space at a column's end, too.
const FADE = 56;

function Wide({ code = false, children }: { code?: boolean; children: ReactNode }) {
  const { ref, onScroll, style, overflows } = useEdgeFade<HTMLDivElement & HTMLPreElement>(FADE);
  const own = { ref, onScroll, style, tabIndex: overflows ? 0 : undefined };
  return code ? (
    <pre {...own}>{children}</pre>
  ) : (
    <div {...own} data-wide="" role={overflows ? "group" : undefined} aria-label={overflows ? "Table" : undefined}>
      <table>{children}</table>
    </div>
  );
}

function Element({ node, alone }: { node: ArticleElement; alone: boolean }): ReactNode {
  const inside = node.children && <ArticleNodes nodes={node.children} />;
  const { tag: Tag } = node;
  switch (Tag) {
    case "a":
      return node.href && /^https?:\/\//.test(node.href) ? (
        <a href={node.href} title={node.title} target="_blank" rel="noreferrer">
          <InLink value>{inside}</InLink>
        </a>
      ) : (
        inside
      );
    case "img":
      return node.src?.startsWith(PICTURES) ? <StoryPicture node={node} alone={alone} /> : null;
    case "table":
      return <Wide>{inside}</Wide>;
    case "pre":
      return <Wide code>{inside}</Wide>;
    case "th":
    case "td":
      return (
        <Tag colSpan={node.colSpan} rowSpan={node.rowSpan} scope={Tag === "th" ? node.scope : undefined}>
          {inside}
        </Tag>
      );
    case "figure":
      return (
        <Tag aria-label={captionOf(node)}>
          <Figure value={node}>{inside}</Figure>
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
    case "ul":
    case "ol":
    case "li":
    case "figcaption":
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
  // Alone but for a caption, or the space around it.
  const alone = nodes.filter((n) => (typeof n === "string" ? n.trim() !== "" : n.tag !== "figcaption")).length === 1;
  return nodes.map((node, n) => (typeof node === "string" ? node : <Element key={n} node={node} alone={alone} />));
}

// The text alone, in no frame of its own: the story's page gives it one.
export default function ArticleBody({ nodes }: { nodes: readonly ArticleNode[] }) {
  return <ArticleNodes nodes={nodes} />;
}
