"use client";

// The layout editor's widget settings panel (#303): one widget's content,
// edited in place beside the board — the same editor as Admin → Boards & widgets —
// in a side panel on large screens and a bottom sheet on small ones. Loaded
// on demand (next/dynamic), so visitors never download the editors.
//
// It loads the widget as stored (GET /api/widgets/[id]: the board page only
// has the redacted copy, and saving that would wipe its secrets), autosaves
// just that widget (PUT /api/widgets/[id]), and after each save asks the page
// to refresh its data so the card shows the change. Remove deletes it for
// good, off every board (DELETE /api/widgets/[id], #318).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { WidgetInstance } from "@/lib/schema";
import type { WidgetEditContext } from "@/lib/config/widgets";
import { deleteWidget, fetchWidgetForEditing, saveWidget } from "./admin/settingsApi";
import { buttonClasses } from "@/lib/buttons";
import { useConfirm } from "./admin/Confirm";
import ReauthDialog from "./admin/ReauthDialog";
import { keptOnceSaved, useAutosave, SaveStatus } from "./admin/useAutosave";
import { useFeedHealth } from "./admin/FeedHealth";
import { INSTANCE_GROUPS } from "./admin/settings/widgets";
import { applyInstancePatch, type InstancePatch } from "./admin/settings/instancePatch";
import { Hint } from "./admin/ui";

// Widget types whose settings are site-wide rather than per widget, and where
// they live.
const SITE_WIDE: Partial<Record<WidgetInstance["type"], { text: string; href?: string; link?: string }>> = {
  weather: { text: "The weather location is a site-wide setting", href: "/admin/general", link: "Open General" },
  headerCard: {
    text: "What the header card shows follows the site-wide weather and status settings; its clock is switched on and off in its own settings",
    link: "Open it in Boards & widgets",
  },
  clock: { text: "The clock follows each visitor's own time zone and format" },
  status: { text: "Status checks are set up per app, with the switches in Admin → Monitors", href: "/admin/checks", link: "Open Monitors" },
};
// A widget's own editor on Admin → Boards & widgets (#588).
const widgetSettings = (id: string) => `/admin/boards?edit=${encodeURIComponent(id)}`;

export default function WidgetPanel({
  id,
  label,
  onClose,
  onSaved,
  onRemoved,
}: {
  id: string;
  label: string;
  onClose: () => void;
  // A save landed: refresh the page's data.
  onSaved: () => void;
  // The widget was deleted: drop it from the editor and close.
  onRemoved: () => void;
}) {
  const [context, setContext] = useState<WidgetEditContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchWidgetForEditing(id).then(
      (c) => !cancelled && setContext(c),
      (e: Error) => !cancelled && setError(e.message)
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Focus lands on the panel when it opens (and on each widget switched to).
  useEffect(() => {
    headingRef.current?.focus();
  }, [id]);

  // On large screens the panel takes the right edge; the editor bar centers
  // itself in what's left (--editor-panel, read by EditToolbar).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--editor-panel", "26rem");
    return () => {
      root.style.removeProperty("--editor-panel");
    };
  }, []);

  // Escape closes it, wherever focus is — unless a menu inside it, or a
  // dialog over it, is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        document.querySelector(
          "[data-widget-panel] details[open], [role='alertdialog'], [data-reauth-host] [role='dialog']"
        )
      )
        return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div
        data-editor-keep
        data-widget-panel
        role="dialog"
        aria-labelledby="widget-panel-title"
        className="fixed inset-x-0 bottom-0 z-[48] flex max-h-[80vh] flex-col rounded-t-2xl border-t border-fg/10 bg-[var(--background)] shadow-2xl lg:inset-x-auto lg:top-0 lg:right-0 lg:max-h-none lg:w-[26rem] lg:rounded-none lg:border-t-0 lg:border-l"
      >
        <div className="flex items-center gap-3 border-b border-fg/10 px-4 py-3">
          <h2
            id="widget-panel-title"
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 flex-1 truncate text-sm font-semibold outline-none"
          >
            {label}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className={buttonClasses("ghost", "sm")}
          >
            Done
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {error ? (
            <p className="text-sm text-status-down">{error}</p>
          ) : !context ? (
            <p className="text-sm text-ink-55">Loading…</p>
          ) : (
            <>
              <WidgetEditor key={context.widget.id} context={context} label={label} onSaved={onSaved} />
              <RemoveWidget id={id} label={label} boards={context.boards} onRemoved={onRemoved} />
            </>
          )}
        </div>
      </div>
      {/* "Confirm it's you" (#378): re-pointing an API widget's request or a
          calendar's address asks for the password again, and the board page
          has no admin dialog of its own. Kept with the editor, so a click in
          it doesn't deselect the card. */}
      <div data-editor-keep data-reauth-host>
        <ReauthDialog />
      </div>
    </>
  );
}

// Mounted once the widget has loaded, so the autosave's starting point is the
// stored widget and opening the panel saves nothing.
function WidgetEditor({
  context,
  label,
  onSaved,
}: {
  context: WidgetEditContext;
  label: string;
  onSaved: () => void;
}) {
  const [widget, setWidget] = useState<WidgetInstance>(context.widget);
  const { status, error, saveNow, canSaveNow } = useAutosave(widget, async (next, opts) => {
    await saveWidget(next, { keepalive: opts?.keepalive });
    onSaved();
  });
  const feedHealth = useFeedHealth(widget.type === "feed");
  const group = INSTANCE_GROUPS.find((g) => g.type === widget.type);

  if (!group) {
    const siteWide = SITE_WIDE[widget.type];
    return (
      <div className="flex flex-col gap-2">
        <Hint>
          {siteWide ? `${siteWide.text}.` : "This widget has nothing to set up — it shows what it shows."} Its size,
          place and heading are set right here on the page.
        </Hint>
        {siteWide?.link && (
          <Link href={siteWide.href ?? widgetSettings(widget.id)} className="text-sm text-ink-70 underline hover:text-ink-90">
            {siteWide.link}
          </Link>
        )}
      </div>
    );
  }
  const { Editor, intro } = group;
  return (
    // Its fields save as they're typed: kept once saved, so a load of the
    // page to show another device's change loses nothing (reloadWhenFree.ts).
    <div data-text-kept={keptOnceSaved(status)} className="flex flex-col gap-4">
      <Hint>{intro}</Hint>
      <Editor
        w={widget as never}
        label={label}
        onChange={(patch) => setWidget((w) => applyInstancePatch(w, patch as InstancePatch<WidgetInstance>))}
        feedHealth={feedHealth}
        groups={context.groups}
        tags={context.tags}
        integrations={context.integrations}
        boards={context.boards}
      />
      {/* The manual option beside the autosave, as on the admin's pages
          (#589). */}
      <div className="flex min-h-8 items-center justify-between gap-3 text-xs">
        <span className="text-ink-50">{status === "idle" ? "Changes save as you make them" : <SaveStatus status={status} error={error} />}</span>
        <button type="button" onClick={saveNow} disabled={!canSaveNow} className={buttonClasses("ghost", "sm")}>
          Save now
        </button>
      </div>
    </div>
  );
}

// Delete the widget for good: its content, and its place on every board.
// Undo can't bring it back, so the confirmation says so and names the boards
// it comes off.
function RemoveWidget({
  id,
  label,
  boards,
  onRemoved,
}: {
  id: string;
  label: string;
  boards: string[];
  onRemoved: () => void;
}) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const where =
    boards.length === 0
      ? "It isn't on any board right now."
      : `It comes off ${boards.length === 1 ? "the" : "these boards:"} ${boards.join(", ")}${boards.length === 1 ? " board" : ""}.`;
  async function remove() {
    const ok = await confirm({
      title: `Remove ${label}?`,
      message: `${where} Its settings and content go with it, and Undo can't bring it back.`,
      confirmLabel: "Remove widget",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await deleteWidget(id);
      onRemoved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove the widget");
      setBusy(false);
    }
  }
  return (
    <div className="mt-6 flex flex-col items-start gap-2 border-t border-fg/10 pt-4">
      <button type="button" disabled={busy} onClick={remove} className={buttonClasses("danger", "sm")}>
        Remove widget
      </button>
      <p className="text-xs text-ink-55">
        Deletes it from every board. To take it off this board only, use Hide.
      </p>
      {error && (
        <p role="alert" className="text-xs text-status-down">
          {error}
        </p>
      )}
    </div>
  );
}
