"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAccountSyncStatus, useMyDashboard } from "@/components/PrefsProvider";
import { ALL_BACK, BACK_TO_SITE, useBackToSite } from "@/components/Customize";
import { useConfirm } from "@/components/admin/Confirm";
import Icon from "@/components/Icon";
import { buttonClasses } from "@/lib/buttons";
import { MY_BOARD_HREF, MY_BOARD_ID, MY_BOARD_NAME } from "@/lib/my-board-ids";
import FavoritesSection, { Glyph, ICON_BUTTON, type AccountApp } from "./FavoritesSection";
import { Row } from "./Row";

// A board this person can open, a group of apps (an apps widget) on one,
// and a widget My board may hold, by name.
// A board it can open, with the cards on it it may hide there when it's
// the board its / opens (#716): every one but a group of apps.
export type AccountBoard = { id: string; name: string; cards?: { id: string; name: string }[] };

// The cards on the board this account's / opens: its start board, else the
// site's first it can open. My board's (#1219) are taken off it, not hidden.
export function homeCards(boards: readonly AccountBoard[], start: string | null): { id: string; name: string }[] {
  if (start === MY_BOARD_ID) return [];
  return (boards.find((b) => b.id === start) ?? boards[0])?.cards ?? [];
}
export type AccountGroup = { id: string; name: string };
export type AccountWidget = { id: string; name: string };

// What a change the account must have says when it didn't get there
// (#654): it stays in this browser, and the server still draws the old.
// A page in step with the account sends it again itself, and its save
// line says so (#1058, #1043), so the row says nothing more: a second red
// line offline, "Not saved to your account yet: it's kept here", repeated
// the save line in more alarming words. One that isn't in step can't.
const NOT_SAVED = "Couldn't save that to your account. Try again in a moment.";

// A save's outcome, shown under its row until the next one, or until the
// account has it after all (#1058).
function useSaveNote() {
  const [note, setNote] = useState("");
  const { state } = useAccountSyncStatus();
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the account caught up
    if (state === "saved") setNote("");
  }, [state]);
  const track = (saved: Promise<boolean>) =>
    saved.then((ok) => {
      setNote(ok || state !== "off" ? "" : NOT_SAVED);
      return ok;
    });
  return { note, track };
}

function SaveNote({ note }: { note: string }) {
  return note ? (
    <p role="alert" className="mt-1.5 text-sm text-status-down">
      {note}
    </p>
  ) : null;
}

// A signed-in member's own dashboard (#643): where the site's address
// takes them, their favorites, My board, and what they hid with
// Customize, each to show again. Only they see any of it.
export default function DashboardSection({
  apps,
  boards,
  groups,
  widgets,
}: {
  apps: AccountApp[];
  boards: AccountBoard[];
  groups: AccountGroup[];
  widgets: AccountWidget[];
}) {
  const { start, setStart, mine, hiddenApps, hiddenGroups, showApp, showGroup } = useMyDashboard();
  const all = useBackToSite();
  const startSave = useSaveNote();
  // Only what they can still see; a choice for something gone stays
  // stored, out of the way.
  const hiddenAppList = apps.filter((a) => hiddenApps.has(a.id));
  const hiddenGroupList = groups.filter((g) => hiddenGroups.has(g.id));
  const hiddenCardList = homeCards(boards, start).filter((c) => hiddenGroups.has(c.id));
  const anyHidden = hiddenAppList.length + hiddenGroupList.length + hiddenCardList.length > 0;
  const startId = start && ((mine && start === MY_BOARD_ID) || boards.some((b) => b.id === start)) ? start : "";

  return (
    <>
      {boards.length > 0 && (boards.length > 1 || mine) && (
        <Row at="start-board" label="Start board" hint="Where the site's address takes you. The others stay in the menu.">
          <select
            aria-label="Start board"
            value={startId}
            onChange={(e) => void startSave.track(setStart(e.target.value || null))}
            className="accent-focus max-w-full min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none sm:w-60"
          >
            <option value="">{boards[0].name} (the site&apos;s first)</option>
            {boards.slice(1).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
            {mine && <option value={MY_BOARD_ID}>{MY_BOARD_NAME} (only you)</option>}
          </select>
          <SaveNote note={startSave.note} />
        </Row>
      )}
      <FavoritesSection apps={apps} />
      <MyBoardRow widgets={widgets} hiddenGroups={hiddenGroupList.map((g) => g.id)} />
      <Row label="Hidden" hint="Apps, groups and cards you hid from your dashboard with Customize." stacked>
        <div className="flex flex-col gap-3">
          <p role="status" className={anyHidden ? "sr-only" : "text-sm text-ink-60"}>
            {anyHidden ? "" : all.done ? ALL_BACK : "Nothing hidden. Press Customize on your dashboard to hide an app, a group or a card."}
          </p>
          {anyHidden && (
            <ul className="flex flex-col gap-2" aria-label="Hidden from your dashboard">
              {hiddenGroupList.map((g) => (
                <li key={`group:${g.id}`} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fg/5 text-ink-60 ring-1 ring-fg/10" aria-hidden>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{g.name}</span>
                    <span className="block text-xs text-ink-55">A group of apps</span>
                  </span>
                  <button type="button" aria-label={`Show ${g.name}`} onClick={() => showGroup(g.id)} className={buttonClasses("ghost", "sm")}>
                    Show
                  </button>
                </li>
              ))}
              {hiddenCardList.map((c) => (
                <li key={`card:${c.id}`} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fg/5 text-ink-60 ring-1 ring-fg/10" aria-hidden>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 5h16v14H4zM4 9h16" />
                    </svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{c.name}</span>
                    <span className="block text-xs text-ink-55">A card on your home board</span>
                  </span>
                  <button type="button" aria-label={`Show ${c.name}`} onClick={() => showGroup(c.id)} className={buttonClasses("ghost", "sm")}>
                    Show
                  </button>
                </li>
              ))}
              {hiddenAppList.map((a) => (
                <li key={`app:${a.id}`} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <Icon icon={a.icon} name={a.name} size={32} className="icon-toned" />
                  <span className="min-w-0 flex-1">
                    {/* As a favorite's (#1065): two lines each, a long word broken. */}
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{a.name}</span>
                    {a.subtitle && <span className="line-clamp-2 text-xs text-ink-55 [overflow-wrap:anywhere]">{a.subtitle}</span>}
                  </span>
                  <button type="button" aria-label={`Show ${a.name}`} onClick={() => showApp(a.id)} className={buttonClasses("ghost", "sm")}>
                    Show
                  </button>
                </li>
              ))}
            </ul>
          )}
          {/* One button, which keeps the keyboard through both (#1392). */}
          {(anyHidden || all.done) && (
            <div>
              <button type="button" onClick={all.done ? all.undo : all.back} className={buttonClasses("ghost", "sm")}>
                {all.done ? "Undo" : BACK_TO_SITE}
              </button>
            </div>
          )}
        </div>
      </Row>
    </>
  );
}

// My board (#643): made here, then filled with the site's widgets, in
// order. The menus list it once it's made, so the page loads again then.
function MyBoardRow({ widgets, hiddenGroups }: { widgets: AccountWidget[]; hiddenGroups: string[] }) {
  const { mine, setMine, start } = useMyDashboard();
  const router = useRouter();
  const confirm = useConfirm();
  const [adding, setAdding] = useState("");
  const { note, track } = useSaveNote();
  const byId = new Map(widgets.map((w) => [w.id, w]));
  // Only the widgets this person can still see; one gone stays stored,
  // out of the way, as a favorite does.
  const chosen = (mine ?? []).filter((id) => byId.has(id));
  // A group they've hidden shows nothing here either (#1102).
  const rest = widgets.filter((w) => !mine?.includes(w.id) && !hiddenGroups.includes(w.id));
  const keep = (ids: string[]) => track(setMine([...ids, ...(mine ?? []).filter((id) => !byId.has(id))]));
  const move = (i: number, by: number) => {
    const next = [...chosen];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    void keep(next);
  };
  const hint = "A board only you see: your favorites first, then the widgets you choose from the site's boards. It is listed with the boards, marked Only you.";
  // Make my board goes once it's pressed, which left the keyboard on
  // nothing (#1102): it goes to what takes its place, the widget to add.
  // Remove My board hands it back the same way.
  const made = useRef(false);
  const removed = useRef(false);
  const maker = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const empty = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (mine && made.current) {
      made.current = false;
      (picker.current ?? empty.current)?.focus();
    }
    if (!mine && removed.current) {
      removed.current = false;
      maker.current?.focus();
    }
  }, [mine]);

  if (!mine) {
    return (
      <Row at="my-board" label="My board" hint={hint}>
        <button
          ref={maker}
          type="button"
          onClick={async () => {
            // The menus list it once the account has it.
            made.current = true;
            if (await track(setMine([]))) router.refresh();
            else made.current = false;
          }}
          className={buttonClasses("ghost", "sm")}
        >
          Make my board
        </button>
        <SaveNote note={note} />
      </Row>
    );
  }
  return (
    <Row at="my-board" label="My board" hint={hint} stacked>
      <div className="flex flex-col gap-3">
        {chosen.length === 0 ? (
          <p ref={empty} tabIndex={-1} className="text-sm text-ink-60 outline-none">
            Your favorites, so far. Add a widget below.
          </p>
        ) : (
          <ol className="flex flex-col gap-2" aria-label="On My board, after your favorites">
            {chosen.map((id, i) => {
              const w = byId.get(id)!;
              return (
                <li key={id} className="flex min-h-15 items-center gap-3 rounded-xl border border-fg/10 bg-fg/[0.03] py-2 pr-2 pl-3">
                  <span className="line-clamp-2 min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{w.name}</span>
                  <button type="button" aria-label={`Move ${w.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className={ICON_BUTTON}>
                    <Glyph d="M12 19V5M5 12l7-7 7 7" />
                  </button>
                  <button type="button" aria-label={`Move ${w.name} down`} disabled={i === chosen.length - 1} onClick={() => move(i, 1)} className={ICON_BUTTON}>
                    <Glyph d="M12 5v14M19 12l-7 7-7-7" />
                  </button>
                  <button type="button" aria-label={`Take ${w.name} off My board`} onClick={() => void keep(chosen.filter((x) => x !== id))} className={ICON_BUTTON}>
                    <Glyph d="M18 6 6 18M6 6l12 12" />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {rest.length > 0 && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!adding) return;
              void keep([...chosen, adding]);
              setAdding("");
            }}
          >
            <select
              ref={picker}
              aria-label="Widget to add to My board"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              className="accent-focus max-w-full min-w-0 rounded-lg border border-fg/10 bg-fg/5 px-3 py-2 text-sm text-fg outline-none sm:w-60"
            >
              <option value="">Choose a widget</option>
              {rest.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={!adding} className={buttonClasses("ghost", "sm")}>
              Add
            </button>
          </form>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Link href={MY_BOARD_HREF} className={buttonClasses("ghost", "sm")}>
            Open My board
          </Link>
          <button
            type="button"
            onClick={async () => {
              const ok = await confirm({
                title: "Remove My board?",
                message: `Its list of widgets goes. The widgets stay on the site's boards, and your favorites stay yours.${start === MY_BOARD_ID ? " It's your start board, so the site's first opens for you instead." : ""}`,
                confirmLabel: "Remove My board",
                danger: true,
              });
              if (!ok) return;
              removed.current = true;
              if (await track(setMine(null))) router.refresh();
              else removed.current = false;
            }}
            className={buttonClasses("ghost", "sm")}
          >
            Remove My board
          </button>
        </div>
        <SaveNote note={note} />
      </div>
    </Row>
  );
}
