import type { ComponentProps, ReactNode, Ref } from "react";
import Link from "next/link";
import { SiteLink } from "@/components/SiteHref";

// The frame of the household's pages (#1426): what's under the site bar on
// Status, the calendar, My account, the Help and the rest, and the heading
// each opens with. They were laid out seven ways, so a title began 40px from
// the left on one and 176px on the next. It has no hook of its own, so a page
// drawn on the server and one that isn't (error.tsx) both use it.

// A page's width and side margins, the site bar's and a board's too: what's
// at the left of one is at the left of them all.
export const PAGE_COLUMN = "mx-auto w-full max-w-8xl px-6 sm:px-10";

// How far a page's content goes across that: all of it, or a column of words
// and short rows, which a wide screen would stretch into lines too long to
// read. Both start at the same place.
export type PageWidth = "full" | "text";

const STACK = "flex flex-col gap-6 sm:gap-8";

export default function SitePage({
  bar = null,
  width = "full",
  children,
}: {
  // The site bar, or nothing where the page has none: under View as (#948),
  // which draws its own, and on the page for an error.
  bar?: ReactNode;
  width?: PageWidth;
  children: ReactNode;
}) {
  return (
    <>
      {bar}
      <main id="main-content" tabIndex={-1} className={`${PAGE_COLUMN} ${STACK} min-h-screen pt-12 pb-24 md:pt-7`}>
        {width === "full" ? children : <div className={`${STACK} w-full max-w-3xl`}>{children}</div>}
      </main>
    </>
  );
}

// A page's heading: its title, in the one size they all have, with a line on
// what the page is for, what's pressed there at the right, a picture at the
// left, and the way back over it. `children` go under the title where a line
// of words isn't enough: an account's badges, the Help's search.
export function PageHeader({
  title,
  intro,
  icon,
  above,
  actions,
  titleRef,
  children,
}: {
  title: ReactNode;
  intro?: ReactNode;
  icon?: ReactNode;
  // A BackLink, or Crumbs.
  above?: ReactNode;
  actions?: ReactNode;
  // For a page that puts the focus on its title as it opens.
  titleRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  return (
    <header>
      {above}
      {/* The buttons go under the title once it would be left less than a
          phone's width beside them. */}
      <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-4 ${above ? "mt-1" : "mt-3"}`}>
        <div className="flex min-w-0 flex-[1_1_20rem] items-center gap-3 sm:gap-4">
          {icon}
          <div className="min-w-0 flex-1">
            <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="on-page-plain text-3xl font-bold outline-none [overflow-wrap:anywhere]">
              {title}
            </h1>
            {intro && <p className="on-page mt-1 max-w-prose text-pretty text-ink-60">{intro}</p>}
            {children}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}

// The way back up from a page that's under another (#917): the site bar's
// entry isn't on every screen, and View as has no bar, where it stays under
// View as.
export function BackLink({ href, children, onNavigate }: Pick<ComponentProps<typeof SiteLink>, "href" | "children" | "onNavigate">) {
  return (
    <SiteLink href={href} onNavigate={onNavigate} className="on-page -ml-0.5 inline-flex min-h-11 items-center gap-1.5 pr-2 text-sm text-ink-60 hover:text-ink-90 md:not-pointer-coarse:min-h-0">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
      {children}
    </SiteLink>
  );
}

// Where a page is, from the top down, as an article of the Help says. One
// with no address of its own is a heading there, not a page.
export function Crumbs({ trail }: { trail: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="on-page pb-1.5 text-sm text-ink-60">
      {trail.map(({ label, href }, i) => (
        <span key={label}>
          {i > 0 && (
            <span aria-hidden className="mx-1.5 text-ink-40">
              /
            </span>
          )}
          {href ? (
            <Link href={href} className="hover:text-fg hover:underline">
              {label}
            </Link>
          ) : (
            label
          )}
        </span>
      ))}
    </nav>
  );
}

// At the end of a page that's one of a run (a topic of the Help, a story of a
// feed): the one before it and the one after, by their titles. `as` is a link
// of the page's own to draw them with, where following one says more.
export function PrevNext({ label, previous, next, as: Go = SiteLink }: { label: string; previous?: Beside | null; next?: Beside | null; as?: typeof SiteLink }) {
  if (!previous && !next) return null;
  const link = "flex min-h-11 min-w-0 flex-1 basis-32 flex-col [overflow-wrap:anywhere] hover:underline md:not-pointer-coarse:min-h-0";
  const half = (said: string, to: Beside | null | undefined, rel: "prev" | "next", side: string) =>
    to ? (
      <Go href={to.href} rel={rel} className={`${link} ${side}`}>
        <span className="text-xs text-ink-60">
          {said}
          {to.from && `, from ${to.from}`}
        </span>
        {/* The "…" of a cut one has its own room past the edge: at the end of a
            line set to the right, it was cut off itself. */}
        <span className="-mr-[1em] line-clamp-3 pr-[1em] font-medium text-ink-85">{to.title}</span>
      </Go>
    ) : (
      <span className="flex-1 basis-32" />
    );
  return (
    <nav aria-label={label} className="on-page flex gap-6 border-t border-fg/10 pt-5 text-sm">
      {half("Previous", previous, "prev", "")}
      {half("Next", next, "next", "text-right")}
    </nav>
  );
}
// `from`: what it's in, where that isn't the same for all of the run.
export type Beside = { href: string; title: string; from?: string };
