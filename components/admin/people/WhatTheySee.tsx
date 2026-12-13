"use client";

import Link from "next/link";
import { useMemo } from "react";
import { buttonClasses } from "@/lib/buttons";
import { viewAsHref, whatTheySee, type Share, type WhatTheySee } from "@/lib/what-they-see";
import { useAdmin } from "../AdminContext";
import { Hint, fieldLabelClasses } from "../ui";
import { plural } from "./peopleView";

// What an account's What they see (#786) is worked out from: the admin's
// copy of the boards, apps and bookmarks, so it follows the role and groups
// as they're being edited, and a change shows there at once.
export function useSeenSource(): Parameters<typeof whatTheySee>[0] {
  const { items, draft, groupsState } = useAdmin();
  return useMemo(
    () => ({ boards: draft.boards, apps: items.apps, bookmarks: items.bookmarks, groups: groupsState.groups }),
    [draft.boards, items.apps, items.bookmarks, groupsState.groups]
  );
}

// The line under the section's name while it's closed.
export function seesSummary(seen: WhatTheySee): string {
  if (seen.admin) return "Everything";
  // Short, for a tab beside the others: "2/3 boards · 10/17 apps".
  return [`${seen.boards.length}/${plural(seen.boardTotal, "board")}`, seen.apps.total > 0 ? `${seen.apps.shown}/${plural(seen.apps.total, "app")}` : null]
    .filter(Boolean)
    .join(" · ");
}

export default function WhatTheySeeSection({
  account,
  seen,
  enabled,
  heldForTwoFactor,
  saved,
}: {
  // Null for an account not added yet, which has nothing to view as.
  account: { id: string; label: string } | null;
  seen: WhatTheySee;
  enabled: boolean;
  // Two-factor required and not set up: signing in takes them to their
  // account page and nowhere else, until it is (#449).
  heldForTwoFactor: boolean;
  // Whether the role and groups shown are stored: View as reads what is.
  saved: boolean;
}) {
  if (seen.admin) return <p className="text-sm text-ink-80">Admins see every board, app and bookmark, and run this admin.</p>;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className={fieldLabelClasses}>
          Boards they can open ({seen.boards.length} of {seen.boardTotal})
        </span>
        {seen.boards.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {seen.boards.map((b) =>
              // Each opens in View as, once they're there to view as.
              account && saved ? (
                <li key={b.id}>
                  <Link
                    href={viewAsHref(account.id, `/b/${encodeURIComponent(b.id)}`)}
                    className="inline-block rounded-full bg-fg/5 px-2.5 py-0.5 text-sm text-ink-90 underline-offset-2 hover:bg-fg/10 hover:underline"
                  >
                    {b.name}
                  </Link>
                </li>
              ) : (
                <li key={b.id} className="rounded-full bg-fg/5 px-2.5 py-0.5 text-sm text-ink-90">
                  {b.name}
                </li>
              )
            )}
          </ul>
        ) : (
          <p className="text-sm text-ink-80">None. Signing in, they&apos;re told nothing is shared with them yet.</p>
        )}
      </div>
      <ByGroup title="Apps" share={seen.apps} />
      <ByGroup title="Bookmarks" share={seen.bookmarks} />
      {account && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link href={viewAsHref(account.id)} className={`${buttonClasses("ghost", "sm")} inline-flex items-center`}>
            View as {account.label}
          </Link>
          <span className="min-w-0 flex-1 basis-56 text-xs text-ink-50">
            {saved ? "Their boards as they see them, read-only." : "Saving the role and groups first: View as shows what's stored."}
          </span>
        </div>
      )}
      {heldForTwoFactor && (
        <Hint>Two-factor is required and they haven&apos;t set it up: until they do, signing in takes them to their account page and nowhere else.</Hint>
      )}
      {!enabled && <Hint>The account is disabled: this is what they&apos;d see once it&apos;s enabled again.</Hint>}
    </>
  );
}

function ByGroup({ title, share }: { title: string; share: Share }) {
  if (share.total === 0) return null;
  const hidden = share.total - share.shown;
  return (
    <div className="flex flex-col gap-1.5">
      <span className={fieldLabelClasses}>
        {title} ({share.shown} of {share.total}
        {hidden > 0 ? `, ${hidden} hidden from them` : ""})
      </span>
      <ul className="flex max-w-sm flex-col gap-1 text-sm">
        {share.groups.map((g) => (
          <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
            <span className={`truncate ${g.shown === 0 ? "text-ink-50" : "text-ink-90"}`}>{g.name}</span>
            <span className={`text-right tabular-nums ${g.shown === 0 ? "text-ink-50" : "text-ink-80"}`}>
              {g.shown === g.total ? `all ${g.total}` : g.shown === 0 ? "none" : `${g.shown} of ${g.total}`}
            </span>
            {/* What they don't get, by name (#786's try-out). */}
            {g.hidden.length > 0 && <span className="col-span-2 text-xs text-ink-50">Not {g.hidden.join(", ")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
