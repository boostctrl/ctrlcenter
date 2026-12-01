"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { adminPage, type AdminPageId } from "@/lib/admin-nav";
import { ADMIN_PAGE_HELP, helpHref } from "@/lib/help-topics";
import { buttonClasses } from "@/lib/buttons";
import { SaveStatus, type SaveState } from "./useAutosave";

// One admin page (#584): its heading and what it is for, the autosave state
// of the settings it edits (when it edits any), and its content.
//
// `cards` lays the content out as settings cards. "two" is the grid they
// always had: one column, two once the cell gives each about 500px (a
// container query, so the split follows the cell, not the viewport). A grid,
// not CSS columns (#134/#180): DOM order is reading order, and a card growing
// never moves its neighbours. "one" is for a page that is a single card: it
// spans the page, as every other page's cards do, rather than filling half
// of a two-column grid. A card's own fields go two to a row where it is wide
// enough.
export default function AdminPageFrame({
  page,
  save,
  aside,
  cards,
  children,
}: {
  page: AdminPageId;
  // Beside the heading, on a page that saves nothing: how fresh it is.
  aside?: ReactNode;
  // The page's autosave: its state, and the manual option beside it (#589).
  save?: { status: SaveState; error: string | null; saveNow?: () => void; canSaveNow?: boolean };
  cards?: "one" | "two";
  children: ReactNode;
}) {
  const { label, blurb } = adminPage(page);
  // The help topic about this page, one click away (#277).
  const help = ADMIN_PAGE_HELP[page];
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

  return (
    <>
      {/* Steps aside on a phone while an in-place editor is open (#585). */}
      <div data-steps-aside="heading" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{label}</h1>
          <p className="mt-1 max-w-prose text-sm text-ink-50">
            {blurb}{" "}
            <Link href={helpHref(help.topic, help.section)} className="whitespace-nowrap text-ink-60 underline underline-offset-2 hover:text-fg">
              Help<span className="sr-only"> with {label}</span>
            </Link>
          </p>
        </div>
        {aside}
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
        <div className="flex flex-col gap-4">{children}</div>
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
