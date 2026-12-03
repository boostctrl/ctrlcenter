"use client";

import { useMyDashboard } from "@/components/PrefsProvider";
import Icon from "@/components/Icon";
import { buttonClasses } from "@/lib/buttons";
import FavoritesSection, { type YouApp } from "./FavoritesSection";
import { Row } from "./Row";

// A board this person can open, and a group of apps (an apps widget) on
// one, by name.
export type YouBoard = { id: string; name: string };
export type YouGroup = { id: string; name: string };

// A signed-in member's own dashboard (#643): where the site's address
// takes them, their favorites, and what they hid with Customize, each to
// show again. Only they see any of it.
export default function DashboardSection({ apps, boards, groups }: { apps: YouApp[]; boards: YouBoard[]; groups: YouGroup[] }) {
  const { start, setStart, hiddenApps, hiddenGroups, showApp, showGroup, showAll } = useMyDashboard();
  // Only what they can still see; a choice for something gone stays
  // stored, out of the way.
  const hiddenAppList = apps.filter((a) => hiddenApps.has(a.id));
  const hiddenGroupList = groups.filter((g) => hiddenGroups.has(g.id));
  const startId = start && boards.some((b) => b.id === start) ? start : "";

  return (
    <>
      {boards.length > 1 && (
        <Row label="Start board" hint="Where the site's address takes you. The others stay in the menu.">
          <select
            aria-label="Start board"
            value={startId}
            onChange={(e) => setStart(e.target.value || null)}
            className="accent-focus min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none sm:w-60"
          >
            <option value="">{boards[0].name} (the site&apos;s first)</option>
            {boards.slice(1).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Row>
      )}
      <FavoritesSection apps={apps} />
      <Row label="Hidden" hint="Apps and groups you hid from your dashboard with Customize." stacked>
        {hiddenAppList.length + hiddenGroupList.length === 0 ? (
          <p className="text-sm text-ink-60">Nothing hidden. Press Customize on your dashboard to hide an app or a group.</p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2" aria-label="Hidden from your dashboard">
              {hiddenGroupList.map((g) => (
                <li key={`group:${g.id}`} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fg/5 text-ink-60 ring-1 ring-fg/10" aria-hidden>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{g.name}</span>
                    <span className="block text-xs text-ink-55">A group of apps</span>
                  </span>
                  <button type="button" aria-label={`Show ${g.name}`} onClick={() => showGroup(g.id)} className={buttonClasses("ghost", "sm")}>
                    Show
                  </button>
                </li>
              ))}
              {hiddenAppList.map((a) => (
                <li key={`app:${a.id}`} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <Icon icon={a.icon} name={a.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{a.name}</span>
                    {a.subtitle && <span className="block truncate text-xs text-ink-55">{a.subtitle}</span>}
                  </span>
                  <button type="button" aria-label={`Show ${a.name}`} onClick={() => showApp(a.id)} className={buttonClasses("ghost", "sm")}>
                    Show
                  </button>
                </li>
              ))}
            </ul>
            <div>
              <button type="button" onClick={showAll} className={buttonClasses("ghost", "sm")}>
                Back to the site&apos;s layout
              </button>
            </div>
          </div>
        )}
      </Row>
    </>
  );
}
