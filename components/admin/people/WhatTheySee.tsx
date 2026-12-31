"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { buttonClasses } from "@/lib/buttons";
import { PERMISSIONS, type Permission } from "@/lib/schema/permissions";
import { forgetViewAsFrom, viewAsHref, whatTheySee, type Hidden, type Share, type WhatTheySee } from "@/lib/what-they-see";
import { useAdmin } from "../AdminContext";
import { Hint, fieldLabelClasses } from "../ui";
import { plural } from "./peopleView";
import { permissionList } from "./permissionsView";

// What an account's What they see (#786) is worked out from: the admin's
// copy of the boards, apps and bookmarks, so it follows the role and groups
// as they're being edited, and a change shows there at once.
export function useSeenSource(): Parameters<typeof whatTheySee>[0] {
  const { items, draft, groupsState } = useAdmin();
  return useMemo(
    () => ({ boards: draft.boards, widgets: draft.widgets, apps: items.apps, bookmarks: items.bookmarks, groups: groupsState.groups }),
    [draft.boards, draft.widgets, items.apps, items.bookmarks, groupsState.groups]
  );
}

// The line under the section's name while it's closed.
export function seesSummary(seen: WhatTheySee): string {
  if (seen.admin) return "Everything";
  // Short, for a tab beside the others: "2/3 boards · 10/17 apps · 4/6
  // bookmarks", the bookmarks too, which were left out (#958).
  return [
    `${seen.boards.length}/${plural(seen.boardTotal, "board")}`,
    seen.apps.total > 0 ? `${seen.apps.shown}/${plural(seen.apps.total, "app")}` : null,
    seen.bookmarks.total > 0 ? `${seen.bookmarks.shown}/${plural(seen.bookmarks.total, "bookmark")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

// What they don't get, by name, with who it's for instead (#958): "Not
// Vaultwarden, Paperless (admins only); Jellyfin (for family)".
export function hiddenLine(hidden: readonly Hidden[]): string {
  const byWhy = new Map<string, string[]>();
  for (const h of hidden) byWhy.set(h.why, [...(byWhy.get(h.why) ?? []), h.name]);
  return [...byWhy].map(([why, names]) => `${names.join(", ")} (${why})`).join("; ");
}

export default function WhatTheySeeSection({
  account,
  seen,
  enabled,
  heldForTwoFactor,
  saved,
  sees,
  tryOut,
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
  // What their permission sets give them (#1183).
  sees: readonly Permission[];
  // The role or groups being tried, with the way to keep them (#1195).
  tryOut?: ReactNode;
}) {
  if (seen.admin)
    return (
      <>
        {tryOut}
        <p className="text-sm text-ink-80">Admins see every board, app and bookmark, and run the admin portal.</p>
      </>
    );
  const not = PERMISSIONS.filter((p) => !sees.includes(p));
  return (
    <>
      {tryOut}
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
                    onClick={forgetViewAsFrom}
                    // 44px tall on a phone, a finger's target, and
                    // underlined, as a new account's chips, which lead
                    // nowhere yet, aren't (#958).
                    className="inline-flex min-h-11 items-center rounded-full bg-fg/5 px-2.5 py-0.5 text-sm text-ink-90 underline decoration-fg/30 underline-offset-2 hover:bg-fg/10 hover:decoration-current md:not-pointer-coarse:min-h-0"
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
        {/* Named, as hidden apps and bookmarks are (#958). */}
        {seen.hiddenBoards.length > 0 && <span className="text-xs text-ink-50">Not {hiddenLine(seen.hiddenBoards)}</span>}
      </div>
      <ByGroup title="Apps" share={seen.apps} />
      <ByGroup title="Bookmarks" share={seen.bookmarks} />
      {/* It's changed on the things themselves, many at a time, which nothing
          here said. */}
      {seen.apps.total + seen.bookmarks.total > 0 && (
        <p className="max-w-sm text-xs text-ink-50">
          To change who sees some of them, choose Select, then <em>Who sees them</em>, under{" "}
          <Link href="/admin/apps#your-apps" className="underline underline-offset-2 hover:text-ink-80">
            Apps
          </Link>{" "}
          or{" "}
          <Link href="/admin/bookmarks" className="underline underline-offset-2 hover:text-ink-80">
            Bookmarks
          </Link>
          . A card has <em>Who sees it</em> in its own settings: a service&apos;s card stays when its app is hidden.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <span className={fieldLabelClasses}>
          Permissions ({sees.length} of {PERMISSIONS.length})
        </span>
        <p className="max-w-sm text-sm text-ink-90">{permissionList(sees) || "Nothing more: an integration’s tile isn’t shown to them."}</p>
        {not.length > 0 && sees.length > 0 && <span className="text-xs text-ink-50">Not {permissionList(not)}</span>}
      </div>
      {account && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link href={viewAsHref(account.id)} onClick={forgetViewAsFrom} className={`${buttonClasses("ghost", "sm")} inline-flex items-center`}>
            View as {account.label}
          </Link>
          <span className="min-w-0 flex-1 basis-56 text-xs text-ink-50">
            {saved ? "Their boards as they see them, read-only." : "Save the role and groups first: View as shows what's stored."}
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
  // A heading they get none of isn't one of theirs: listed with "none" it
  // read as a heading they have (#958). Said apart, with what's under it.
  const theirs = share.groups.filter((g) => g.shown > 0);
  const notTheirs = share.groups.filter((g) => g.shown === 0);
  return (
    <div className="flex flex-col gap-1.5">
      <span className={fieldLabelClasses}>
        {title} ({share.shown} of {share.total}
        {hidden > 0 ? `, ${hidden} hidden from them` : ""})
      </span>
      {theirs.length > 0 && (
        <ul className="flex max-w-sm flex-col gap-1 text-sm">
          {theirs.map((g) => (
            <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
              <span className="truncate text-ink-90">{g.name}</span>
              <span className="text-right text-ink-80 even-figures">{g.shown === g.total ? `all ${g.total}` : `${g.shown} of ${g.total}`}</span>
              {/* What they don't get, by name (#786's try-out), and who
                  it's for instead (#958). */}
              {g.hidden.length > 0 && <span className="col-span-2 text-xs text-ink-50">Not {hiddenLine(g.hidden)}</span>}
            </li>
          ))}
        </ul>
      )}
      {notTheirs.map((g) => (
        <p key={g.id} className="max-w-sm text-xs text-ink-50">
          No {g.name} heading for them: {hiddenLine(g.hidden)}
        </p>
      ))}
    </div>
  );
}
