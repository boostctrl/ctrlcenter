import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readPublicConfig } from "@/lib/api-auth";
import { buttonClasses } from "@/lib/buttons";
import { helpGroup, helpHref, helpTopic, topicVisible, visibleTopics } from "@/lib/help-topics";
import { TOPIC_BODIES } from "../topics";
import { navPages } from "@/lib/nav";
import { forReader, partsOf, withoutLinks } from "../ui";
import { AdminGuideNote, HelpSearch, TopicList } from "../HelpChrome";
import SiteBar from "@/components/site-bar/SiteBar";
import SitePage, { Crumbs, PageHeader, PrevNext } from "@/components/kit/SitePage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ topic: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const topic = helpTopic((await params).topic);
  return { title: topic ? `${topic.title} · Help` : "Help" };
}

// One topic of the help center (#277): its words in one readable column,
// the topics beside it, and what is on this page. An admin topic shows its
// words to an admin alone; anyone else is told where the admin guide is.
export default async function HelpTopicPage({ params }: Params) {
  const topic = helpTopic((await params).topic);
  if (!topic) notFound();
  const pub = await readPublicConfig();
  const { viewer } = pub;
  const isAdmin = viewer?.isAdmin === true;
  const group = helpGroup(topic.group);
  const visible = topicVisible(topic, isAdmin);
  // The pages this reader can't open are named without a link.
  const nav = navPages(pub.config, viewer, pub.access);
  const closed = new Set((["weather", "status", "calendar", "media", "reading"] as const).filter((page) => !nav[page]).map((page) => `/${page}`));
  const tree = visible ? withoutLinks(forReader(TOPIC_BODIES[topic.id](), isAdmin), closed) : null;
  const parts = visible ? partsOf(tree) : [];
  const topics = visibleTopics(isAdmin);
  const at = topics.findIndex((t) => t.id === topic.id);
  const prev = at > 0 ? topics[at - 1] : null;
  const next = at >= 0 && at < topics.length - 1 ? topics[at + 1] : null;

  return (
    <SitePage bar={<SiteBar site={pub} current="help" here={`/help/${topic.id}`} />}>
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-12">
        {/* The topics: beside the article on a wide screen, folded above it
            on a narrow one. */}
        <aside aria-label="Help topics" className="flex flex-col gap-5 lg:sticky lg:top-8 lg:w-60 lg:shrink-0">
          <HelpSearch compact />
          <details className="page-control group rounded-xl border border-fg/10 lg:hidden">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm">
              <span className="min-w-0">
                <span className="text-ink-60">{group.title} · </span>
                <span className="font-semibold">{topic.title}</span>
              </span>
              <span className="shrink-0 text-xs text-ink-60 group-open:hidden">All topics</span>
              <span className="hidden shrink-0 text-xs text-ink-60 group-open:inline">Close</span>
            </summary>
            <div className="border-t border-fg/10 px-4 py-4">
              <TopicList isAdmin={isAdmin} current={topic.id} />
            </div>
          </details>
          <nav aria-label="All help topics" className="page-sheet hidden lg:block">
            <TopicList isAdmin={isAdmin} current={topic.id} />
          </nav>
        </aside>

        <article className="flex min-w-0 flex-1 flex-col gap-8 lg:max-w-[46rem]">
          <PageHeader
            title={topic.title}
            intro={topic.line}
            above={<Crumbs trail={[{ label: "Help", href: "/help" }, { label: group.title }]} />}
            actions={
              visible &&
              topic.admin && (
                <Link href={topic.admin.href} className={buttonClasses("primary")}>
                  Open {topic.admin.label} in the admin
                </Link>
              )
            }
          />

          {/* Folded here where there's no room for it beside the words. */}
          {parts.length > 1 && (
            <details className="page-control group rounded-xl border border-fg/10 xl:hidden">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm">
                <span className="font-semibold">On this page</span>
                <span className="shrink-0 text-xs text-ink-60 group-open:hidden">{parts.length} sections</span>
                <span className="hidden shrink-0 text-xs text-ink-60 group-open:inline">Close</span>
              </summary>
              <nav aria-label="On this page" className="flex flex-col border-t border-fg/10 px-4 py-2 text-sm">
                {parts.map((p) => (
                  <a key={p.id} href={`#${p.id}`} className="flex min-h-11 items-center text-ink-70 hover:text-fg hover:underline">
                    {p.title}
                  </a>
                ))}
              </nav>
            </details>
          )}

          {visible ? (
            <div className="page-sheet flex flex-col gap-10">{tree}</div>
          ) : (
            <div className="glass-card flex flex-col gap-3 p-6">
              <p className="font-semibold">This topic is part of the admin guide.</p>
              <AdminGuideNote signedIn={viewer !== null} />
            </div>
          )}

          <PrevNext
            label="Next and previous topics"
            previous={prev && { href: helpHref(prev.id), title: prev.title }}
            next={next && { href: helpHref(next.id), title: next.title }}
          />
        </article>

        {parts.length > 1 && (
          <nav aria-label="On this page" className="hidden xl:sticky xl:top-8 xl:ml-auto xl:block xl:w-52 xl:shrink-0">
            <div className="page-sheet flex flex-col gap-2 text-sm">
              <p className="mb-1 text-[11px] font-semibold tracking-[0.15em] text-ink-60 section-label">On this page</p>
              {parts.map((p) => (
                <a key={p.id} href={`#${p.id}`} className="text-ink-70 hover:text-fg hover:underline">
                  {p.title}
                </a>
              ))}
            </div>
          </nav>
        )}
      </div>
    </SitePage>
  );
}
