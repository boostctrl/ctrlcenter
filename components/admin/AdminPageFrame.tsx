"use client";

import { useEffect, type ReactNode } from "react";
import { adminPage, type AdminPageId } from "@/lib/admin-nav";
import { buttonClasses } from "@/lib/buttons";
import { SaveStatus, type SaveState } from "./useAutosave";

// One admin page (#584): its heading and what it is for, the autosave state
// of the settings it edits (when it edits any), and its content.
//
// `cards` lays the content out as settings cards. "two" is the grid they
// always had: one column, two once the cell gives each about 500px (a
// container query, so the split follows the cell, not the viewport). A grid,
// not CSS columns (#134/#180): DOM order is reading order, and a card growing
// never moves its neighbours. "one" is for a page that is a single card, held
// to a readable width instead of stretched across the page or left filling
// half of a two-column grid.
export default function AdminPageFrame({
  page,
  save,
  cards,
  children,
}: {
  page: AdminPageId;
  // The page's autosave: its state, and the manual option beside it (#589).
  save?: { status: SaveState; error: string | null; saveNow?: () => void; canSaveNow?: boolean };
  cards?: "one" | "two";
  children: ReactNode;
}) {
  const { label, blurb } = adminPage(page);
  const saveNow = save?.saveNow;

  // Ctrl/⌘+S saves the page's own settings at once. An open in-place editor
  // has the shortcut for itself.
  useEffect(() => {
    if (!saveNow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.defaultPrevented || document.querySelector("[data-inplace-editor]")) return;
      e.preventDefault();
      saveNow();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saveNow]);

  // Honor a #settings-card-… hash once on mount (the anchor each card
  // carries), so a link can point at one card on a long page: the
  // Integrations tiles do, for a service that is switched off.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#settings-card-")) return;
    document.getElementById(hash.slice(1))?.scrollIntoView();
  }, []);

  return (
    <>
      {/* Steps aside on a phone while an in-place editor is open (#585). */}
      <div data-steps-aside="heading" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{label}</h1>
          <p className="mt-1 max-w-prose text-sm text-ink-50">{blurb}</p>
        </div>
        {save && (
          <div className="flex items-center gap-3">
            <SaveStatus status={save.status} error={save.error} />
            {saveNow && (
              <button type="button" onClick={saveNow} disabled={!save.canSaveNow} className={buttonClasses("ghost", "sm")}>
                Save now
              </button>
            )}
          </div>
        )}
      </div>
      {cards === "two" ? (
        <CardGrid>{children}</CardGrid>
      ) : cards === "one" ? (
        <div className="flex max-w-3xl flex-col gap-4">{children}</div>
      ) : (
        children
      )}
    </>
  );
}

function CardGrid({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 @5xl:grid-cols-2">{children}</div>
    </div>
  );
}
