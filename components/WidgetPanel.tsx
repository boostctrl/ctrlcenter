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
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import type { CardLook, WidgetInstance } from "@/lib/schema";
import type { WidgetEditContext } from "@/lib/config/widgets";
import { deleteWidget, fetchWidgetForEditing, saveWidget } from "./admin/settingsApi";
import { buttonClasses } from "@/lib/buttons";
import { Loading } from "./kit/states";
import { useConfirm } from "./admin/Confirm";
import ReauthDialog from "./admin/ReauthDialog";
import { keptOnceSaved, useAutosave, SaveStatus, type SaveState } from "./admin/useAutosave";
import { useFeedHealth } from "./admin/FeedHealth";
import { INSTANCE_GROUPS } from "./admin/settings/widgets";
import CardLookSettings, { type HeadingOnBoard } from "./admin/settings/widgets/CardLookSettings";
import WhoSeesCard from "./admin/settings/widgets/WhoSeesCard";
import { applyInstancePatch, type InstancePatch } from "./admin/settings/instancePatch";
import { Hint } from "./admin/ui";
import { LeaveWithout, TryAgain, useFailing } from "./Unsaved";
import { BOARD_SHIFTED, keepBeside, showAbove } from "./inSight";
import { isLargeNow } from "./useIsLarge";

// A card of the Media page's (#1202) has the page's settings.
const MEDIA_PAGES = { text: "A wide card is a row of posters and a narrow one a list. What feeds it, and who can see it at all, are the Media page's settings", href: "/admin/general#settings-card-media-page", link: "Open the Media page's settings" };
// Widget types whose settings are site-wide rather than per widget, and where
// they live.
const SITE_WIDE: Partial<Record<WidgetInstance["type"], { text: string; href?: string; link?: string }>> = {
  mediaAdded: MEDIA_PAGES,
  mediaEpisodes: MEDIA_PAGES,
  mediaFilms: MEDIA_PAGES,
};
// A widget's own editor on Admin → Boards & widgets (#588).
const widgetSettings = (id: string) => `/admin/boards?edit=${encodeURIComponent(id)}`;

// Leaves the settings, by whatever way (#1392): at once with nothing left to
// save, or once it's saved. What can't be is asked about first; it was lost
// without a word. Its answer is what `go` says, or false while it waits.
export type LeaveSettings = (go: () => boolean) => boolean;

export default function WidgetPanel({
  id,
  label,
  kept = null,
  heading,
  onLook,
  leaveRef: ofBoard,
  onHeld,
  onStay,
  onClose,
  onSaved,
  onSaveFailed,
  onRemoved,
  onPhone = false,
}: {
  id: string;
  label: string;
  // What of the card isn't for those the board is open to, which its own tag
  // can say behind this panel (#1250).
  kept?: string | null;
  // Whether this board shows its heading, which is the board's to change
  // (#831).
  heading?: HeadingOnBoard;
  // The look being chosen (#831), for the card on the board to wear before
  // it's saved.
  onLook?: (look: CardLook | undefined) => void;
  // For the board to leave them by: Done, another card's settings, a link.
  leaveRef?: RefObject<LeaveSettings | null>;
  // Whether they've something still to save, which holds the page.
  onHeld?: (held: boolean) => void;
  // Keep editing was chosen, over leaving without what couldn't be saved.
  onStay?: () => void;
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
  const own = useRef<LeaveSettings | null>(null);
  const leaveRef = ofBoard ?? own;
  const [context, setContext] = useState<WidgetEditContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const besideRef = useRef<ReturnType<typeof keepBeside> | null>(null);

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
    // Another one, once it's gone into a section or out of it.
    const find = () => document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`);
    const card = find();
    if (!card || !panelRef.current) return;
    if (!isLargeNow()) showAbove(card);
    const beside = (besideRef.current = keepBeside(find, panelRef.current));
    return () => {
      besideRef.current = null;
      beside.putBack();
    };
  }, [id]);
  // Another width, an Undo or a move can take the card elsewhere on the board,
  // which draws this again.
  useEffect(() => besideRef.current?.again());

  // On large screens the panel takes the right edge; the editor bar centers
  // itself in what's left (--editor-panel, read by EditToolbar).
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--editor-panel", "26rem");
    root.dataset.editorPanel = "";
    window.dispatchEvent(new Event(BOARD_SHIFTED));
    return () => {
      root.style.removeProperty("--editor-panel");
      delete root.dataset.editorPanel;
      window.dispatchEvent(new Event(BOARD_SHIFTED));
    };
  }, []);

  const close = () => {
    const go = () => (onClose(), true);
    if (leaveRef.current) leaveRef.current(go);
    else go();
  };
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
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <>
      {/* Room under the page for the last card on it to come up above the sheet. */}
      <div aria-hidden className="h-[72vh] lg:hidden" />
      <div
        ref={panelRef}
        data-editor-keep
        data-widget-panel
        data-saves-here
        role="dialog"
        aria-labelledby="widget-panel-title"
        aria-describedby={kept ? "widget-panel-kept" : undefined}
        className="@container fixed inset-x-0 bottom-0 z-[48] flex max-h-[72vh] flex-col rounded-t-2xl border-t border-fg/10 bg-[var(--background)] shadow-2xl lg:inset-x-auto lg:top-0 lg:right-0 lg:max-h-none lg:w-[26rem] lg:rounded-none lg:border-t-0 lg:border-l"
      >
        <div className="flex items-center gap-3 border-b border-fg/10 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2
              id="widget-panel-title"
              ref={headingRef}
              tabIndex={-1}
              className="truncate text-sm font-semibold outline-none"
            >
              {label}
            </h2>
            {kept && <p id="widget-panel-kept" className="line-clamp-3 text-xs text-ink-60 [overflow-wrap:anywhere]">{kept.charAt(0).toUpperCase() + kept.slice(1)}</p>}
          </div>
          <button
            type="button"
            data-done
            // The editor's own Done is on the page too (#1481).
            aria-label={`Close the settings of ${label}`}
            onClick={close}
            className={buttonClasses("ghost", "sm")}
          >
            Close
          </button>
        </div>
        {error ? (
          <PanelBody>
            <p className="text-sm text-status-down">{error}</p>
          </PanelBody>
        ) : !context ? (
          <PanelBody>
            <Loading what="its settings" rows={4} shape="rows" />
          </PanelBody>
        ) : (
          <WidgetEditor key={context.widget.id} context={context} label={label} heading={heading} onLook={onLook} leaveRef={leaveRef} onHeld={onHeld} onStay={onStay} onSaved={onSaved} onSaveFailed={onSaveFailed}>
            <RemoveWidget id={id} label={label} boards={context.boards} onRemoved={onRemoved} onPhone={onPhone} />
          </WidgetEditor>
        )}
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

function PanelBody({ children }: { children: ReactNode }) {
  return <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>;
}

// Mounted once the widget has loaded, so the autosave's starting point is the
// stored widget and opening the panel saves nothing.
function WidgetEditor({
  context,
  label,
  heading,
  onLook,
  leaveRef,
  onHeld,
  onStay,
  onSaved,
  onSaveFailed,
  children,
}: {
  context: WidgetEditContext;
  label: string;
  heading?: HeadingOnBoard;
  onLook?: (look: CardLook | undefined) => void;
  leaveRef: RefObject<LeaveSettings | null>;
  onHeld?: (held: boolean) => void;
  onStay?: () => void;
  onSaved: () => void;
  onSaveFailed?: () => void;
  // Under the settings: Remove widget.
  children: ReactNode;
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
  const failing = useFailing(status);
  const { asked, stay, drop } = useLeaving(leaveRef, { status, failing, saveNow }, onHeld, onStay);
  const feedHealth = useFeedHealth(widget.type === "feed");
  const group = INSTANCE_GROUPS.find((g) => g.type === widget.type);
  const siteWide = SITE_WIDE[widget.type];
  const settings = (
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
            placeOn={context.placeOn}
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
            {siteWide ? `${siteWide.text}.` : "It has nothing to set up but its look and who sees it: it shows what it shows."} Its size and place are set right
            here on the page.
          </Hint>
          {siteWide?.link && (
            <Link href={siteWide.href ?? widgetSettings(widget.id)} className="text-sm text-ink-70 underline hover:text-ink-90">
              {siteWide.link}
            </Link>
          )}
        </div>
      )}
      <WhoSeesCard w={widget} boards={context.boards} onChange={(visibility) => setWidget((w) => applyInstancePatch(w, { visibility }))} />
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
        <span className="text-ink-50">{failing ? "Not saved yet" : status === "idle" ? "Changes save as you make them" : <SaveStatus status={status} error={error} />}</span>
        <button type="button" onClick={saveNow} disabled={!canSaveNow} className={buttonClasses("ghost", "sm")}>
          Save now
        </button>
      </div>
      {/* They stayed gray after a new fill, border and accent (#1250). */}
      <p className="text-xs text-ink-55">Undo and Revert are for the layout: they leave what you change here as it is.</p>
    </div>
  );
  return (
    <>
      {/* Over the settings, in sight however far down them (#1392): it was
          said under the last of them. */}
      {failing && (
        <div className="flex shrink-0 flex-col gap-2 border-b border-fg/10 px-4 py-2">
          <div className="flex items-center justify-between gap-3">
            <SaveStatus status={status} error={error} />
            <TryAgain saveNow={saveNow} />
          </div>
          {asked && (
            <LeaveWithout
              onStay={stay}
              onLeave={drop}
              leaveTitle="Leave these settings as they were last saved"
              className="flex flex-wrap items-center gap-2 pb-1 text-sm text-ink-80"
            />
          )}
        </div>
      )}
      <PanelBody>
        {settings}
        {children}
      </PanelBody>
    </>
  );
}

// Every way out of the settings (#1392), as the layout editor's own leaving
// goes: what's still to be saved is, and what couldn't be is tried again, and
// if it still can't, it's asked whether to go without it.
function useLeaving(
  leaveRef: RefObject<LeaveSettings | null>,
  { status, failing, saveNow }: { status: SaveState; failing: boolean; saveNow: () => void },
  onHeld?: (held: boolean) => void,
  onStay?: () => void
) {
  const [leaving, setLeaving] = useState(false);
  const [asked, setAsked] = useState(false);
  const goRef = useRef<(() => boolean) | null>(null);
  const dropped = useRef(false);
  const held = status === "saving" || status === "error";
  // Tried again, or typed on: they're staying, unless leaving again is what
  // tried it.
  const [stayed, setStayed] = useState(false);
  const [was, setWas] = useState(status);
  if (was !== status) {
    setWas(status);
    if (was === "error" && asked) {
      setAsked(false);
      if (!leaving) setStayed(true);
    }
  }
  const now = useRef({ held, saveNow });
  useEffect(() => {
    now.current = { held, saveNow };
  });
  const leave = useCallback<LeaveSettings>((go) => {
    if (!now.current.held) return go();
    goRef.current = go;
    setLeaving(true);
    now.current.saveNow();
    return false;
  }, []);
  useEffect(() => {
    leaveRef.current = leave;
    return () => {
      leaveRef.current = null;
    };
  }, [leaveRef, leave]);
  // Once the save it waited for has settled.
  const heard = leaving && status !== "saving";
  useEffect(() => {
    if (!heard) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLeaving(false);
    if (status === "error") return setAsked(true);
    goRef.current?.();
    goRef.current = null;
  }, [heard, status]);
  useEffect(() => {
    onHeld?.(held);
    return () => onHeld?.(false);
  }, [held, onHeld]);
  useEffect(() => {
    if (!failing) return;
    // The browser asks before a reload, or the tab's closing, loses it.
    const ask = (e: BeforeUnloadEvent) => {
      if (!dropped.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [failing]);
  const stay = useCallback(() => {
    goRef.current = null;
    setAsked(false);
    onStay?.();
  }, [onStay]);
  useEffect(() => {
    if (!stayed) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStayed(false);
    stay();
  }, [stayed, stay]);
  const drop = () => {
    const go = goRef.current;
    goRef.current = null;
    dropped.current = true;
    setAsked(false);
    go?.();
  };
  return { asked, stay, drop };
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
  async function remove() {
    // Asked again: one just added wasn't on this board yet when its settings
    // opened. The button stays as it is: turned off, it'd lose the keyboard's
    // place, which the question gives back.
    const on = await fetchWidgetForEditing(id).then((c) => c.boards, () => boards);
    const where = on.length === 0 ? "It isn't on any board right now." : `It comes off ${on.length === 1 ? `the ${on[0]} board` : `these boards: ${on.join(", ")}`}.`;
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
