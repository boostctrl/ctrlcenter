// The pieces the help landing page and each topic's page share: the search
// box, the list of topics, the line that tells a non-admin where the admin
// guide is, and the project's own links.
import Link from "next/link";
import { HELP_GROUPS, helpHref, visibleTopics } from "@/lib/help-topics";

export const README = "https://github.com/boostctrl/ctrlcenter#readme";
export const ISSUES = "https://github.com/boostctrl/ctrlcenter/issues";

// A plain form: the results are the landing page's, rendered on the
// server, so it works without a script and the address can be shared.
export function HelpSearch({ query = "", compact = false }: { query?: string; compact?: boolean }) {
  return (
    <form action="/help" method="get" role="search" aria-label="Search help" className="w-full">
      <label
        className={`flex items-center gap-3 rounded-2xl border border-fg/15 bg-fg/[0.05] px-4 focus-within:border-fg/30 ${compact ? "h-10" : "h-13"}`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span className="sr-only">Search help</span>
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={100}
          placeholder={compact ? "Search help" : "Search help: quiet hours, passkeys, bangs…"}
          className={`min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-ink-50 ${compact ? "text-sm" : "text-[0.95rem]"}`}
        />
      </label>
    </form>
  );
}

// Every topic the viewer sees, by group, the current one marked.
export function TopicList({ isAdmin, current }: { isAdmin: boolean; current?: string }) {
  const topics = visibleTopics(isAdmin);
  return (
    <div className="flex flex-col gap-5 text-sm">
      <Link href="/help" className="text-ink-70 hover:text-fg">
        All of help
      </Link>
      {HELP_GROUPS.map((g) => {
        const inGroup = topics.filter((t) => t.group === g.id);
        if (inGroup.length === 0) return null;
        return (
          <div key={g.id} className="flex flex-col gap-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-[0.15em] text-ink-60 uppercase">{g.title}</p>
            {inGroup.map((t) =>
              t.id === current ? (
                <span key={t.id} aria-current="page" className="-mx-2.5 rounded-lg bg-fg/10 px-2.5 py-1.5 font-semibold text-fg">
                  {t.title}
                </span>
              ) : (
                <Link key={t.id} href={helpHref(t.id)} className="-mx-2.5 rounded-lg px-2.5 py-1.5 text-ink-70 transition-colors hover:bg-fg/5 hover:text-fg">
                  {t.title}
                </Link>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

// What a visitor or a member is told in the admin guide's place. The
// README is named to a visitor alone, who may be whoever runs the install,
// not yet signed in; a member isn't (#718).
export function AdminGuideNote({ signedIn }: { signedIn: boolean }) {
  return (
    <p className="text-sm text-ink-60">
      Running CtrlCenter? The admin guide shows here once you{" "}
      {signedIn ? (
        "sign in as an admin"
      ) : (
        <Link href="/login?next=/help" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
          sign in as an admin
        </Link>
      )}
      .
      {!signedIn && (
        <>
          {" "}
          Installing, upgrading and every environment variable are in the{" "}
          <a href={README} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
            project README
          </a>
          .
        </>
      )}
    </p>
  );
}

// The project's README and issues, at the foot of the help center: for
// whoever runs the install, so an admin's alone (#718).
export function ProjectLinks({ isAdmin }: { isAdmin: boolean }) {
  if (!isAdmin) return null;
  return (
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
  );
}
