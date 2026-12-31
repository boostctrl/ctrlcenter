"use client";

import { useState } from "react";
import { pressAway } from "@/components/handFocus";
import { useFavorites, useMyDashboard } from "@/components/PrefsProvider";
import Icon from "@/components/Icon";
import { buttonClasses } from "@/lib/buttons";
import { andList } from "@/lib/format";
import { Row } from "./Row";

export type AccountApp = { id: string; name: string; subtitle: string; icon: string };

export const ICON_BUTTON =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-fg/10 text-ink-70 transition-colors hover:bg-fg/10 hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent pointer-coarse:h-11 pointer-coarse:w-11";

const ADD = "add-favorite";

export function Glyph({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

// Your favorites (#638): the apps you pinned, shown in each board's
// Favorites card, wherever the board has it (#1041),
// in this order. Pin one from its card on the dashboard, or add it here.
// `label` names its row: "Favorites" inside Your dashboard; for a visitor,
// whose section is itself called Favorites, something else (#1066).
export default function FavoritesSection({ apps, label = "Favorites" }: { apps: AccountApp[]; label?: string }) {
  const { favorites, toggleFavorite, orderFavorites } = useFavorites();
  const { hiddenApps } = useMyDashboard();
  const [adding, setAdding] = useState("");
  const byId = new Map(apps.map((a) => [a.id, a]));
  // Only the apps this person can see; a pin for one that's gone or hidden
  // from them stays stored, out of the way. Nor one they hid, which is
  // under Hidden (#1056: one pinned on another device as it was hidden here
  // was listed in both): its pin stays stored, out of sight, and it's a
  // favorite again once it's shown, which a line under the list says. Nor is one
  // offered to add till then.
  const pinned = favorites.filter((id) => byId.has(id) && !hiddenApps.has(id));
  const away = favorites.flatMap((id) => (hiddenApps.has(id) && byId.get(id)?.name) || []);
  const rest = apps.filter((a) => !favorites.includes(a.id) && !hiddenApps.has(a.id));
  const move = (i: number, by: number) => {
    const next = [...pinned];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    orderFavorites(next);
  };

  return (
    <>
      <Row label={label} hint="Shown in this order in each board's Favorites card. Pin one from its card on your dashboard, or add it here." stacked>
        {pinned.length === 0 ? (
          <p className="text-sm text-ink-60">{away.length > 0 ? "None of the apps you pinned are on show." : "No favorites pinned."}</p>
        ) : (
          <ol className="flex flex-col gap-2" aria-label="Your favorites">
            {pinned.map((id, i) => {
              const app = byId.get(id)!;
              return (
                <li key={id} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <Icon icon={app.icon} name={app.name} size={32} className="icon-toned" />
                  <span className="min-w-0 flex-1">
                    {/* Two lines each beside the buttons, a long word broken (#984, #1065). */}
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{app.name}</span>
                    {app.subtitle && (
                      <span className="line-clamp-2 text-xs text-ink-55 [overflow-wrap:anywhere]">{app.subtitle}</span>
                    )}
                  </span>
                  <button type="button" aria-label={`Move ${app.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className={ICON_BUTTON}>
                    <Glyph d="M12 19V5M5 12l7-7 7 7" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${app.name} down`}
                    disabled={i === pinned.length - 1}
                    onClick={() => move(i, 1)}
                    className={ICON_BUTTON}
                  >
                    <Glyph d="M12 5v14M19 12l-7 7-7-7" />
                  </button>
                  <button type="button" aria-label={`Unpin ${app.name}`} onClick={(e) => pressAway(e.currentTarget, 'button[aria-label^="Unpin "]', () => toggleFavorite(id), () => document.getElementById(ADD))} className={ICON_BUTTON}>
                    <Glyph d="M18 6 6 18M6 6l12 12" />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {away.length > 0 && (
          <p className="mt-2 text-sm text-ink-60 [overflow-wrap:anywhere]">
            Hidden, and still pinned: {andList(away)}. {away.length === 1 ? "It has its" : "Each has its"} place back once you show it.
          </p>
        )}
      </Row>
      {rest.length > 0 && (
        <Row label="Add a favorite">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!adding) return;
              toggleFavorite(adding);
              setAdding("");
            }}
          >
            <select
              id={ADD}
              aria-label="App to add to your favorites"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              className="accent-focus max-w-full min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none sm:w-60"
            >
              <option value="">Choose an app</option>
              {rest.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={!adding} className={buttonClasses("ghost", "sm")}>
              Add
            </button>
          </form>
        </Row>
      )}
    </>
  );
}
