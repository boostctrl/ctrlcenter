// The pieces the help landing page and each topic's page share: the search
// box, the list of topics, the line that tells a non-admin where the admin
// guide is, and the project's own links.
import Link from "next/link";
import { DOCS, ISSUES } from "@/lib/docs-site";
import { HELP_GROUPS, helpHref, visibleTopics } from "@/lib/help-topics";

export { ISSUES };

// A plain form: the results are the landing page's, rendered on the
// server, so it works without a script and the address can be shared.
// The search box lives in its own client file, to narrow as it's typed in.
export { HelpSearch } from "./HelpSearch";

// A line of the list is 44px tall where a finger presses it (#1309).
const TOPIC = "marks-chosen -mx-2.5 flex min-h-11 items-center rounded-lg px-2.5 py-1.5 md:not-pointer-coarse:min-h-0";

// Every topic the viewer sees, by group, the current one marked.
export function TopicList({ isAdmin, current }: { isAdmin: boolean; current?: string }) {
  const topics = visibleTopics(isAdmin);
  return (
    <div className="flex flex-col gap-5 text-sm">
      <Link href="/help" className="-my-3 flex min-h-11 items-center text-ink-70 hover:text-fg md:not-pointer-coarse:my-0 md:not-pointer-coarse:min-h-0">
        All of help
      </Link>
      {HELP_GROUPS.map((g) => {
        const inGroup = topics.filter((t) => t.group === g.id);
        if (inGroup.length === 0) return null;
        return (
          <div key={g.id} className="flex flex-col gap-0.5">
            <p className="mb-1 text-[11px] font-semibold tracking-[0.15em] text-ink-60 section-label">{g.title}</p>
            {inGroup.map((t) =>
              t.id === current ? (
                <span key={t.id} aria-current="page" className={`${TOPIC} bg-fg/10 font-semibold text-fg`}>
                  {t.title}
                </span>
              ) : (
                <Link key={t.id} href={helpHref(t.id)} className={`${TOPIC} text-ink-70 transition-colors hover:bg-fg/5 hover:text-fg`}>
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
// documentation is named to a visitor alone, who may be whoever runs the install,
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
          <a href={DOCS} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
            documentation
          </a>
          .
        </>
      )}
    </p>
  );
}

// The documentation and the project's issues, at the foot of the help center: for
// whoever runs the install, so an admin's alone (#718).
export function ProjectLinks({ isAdmin }: { isAdmin: boolean }) {
  if (!isAdmin) return null;
  return (
    <footer className="on-page flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-fg/10 pt-5 text-sm text-ink-60">
      <p>
        Installing, upgrading and every environment variable: the{" "}
        <a href={DOCS} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-85 underline underline-offset-2 hover:text-fg">
          documentation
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
