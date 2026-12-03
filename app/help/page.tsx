import type { Metadata } from "next";
import Link from "next/link";
import { readPublicConfig } from "@/lib/api-auth";
import PageNav from "@/components/PageNav";
import FloatingNav from "@/components/FloatingNav";
import { navPages } from "@/lib/nav";
import { HELP_GROUPS, helpHref, visibleTopics } from "@/lib/help-topics";
import { searchHelp, searchTerms } from "./search";
import { AdminGuideNote, HelpSearch, ISSUES, README } from "./HelpChrome";
import OldHelpAnchors from "./OldHelpAnchors";
import SiteBar from "@/components/site-bar/SiteBar";

export const metadata: Metadata = { title: "Help" };
export const dynamic = "force-dynamic";

// The help center's front door: a search box, the topics for everyone who
// opens the dashboard, and, for an admin, the admin guide grouped as the
// admin sidebar is. Each topic is a page of its own (/help/<topic>). With
// ?q=, the page lists what matches instead. One long page of every card
// before this (#277), thirteen screens tall; now a page per subject.

// One small mark per "Using" topic, drawn like the rest of the app's icons.
const MARKS: Record<string, string> = {
  "getting-around": "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5",
  favorites: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  pages: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  "your-account": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  privacy: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
};

export default async function HelpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [pub, params] = await Promise.all([readPublicConfig(), searchParams]);
  const { config: site, viewer } = pub;
  const isAdmin = viewer?.isAdmin === true;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const hits = query && searchTerms(query).length > 0 ? searchHelp(query, isAdmin) : null;
  const topics = visibleTopics(isAdmin);
  const nav = navPages(site, viewer);

  return (
    <>
      <SiteBar site={pub} current="help" here="/help" />
      <main id="main-content" className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-10 px-6 pt-12 pb-24 sm:px-10 md:pt-7">
        <div className="flex flex-col gap-5">
          <PageNav current="help" {...nav} />
          <div>
            <h1 className="text-4xl font-bold tracking-tight">Help</h1>
            <p className="mt-2 text-ink-60">How to use CtrlCenter{isAdmin ? ", and how to run it" : ""}.</p>
          </div>
          <div className="max-w-2xl">
            <HelpSearch query={query} />
          </div>
        </div>

        {hits ? (
          <section aria-labelledby="results" className="flex max-w-3xl flex-col gap-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="results" className="text-xl font-semibold">
                {hits.length === 0 ? "Nothing matches" : `${hits.length} ${hits.length === 1 ? "topic matches" : "topics match"}`}{" "}
                <span className="text-ink-60">&ldquo;{query}&rdquo;</span>
              </h2>
              <Link href="/help" className="text-sm text-ink-70 underline underline-offset-2 hover:text-fg">
                All of help
              </Link>
            </div>
            {hits.length === 0 && (
              <p className="text-sm text-ink-60">
                Try fewer or other words{isAdmin ? "" : ", or sign in as an admin to search the admin guide too"}.
              </p>
            )}
            <ol className="flex flex-col gap-4">
              {hits.map(({ topic, parts }) => (
                <li key={topic.id} className="glass-card flex flex-col gap-3 p-5">
                  <Link href={helpHref(topic.id)} className="text-base font-semibold text-ink-90 hover:underline">
                    {topic.title}
                  </Link>
                  <ul className="flex flex-col gap-2.5">
                    {parts.map((p) => (
                      <li key={p.id} className="text-sm">
                        <Link href={helpHref(topic.id, p.id)} className="font-medium text-ink-80 hover:underline">
                          {p.title}
                        </Link>
                        <p className="mt-0.5 text-ink-60">
                          {p.snippet.before}
                          {p.snippet.match && <mark className="rounded-sm bg-[color-mix(in_srgb,var(--accent-from)_30%,transparent)] text-fg">{p.snippet.match}</mark>}
                          {p.snippet.after}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <>
            <section aria-labelledby="using" className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="using" className="text-xl font-semibold">
                  Using CtrlCenter
                </h2>
                <p className="text-sm text-ink-60">For everyone who opens the dashboard.</p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {topics
                  .filter((t) => t.group === "using")
                  .map((t) => (
                    <li key={t.id}>
                      <Link href={helpHref(t.id)} className="glass-card flex h-full items-start gap-3.5 p-4 transition-colors hover:border-fg/25">
                        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--accent-from)_15%,transparent)] text-[color:var(--accent-from)]">
                          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d={MARKS[t.id] ?? MARKS.search} />
                          </svg>
                        </span>
                        <span className="flex flex-col gap-1">
                          <span className="font-semibold text-ink-90">{t.title}</span>
                          <span className="text-sm leading-snug text-ink-60">{t.line}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>

            {isAdmin ? (
              <section aria-labelledby="running" className="flex flex-col gap-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 id="running" className="text-xl font-semibold">
                    Running CtrlCenter
                  </h2>
                  <p className="text-sm text-ink-60">The admin guide, grouped as the admin portal&apos;s sidebar is. Shown because you&apos;re signed in as an admin.</p>
                </div>
                <div className="glass-card grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-3">
                  {HELP_GROUPS.filter((g) => g.forAdmins).map((g) => (
                    <div key={g.id} className="flex flex-col gap-2">
                      <h3 className="text-[11px] font-semibold tracking-[0.15em] text-ink-60 uppercase">{g.title}</h3>
                      <ul className="flex flex-col gap-2">
                        {topics
                          .filter((t) => t.group === g.id)
                          .map((t) => (
                            <li key={t.id}>
                              <Link href={helpHref(t.id)} className="group flex flex-col">
                                <span className="font-medium text-ink-85 group-hover:underline">{t.title}</span>
                                <span className="text-xs leading-snug text-ink-55">{t.line}</span>
                              </Link>
                            </li>
                          ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <AdminGuideNote signedIn={viewer !== null} readme={false} />
            )}
          </>
        )}

        <footer className="flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-fg/10 pt-5 text-sm text-ink-60">
          <p>
            Installing, upgrading and every environment variable: the{" "}
            <a href={README} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
              project README
            </a>
            .
          </p>
          <p>
            Something wrong or missing?{" "}
            <a href={ISSUES} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
              Open an issue
            </a>
            .
          </p>
        </footer>
        <OldHelpAnchors />
      </main>
      {site.settings.settingsButton && <FloatingNav {...nav} />}
    </>
  );
}
