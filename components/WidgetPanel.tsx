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
import type { CardLook, WidgetInstance } from "@/lib/schema";
import type { WidgetEditContext } from "@/lib/config/widgets";
import { deleteWidget, fetchWidgetForEditing, saveWidget } from "./admin/settingsApi";
import { buttonClasses } from "@/lib/buttons";
import { useConfirm } from "./admin/Confirm";
import ReauthDialog from "./admin/ReauthDialog";
import { keptOnceSaved, useAutosave, SaveStatus } from "./admin/useAutosave";
import { useFeedHealth } from "./admin/FeedHealth";
import { INSTANCE_GROUPS } from "./admin/settings/widgets";
import CardLookSettings, { type HeadingOnBoard } from "./admin/settings/widgets/CardLookSettings";
import { applyInstancePatch, type InstancePatch } from "./admin/settings/instancePatch";
import { Hint } from "./admin/ui";
import { keepBeside, showAbove } from "./inSight";
import { isLargeNow } from "./useIsLarge";

// A card of the Media page's (#1202) has the page's settings.
const MEDIA_PAGES = { text: "A wide card is a row of posters and a narrow one a list. Who sees it and what feeds it are the Media page's settings", href: "/admin/general#settings-card-media-page", link: "Open the Media page's settings" };
// Widget types whose settings are site-wide rather than per widget, and where
// they live.
const SITE_WIDE: Partial<Record<WidgetInstance["type"], { text: string; href?: string; link?: string }>> = {
  mediaAdded: MEDIA_PAGES,
  mediaEpisodes: MEDIA_PAGES,
  mediaFilms: MEDIA_PAGES,
};
// A widget's own editor on Admin → Boards & widgets (#588).
const widgetSettings = (id: string) => `/admin/boards?edit=${encodeURIComponent(id)}`;

export default function WidgetPanel({
  id,
  label,
  heading,
  onLook,
  onClose,
  onSaved,
  onSaveFailed,
  onRemoved,
  onPhone = false,
}: {
  id: string;
  label: string;
  // Whether this board shows its heading, which is the board's to change
  // (#831).
  heading?: HeadingOnBoard;
  // The look being chosen (#831), for the card on the board to wear before
  // it's saved.
  onLook?: (look: CardLook | undefined) => void;
  onClose: () => void;
  // A save landed: refresh the page's data.
  onSaved: () => void;
  // One didn't: what's chosen here isn't the card's.
  onSaveFailed?: () => void;
  // The widget was deleted: drop it from the editor and close.
  onRemoved: () => void;
  // It's open beside a phone's view, where Hide is for phones alone (#828).
  onPhone?: boolean;
}) {
  const [context, setContext] = useState<WidgetEditContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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
  // The card stays in sight while it's changed: above the sheet this is on a
  // small screen, and beside the panel on a large one.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    const card = document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);
    if (!card || !panelRef.current) return;
    if (!isLargeNow()) showAbove(card);
    return keepBeside(card, panelRef.current);
  }, [id]);

  // On large screens the panel takes the right edge; the editor bar centers
  // itself in what's left (--editor-panel, read by EditToolbar).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--editor-panel", "26rem");
    root.dataset.editorPanel = "";
    return () => {
      root.style.removeProperty("--editor-panel");
      delete root.dataset.editorPanel;
    };
  }, []);

  // Escape closes it, wherever focus is — unless a menu inside it, a dialog
  // over it, or the bar's Size and spacing is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        document.querySelector(
          "[data-widget-panel] details[open], [data-editor-sizes], [role='alertdialog'], [data-reauth-host] [role='dialog']"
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
      {/* Room under the page for the last card on it to come up above the sheet. */}
      <div aria-hidden className="h-[72vh] lg:hidden" />
      <div
        ref={panelRef}
        data-editor-keep
        data-widget-panel
        role="dialog"
        aria-labelledby="widget-panel-title"
        className="fixed inset-x-0 bottom-0 z-[48] flex max-h-[72vh] flex-col rounded-t-2xl border-t border-fg/10 bg-[var(--background)] shadow-2xl lg:inset-x-auto lg:top-0 lg:right-0 lg:max-h-none lg:w-[26rem] lg:rounded-none lg:border-t-0 lg:border-l"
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
              <WidgetEditor key={context.widget.id} context={context} label={label} heading={heading} onLook={onLook} onSaved={onSaved} onSaveFailed={onSaveFailed} />
              <RemoveWidget id={id} label={label} boards={context.boards} onRemoved={onRemoved} onPhone={onPhone} />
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
  heading,
  onLook,
  onSaved,
  onSaveFailed,
}: {
  context: WidgetEditContext;
  label: string;
  heading?: HeadingOnBoard;
  onLook?: (look: CardLook | undefined) => void;
  onSaved: () => void;
  onSaveFailed?: () => void;
}) {
  const [widget, setWidget] = useState<WidgetInstance>(context.widget);
  const { status, error, saveNow, canSaveNow } = useAutosave(widget, async (next, opts) => {
    try {
      await saveWidget(next, { keepalive: opts?.keepalive });
    } catch (e) {
      onSaveFailed?.();
      throw e;
    }
    onSaved();
  });
  const feedHealth = useFeedHealth(widget.type === "feed");
  const group = INSTANCE_GROUPS.find((g) => g.type === widget.type);
  const siteWide = SITE_WIDE[widget.type];
  return (
    // Its fields save as they're typed: kept once saved, so a load of the
    // page to show another device's change loses nothing (whenFree.ts).
    <div data-text-kept={keptOnceSaved(status)} className="flex flex-col gap-4">
      {group ? (
        <>
          <Hint>{group.intro}</Hint>
          <group.Editor
            w={widget as never}
            label={label}
            onChange={(patch) => setWidget((w) => applyInstancePatch(w, patch as InstancePatch<WidgetInstance>))}
            feedHealth={feedHealth}
            groups={context.groups}
            tags={context.tags}
            apps={context.apps}
            tiles={context.tiles}
            checksOn={context.checksOn}
            holidaysOn={context.holidaysOn}
            mediaOn={context.mediaOn}
            mediaFrom={context.mediaFrom}
            integrations={context.integrations}
            boards={context.boards}
            permissions={context.permissions}
          />
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <Hint>
            {siteWide ? `${siteWide.text}.` : "It has nothing to set up but its look: it shows what it shows."} Its size and place are set right
            here on the page.
          </Hint>
          {siteWide?.link && (
            <Link href={siteWide.href ?? widgetSettings(widget.id)} className="text-sm text-ink-70 underline hover:text-ink-90">
              {siteWide.link}
            </Link>
          )}
        </div>
      )}
      {/* Its own look (#831), for every kind of card. */}
      <section aria-labelledby="widget-panel-look" className="flex flex-col gap-4 border-t border-fg/10 pt-4">
        <h3 id="widget-panel-look" className="text-sm font-semibold">
          Look
        </h3>
        <CardLookSettings
          w={widget}
          heading={heading}
          onChange={(look) => {
            setWidget((w) => ({ ...w, look }));
            onLook?.(look);
          }}
        />
      </section>
      {/* The manual option beside the autosave, as on the admin's pages
          (#589). */}
      <div className="flex min-h-8 items-center justify-between gap-3 text-xs">
        <span className="text-ink-50">{status === "idle" ? "Changes save as you make them" : <SaveStatus status={status} error={error} />}</span>
        <button type="button" onClick={saveNow} disabled={!canSaveNow} className={buttonClasses("ghost", "sm")}>
          Save now
        </button>
      </div>
      {/* They stayed gray after a new fill, border and accent (#1250). */}
      <p className="text-xs text-ink-55">Undo and Revert are for the layout: they leave what you change here as it is.</p>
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
  onPhone,
}: {
  id: string;
  label: string;
  boards: string[];
  onRemoved: () => void;
  onPhone: boolean;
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
        Deletes it from every board. To take it off this board only, use Hide{onPhone && " under Wide screen"}.
      </p>
      {error && (
        <p role="alert" className="text-xs text-status-down">
          {error}
        </p>
      )}
    </div>
  );
}
