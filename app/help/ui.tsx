// Shared bits of the help center's markup: the article's text, and the
// sections a topic is made of.
import React, { type ReactNode } from "react";
import Link from "next/link";

// Body paragraph: one readable column, a size up from the old cards.
export function P({ children }: { children: ReactNode }) {
  return <p className="text-[0.95rem] leading-7 text-ink-75">{children}</p>;
}

// A short keyboard-key chip.
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-fg/15 bg-fg/[0.06] px-1.5 py-0.5 font-mono text-xs text-ink-75">
      {children}
    </kbd>
  );
}

// A monospace inline snippet (bang keys, config values).
export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-fg/[0.06] px-1 py-0.5 font-mono text-[0.85em] text-ink-80">{children}</code>;
}

// A link that reads the same whether internal (Link) or external (<a>).
export function A({ href, external, children }: { href: string; external?: boolean; children: ReactNode }) {
  const className = "font-medium text-ink-85 underline underline-offset-2 hover:text-fg";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

// The bulleted lists in the topics.
export const LIST_CLASS = "flex list-disc flex-col gap-2 pl-5 text-[0.95rem] leading-7 text-ink-75 marker:text-ink-30";

// The numbered steps a section opens with: what to do, in order, before the
// details (#861). The site's Guide reads them as a Markdown list.
export const STEPS_CLASS = "flex list-decimal flex-col gap-2 pl-5 text-[0.95rem] leading-7 text-ink-75 marker:text-ink-50";

// The anchor of a section, from its title, so "On this page" and anyone
// sharing a link can point straight at it. Old /help#… links name the cards
// these sections came from the same way (#277).
export function helpAnchor(title: string): string {
  return title
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// One section of a topic, with its heading and anchor.
// `forAdmins`: what's in it is an admin's to do, so it's left out for anyone
// else (forReader).
export function Part({ title, children }: { title: string; forAdmins?: boolean; children: ReactNode }) {
  const id = helpAnchor(title);
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-8 flex-col gap-4">
      <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight text-ink-90">
        {title}
      </h2>
      {children}
    </section>
  );
}

// The Parts in a topic's tree, read off it for "On this page" and the
// search: its title, its anchor and its words. A static walk of the
// elements, so nothing renders twice and no list is kept by hand.
export function partsOf(tree: ReactNode): { id: string; title: string; text: string }[] {
  const out: { id: string; title: string; text: string }[] = [];
  const visit = (node: ReactNode) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!React.isValidElement<{ title?: string; children?: ReactNode }>(node)) return;
    if (node.type === Part && node.props.title) {
      out.push({ id: helpAnchor(node.props.title), title: node.props.title, text: textOf(node.props.children) });
      return;
    }
    visit(node.props.children);
  };
  visit(tree);
  return out;
}

// Words in a topic for everyone that only an admin can act on.
export function ForAdmins({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

// A topic's tree as this reader gets it: a member's Your account was mostly
// API tokens, restoring backups and Admin's own pages.
export function forReader(tree: ReactNode, isAdmin: boolean): ReactNode {
  if (isAdmin) return tree;
  const visit = (node: ReactNode): ReactNode => {
    if (Array.isArray(node)) return React.Children.map(node, visit);
    if (!React.isValidElement<{ forAdmins?: boolean; children?: ReactNode }>(node)) return node;
    if (node.type === ForAdmins || (node.type === Part && node.props.forAdmins)) return null;
    return node.props.children === undefined ? node : React.cloneElement(node, undefined, visit(node.props.children));
  };
  return visit(tree);
}

// A topic's tree with the links to `closed` pages as plain words (#1403):
// the Help names the calendar, Media and Reading pages to everyone, and
// someone who can't open one was sent to a page that isn't there for them.
export function withoutLinks(tree: ReactNode, closed: ReadonlySet<string>): ReactNode {
  if (closed.size === 0) return tree;
  const visit = (node: ReactNode): ReactNode => {
    if (Array.isArray(node)) return React.Children.map(node, visit);
    if (!React.isValidElement<{ href?: string; children?: ReactNode }>(node)) return node;
    if (node.type === A && node.props.href && closed.has(node.props.href)) return <strong>{node.props.children}</strong>;
    return node.props.children === undefined ? node : React.cloneElement(node, undefined, visit(node.props.children));
  };
  return visit(tree);
}

// The words in a tree: every string and number under it, as one line. A
// space between its pieces (two paragraphs mustn't run together), then none
// before a comma or a stop, which an inline <strong> would otherwise get.
export function textOf(node: ReactNode): string {
  const raw = (n: ReactNode): string => {
    if (typeof n === "string" || typeof n === "number") return String(n);
    if (Array.isArray(n)) return n.map(raw).join(" ");
    if (React.isValidElement<{ children?: ReactNode }>(n)) return raw(n.props.children);
    return "";
  };
  return raw(node)
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?)\]’”])/g, "$1")
    .replace(/([(\[‘“])\s+/g, "$1")
    .trim();
}
