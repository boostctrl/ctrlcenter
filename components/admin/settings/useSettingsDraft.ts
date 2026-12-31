"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Audience, AlertType, Board, BoardVisibility, Integration, KioskView, MarkedIntegration, Settings, SettingsInput, WidgetInstance } from "@/lib/schema";
import {
  type WebhookService,
  feedUrls,
  MAX_BOARDS,
  newBoardId,
  integrationSchema,
} from "@/lib/schema";
import { packByRef, type ThemePack } from "@/lib/theme";
import { followGallery, galleryPacks, withDefaultTheme, withLightTheme, withLookBefore, withLookNow } from "@/lib/site-theme";
import { OWN_TYPE_KEYS, editedOwnType, recordOwnType, siteOwnTypeFrom } from "@/lib/theme-schedule";
import { newThemeId } from "@/lib/prefs";
import { instanceLabels } from "@/lib/widgets/labels";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { ChangedElsewhere, GoneElsewhere } from "../editor/changedElsewhere";
import { asStored } from "../integrations/integrationDraft";
import { useAutosave, type SaveOptions, type SaveState } from "../useAutosave";
import { settingsPatch } from "../settingsPatch";
import { deleteBoardAndCards, fetchWidgetForEditing, saveBoards, saveIntegrations, saveSettingsPatch } from "../settingsApi";
import { CARDS_GO_TOO, alsoTheirCards, boardsNow, deleteBoardTitle, onlyOn } from "../boards/boardView";
import { applyListPatch, diffList } from "@/lib/list-patch";
import { withoutWidgets } from "@/lib/layout";
import { sameValue } from "@/lib/same-value";
import { remapWidgetGroups } from "@/lib/groups";
import type { GalleryChange } from "../useAdminData";
import type { GroupMerges } from "../useGroups";
import { integrationLabels, type ServiceId } from "@/lib/services/ids";
import { reorder } from "../useReorder";
import { useKeyedRows } from "./useKeyedRows";

// The settings form's state: the draft settings object, the autosave that
// persists it, and the per-section updaters every section component edits
// it through. One hook so the sections share a single draft and autosave.

type Row = Board["layout"]["sections"][number];

// The settings the site's look is made of, and its bar's.
const LOOK_KEYS = ["theme", "themeSchedule", "timezone", "weather", "siteBar", "search"] as const satisfies readonly (keyof Settings)[];

// A widget as its editor has it: a feed card without blank addresses, and with
// a row to type into when it has none.
export const asEdited = (w: WidgetInstance): WidgetInstance => (w.type === "feed" ? { ...w, urls: feedUrls(w).length > 0 ? feedUrls(w) : [""] } : w);

export function useSettingsDraft(
  initialSettings: Settings,
  initialWidgets: WidgetInstance[],
  initialBoards: Board[],
  initialIntegrations: Integration[],
  themePacks: ThemePack[],
  // The group merges made since this draft was seeded (#398).
  groupMerges: GroupMerges = { seq: 0, map: {} },
  // Given the settings once a change to what the site looks like is stored.
  onLook?: (stored: Settings) => void
) {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  // The widget instances (#297), as stored. Nothing here saves them: a
  // widget's editor on Boards & widgets stores it itself, one widget at a
  // time, exactly as the panel beside a board does (#588), and hands the
  // result to adoptWidgets. The list was saved from this draft until then,
  // which raced the panel. A feed card's blank URL rows are trimmed up front
  // (the resolved list, like the home page uses), so a half-typed row saved
  // earlier doesn't linger; one with none left keeps a row to type into, as
  // it had when added: its box was gone on reopening (#951).
  const [widgets, setWidgets] = useState<WidgetInstance[]>(() => initialWidgets.map(asEdited));
  // Persistence is automatic: every change debounce-saves via useAutosave —
  // only the keys that changed since the last successful save (settingsPatch),
  // so this tab can't revert what another surface saved meanwhile. `saved`
  // starts as the initial state; useAutosave serializes saves, and a failed
  // save leaves it unchanged so its keys go out again with the next one.
  const saved = useRef<Settings>(settings);
  const lookRef = useRef(onLook);
  useEffect(() => {
    lookRef.current = onLook;
  });
  const looked = () => lookRef.current?.(saved.current);
  const save = useCallback(async (next: Settings, opts?: SaveOptions) => {
    const patch = settingsPatch(saved.current, next);
    if (Object.keys(patch).length === 0) return;
    await saveSettingsPatch(patch as SettingsInput, { keepalive: opts?.keepalive });
    saved.current = next;
    if (LOOK_KEYS.some((k) => k in patch)) looked();
  }, []);
  const settingsSave = useAutosave(settings, save);
  // Who the Media page is for, as the permission sets just stored have it
  // (#1183): taken in as stored, so nothing here sends it again.
  const adoptMediaWho = useCallback((who: Settings["media"]["who"]) => {
    saved.current = { ...saved.current, media: { ...saved.current.media, who } };
    setSettings((s) => (s.media.who === who ? s : { ...s, media: { ...s.media, who } }));
  }, []);
  // A group merge, on any admin page, moved the widgets' filters on
  // the server (#398): move them here too, so a widget's editor shows the
  // surviving group and its next save doesn't send the old id back.
  const appliedMerge = useRef(groupMerges.seq);
  useEffect(() => {
    if (groupMerges.seq === appliedMerge.current) return;
    appliedMerge.current = groupMerges.seq;
    setWidgets((ws) => remapWidgetGroups(ws, groupMerges.map));
  }, [groupMerges]);
  // The boards (#298), with their own autosave to /api/boards. A board's rows
  // go out only when this form changed them since the last save, so it can't
  // overwrite an arrangement the on-page editor saved meanwhile. Each list
  // goes out as what changed since its last successful save (#396), never as
  // the whole page-load copy; a failed save leaves the snapshot, so the
  // change goes out again with the next one.
  const [boards, setBoards] = useState<Board[]>(initialBoards);
  const savedBoards = useRef<Board[]>(initialBoards);
  const latestBoards = useRef(boards);
  // A row is being dragged: its board isn't changed under it.
  const boardsHeld = useRef(false);
  const holdBoards = useCallback((on: boolean) => void (boardsHeld.current = on), []);
  useEffect(() => {
    latestBoards.current = boards;
  });
  // What a save that failed held: stored all the same, when only its answer
  // was lost.
  const unsureBoards = useRef<Board[]>([]);
  // Which boards exist on the server yet: a new board's page 404s until its
  // first save lands, so its Arrange link waits for this.
  const [savedBoardIds, setSavedBoardIds] = useState<ReadonlySet<string>>(
    () => new Set(initialBoards.map((b) => b.id))
  );
  const boardsSave = useAutosave(boards, async (next, opts) => {
    // Each board as the API takes it, its layout only when this form changed
    // it, with the one it was changed from, so a change made on the board
    // itself since isn't undone (#1314); the diff then keeps the boards this
    // form didn't touch out of the save (#396).
    const meta = ({ id, name, visibility, icon, theme, kiosk, audience }: Board) => ({
      id,
      name,
      visibility,
      // Sent ("" for none) so clearing one here sticks; the audience (#423)
      // likewise, null for none.
      icon: icon ?? "",
      theme: theme ?? "",
      kiosk: kiosk ?? "layout",
      audience: audience ?? null,
    });
    const asSent = (b: Board) => ({ ...meta(b), layout: b.layout });
    const item = (b: Board, withLayout: boolean) => ({
      ...meta(b),
      ...(withLayout ? { layout: { sections: b.layout.sections, ...own(b), was: had(b.id) } } : {}),
    });
    // A phone's list and the sections only where they're not what the page had:
    // left out, what's stored stays. A board not stored yet has none there.
    const own = ({ id, layout }: Board) => {
      const other = (key: "phone" | "areas") => (had(id) ?? [{} as Board["layout"]]).some((l) => !sameValue(l[key], layout[key]));
      return { ...(other("phone") && { phone: layout.phone ?? null }), ...(other("areas") && { areas: layout.areas ?? null }) };
    };
    const before = new Map(savedBoards.current.map((b) => [b.id, b]));
    const had = (id: string) => {
      const layouts = [before.get(id), unsureBoards.current.find((b) => b.id === id)].flatMap((b) => b?.layout ?? []);
      return before.has(id) ? layouts : undefined;
    };
    const patch = diffList(
      savedBoards.current.map((b) => item(b, false)),
      next.map((b) => item(b, JSON.stringify(before.get(b.id)?.layout) !== JSON.stringify(b.layout)))
    );
    if (!patch) return;
    let stored: Board[] | null;
    try {
      stored = await saveBoards(patch, { keepalive: opts?.keepalive });
    } catch (e) {
      unsureBoards.current = next;
      throw e;
    }
    unsureBoards.current = [];
    // And what was changed elsewhere (#1374), unless there's another change
    // here by now, or one being made: the next save's answer has it.
    const now = stored && boardsNow(savedBoards.current, next, stored);
    const taken = now && !sameValue(now.map(asSent), next.map(asSent)) && sameValue(latestBoards.current, next) && !boardsHeld.current ? now : null;
    savedBoards.current = taken ?? next;
    setSavedBoardIds(new Set(savedBoards.current.map((b) => b.id)));
    if (!taken) return;
    setBoards(taken);
    // A card made elsewhere is on them before this page has it.
    const known = new Set(widgets.map((w) => w.id));
    const made = new Set(taken.flatMap((b) => b.layout.sections.map((r) => r.widget)).filter((id) => !known.has(id)));
    for (const id of made)
      void fetchWidgetForEditing(id)
        .then(({ widget }) => setWidgets((ws) => (!widget || ws.some((w) => w.id === id) ? ws : [...ws, widget])))
        // It's kept where it is (inOrder), and shows after a reload.
        .catch(() => undefined);
  });
  const toast = useToast();
  const [integrations, setIntegrations] = useState<Integration[]>(initialIntegrations);
  const savedIntegrations = useRef<Integration[]>(initialIntegrations);
  // adoptIntegrations, below, which is made of this save.
  const takeIn = useRef<(change: (list: Integration[]) => Integration[]) => void>(() => {});
  const integrationsSave = useAutosave(integrations, async (next, opts) => {
    const patch = diffList(savedIntegrations.current, next);
    if (!patch) return;
    const { upsert = [], ...rest } = patch;
    // One at a time, as each can have been changed elsewhere (#1529): what this
    // page changed goes in, its inbound webhook, and the rest comes in as it's
    // stored. A webhook changed there too is shown as it is there.
    for (const i of upsert) {
      const was = savedIntegrations.current.find((o) => o.id === i.id);
      let now: MarkedIntegration | undefined;
      try {
        [now] = await saveIntegrations({ upsert: [i], was: was ? [asStored(was)] : [] }, { keepalive: opts?.keepalive });
      } catch (e) {
        const newer = e instanceof ChangedElsewhere ? (e.now as MarkedIntegration) : null;
        if (!newer && !(e instanceof GoneElsewhere)) throw e;
        takeIn.current((list) => (newer ? list.map((o) => (o.id === i.id ? newer : o)) : list.filter((o) => o.id !== i.id)));
        const label = integrationLabels(next)[i.id];
        toast(
          newer
            ? `${label}'s inbound webhook was changed elsewhere meanwhile. This shows the newer one, and yours isn't saved.`
            : `${label} was deleted elsewhere meanwhile, and its inbound webhook with it.`,
          "error"
        );
        continue;
      }
      savedIntegrations.current = applyListPatch(savedIntegrations.current, { upsert: [i] });
      // An address just made stays in sight.
      const stored = now;
      if (stored) takeIn.current((list) => list.map((o) => (o.id === i.id ? { ...stored, webhook: o.webhook } : o)));
    }
    if (Object.keys(rest).length === 0) return;
    await saveIntegrations(rest, { keepalive: opts?.keepalive });
    savedIntegrations.current = applyListPatch(savedIntegrations.current, rest);
  });
  // One status for the header: saving while any is, else the latest error.
  const saves = [settingsSave, boardsSave, integrationsSave];
  const status: SaveState = saves.some((x) => x.status === "saving")
    ? "saving"
    : saves.some((x) => x.status === "error")
      ? "error"
      : saves.some((x) => x.status === "saved")
        ? "saved"
        : "idle";
  const error = saves.map((x) => x.error).find((e) => e) ?? null;
  // The manual option (#589): send whatever is waiting out its pause at
  // once, and try again what failed.
  const saveNow = () => saves.forEach((x) => x.saveNow());
  const canSaveNow = saves.some((x) => x.canSaveNow);
  // Store a change to the settings at once, from an in-place editor (#589):
  // an alert channel, an announcement. The editor waits on it and shows its
  // own state. What was stored is then taken into the draft and the copy the
  // autosave is diffed against alike, so nothing is sent twice, and into a
  // save that's waiting, so it isn't undone (#1336). `change` is applied to
  // whatever each holds by then, so it must only touch its own item.
  // Its turn comes after an autosave already on its way: sent beside one, it
  // could land first, and the older settings over it.
  const adoptSettings = (change: (s: Settings) => Settings) => {
    saved.current = change(saved.current);
    settingsSave.rebase(change);
    setSettings(change);
  };
  // As the page goes away there's no turn to wait for.
  const inLine = <R,>(task: () => Promise<R>, opts?: SaveOptions): Promise<R> => (opts?.keepalive ? task() : settingsSave.queue(task));
  const storeSettings = (change: (s: Settings) => Settings, opts?: SaveOptions) =>
    inLine(async () => {
      const patch = settingsPatch(saved.current, change(saved.current));
      if (Object.keys(patch).length > 0) await saveSettingsPatch(patch as SettingsInput, { keepalive: opts?.keepalive });
      adoptSettings(change);
    }, opts);
  const confirm = useConfirm();

  const theme = settings.theme;
  // The themes the site names, for its type: the default, and light mode's
  // own where it has one.
  const named = (t: Settings["theme"]) =>
    [t.preset ? packByRef(themePacks, t.preset) : undefined, t.presetLight ? packByRef(themePacks, t.presetLight) : undefined] as const;
  // An edit on Site look. One to a font or a type setting changes that one
  // setting in both: what the site wears and its own (`ownType`, #1289),
  // which is what a theme without the setting is worn in, and what comes
  // back when the theme that brought the rest stops being the default.
  // Without that, Text size set to Standard under a theme with a number
  // font made the whole of its type settings the site's, for good.
  const updateTheme = (patch: Partial<Settings["theme"]>) =>
    setSettings((s) => {
      const next = { ...s.theme, ...patch };
      if (!OWN_TYPE_KEYS.some((k) => k in patch)) return { ...s, theme: next };
      const [dark, light] = named(s.theme);
      const own = editedOwnType(siteOwnTypeFrom(s.theme, dark, light), s.theme, next);
      return { ...s, theme: recordOwnType(next, own, dark, light) };
    });

  const alerts = settings.alerts;
  const updateAlerts = (patch: Partial<Settings["alerts"]>) =>
    setSettings((s) => ({ ...s, alerts: { ...s.alerts, ...patch } }));
  // The channels themselves (#291) are stored from the Alerts page, each from
  // its own editor (#589, storeSettings).

  // The integrations (#300): a list of instances with their own autosave.
  const updateIntegration = (id: string, patch: Partial<Integration>) =>
    setIntegrations((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  // A new integration's id is its type's while that's free (so the pre-3.0
  // environment variable applies to it, as to a migrated one), else the type
  // and a short random suffix.
  const addIntegration = (type: ServiceId) =>
    setIntegrations((list) => [
      ...list,
      integrationSchema.parse({
        id: list.some((i) => i.id === type) ? `${type}-${newThemeId().slice(0, 6)}` : type,
        type,
      }),
    ]);
  // Take in a change the Integrations page already stored itself (its editor
  // saves one integration at a time, #586): the list here, the copy the next
  // save is diffed against and a save that's waiting move together, so it
  // isn't sent again, nor undone (#1336).
  // The Media page's feeds (#840) lose a removed integration here as the
  // server's do (keepMediaFeeds), in the draft and in the copy it's diffed
  // against alike, so a later save of the page's settings can't send its
  // id back for a new integration that's taken it.
  const keepFeeds = (list: Integration[]) => {
    const there = new Set(list.map((i) => i.id));
    const prune = (s: Settings): Settings =>
      s.media.integrations.every((id) => there.has(id)) && s.media.leaveOut.every((l) => there.has(l.integration))
        ? s
        : { ...s, media: { ...s.media, integrations: s.media.integrations.filter((id) => there.has(id)), leaveOut: s.media.leaveOut.filter((l) => there.has(l.integration)) } };
    adoptSettings(prune);
  };
  const adoptIntegrations = (change: (list: Integration[]) => Integration[]) => {
    savedIntegrations.current = change(savedIntegrations.current);
    integrationsSave.rebase(change);
    setIntegrations(change);
    keepFeeds(savedIntegrations.current);
  };
  useEffect(() => {
    takeIn.current = adoptIntegrations;
  });
  const removeIntegration = async (id: string, label: string) => {
    const ok = await confirm({
      title: `Remove ${label}?`,
      // Its own inbound webhook goes too (#801).
      message: integrations.find((i) => i.id === id)?.webhook?.enabled
        ? "Its connection settings go with it, and so does its inbound webhook: the address pasted into it stops working. The service itself isn't touched."
        : "Its connection settings go with it. The service itself isn't touched.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setIntegrations((list) => list.filter((i) => i.id !== id));
    keepFeeds(integrations.filter((i) => i.id !== id));
  };

  // Inbound webhooks (#204). Turning one on mints a token if it has none (an
  // integration's own, #801, or a type's from before, WebhooksManager);
  // "Regenerate" rotates it (invalidating the old URL). A random 32-hex token —
  // crypto.randomUUID is available in every browser this admin runs in.
  const webhooks = settings.webhooks;
  const updateWebhooks = (patch: Partial<Settings["webhooks"]>) =>
    setSettings((s) => ({ ...s, webhooks: { ...s.webhooks, ...patch } }));
  const updateWebhookService = (
    service: WebhookService,
    patch: Partial<Settings["webhooks"][WebhookService]>
  ) =>
    setSettings((s) => ({
      ...s,
      webhooks: {
        ...s.webhooks,
        [service]: { ...s.webhooks[service], ...patch },
      },
    }));
  const genWebhookToken = () => crypto.randomUUID().replace(/-/g, "");

  // Take in a change to the widgets that is already stored (#588): one
  // saved from its editor, one added, one removed.
  const adoptWidgets = (change: (list: WidgetInstance[]) => WidgetInstance[]) => setWidgets(change);
  // Likewise for the boards, when the server changed their rows itself
  // (removing a widget takes it off every board), or made one (#827).
  const adoptBoards = (change: (list: Board[]) => Board[]) => {
    savedBoards.current = change(savedBoards.current);
    boardsSave.rebase(change);
    setSavedBoardIds(new Set(savedBoards.current.map((b) => b.id)));
    setBoards(change);
  };
  // Change one board's placed widgets: their order, width, and whether each
  // shows, or its sections with them (#1313). Saved with the boards.
  const updateBoardLayout = (boardId: string, update: (layout: Board["layout"]) => Board["layout"]) =>
    setBoards((bs) => bs.map((b) => (b.id === boardId ? { ...b, layout: update(b.layout) } : b)));
  const updateBoardRows = (boardId: string, update: (rows: Row[]) => Row[]) =>
    updateBoardLayout(boardId, (layout) => ({ ...layout, sections: update(layout.sections) }));

  // Board management (#298): add, rename, reorder, set visibility, delete.
  // Deleting a board takes only its arrangement; the widget instances it
  // placed stay (they're shared, and may sit on other boards).
  const addBoard = (name: string) => {
    if (boards.length >= MAX_BOARDS) return;
    setBoards((bs) => [
      ...bs,
      {
        id: newBoardId(name, bs.map((b) => b.id)),
        name: name.trim(),
        visibility: "public",
        layout: { sections: [] },
      },
    ]);
  };
  // An icon of "" clears it (#316).
  const updateBoard = (
    id: string,
    patch: { name?: string; visibility?: BoardVisibility; icon?: string; theme?: string; kiosk?: KioskView; audience?: Audience | null }
  ) =>
    setBoards((bs) =>
      bs.map((b) => {
        if (b.id !== id) return b;
        const { audience, ...rest } = patch;
        const next = { ...b, ...rest, ...(audience === undefined ? {} : audience ? { audience } : {}) };
        if (audience === null) delete next.audience;
        if (!next.icon) delete next.icon;
        if (!next.theme) delete next.theme;
        if (next.kiosk !== "ambient") delete next.kiosk;
        return next;
      })
    );
  const moveBoard = (from: number, to: number) => setBoards((bs) => reorder(bs, from, to));
  // Answers with the cards deleted with it.
  const removeBoard = async (id: string, label: string): Promise<string[]> => {
    if (boards.length <= 1) return [];
    // Its own cards can go with it (#827): a template's few, left on no
    // board, would still count toward how many a site can have.
    const board = boards.find((b) => b.id === id);
    const known = new Set(widgets.map((w) => w.id));
    const own = board ? onlyOn(board, boards).filter((w) => known.has(w)) : [];
    let cardsToo = false;
    const ok = await confirm({
      title: deleteBoardTitle(label),
      message: "Its arrangement goes with it. The widgets on it stay, ready to place on another board.",
      confirmLabel: "Delete board",
      danger: true,
      ...(own.length > 0 ? { also: { label: alsoTheirCards(own.length), message: CARDS_GO_TOO, set: (on: boolean) => (cardsToo = on) } } : {}),
    });
    if (!ok) return [];
    if (cardsToo) {
      const gone = new Set(await deleteBoardAndCards(id));
      setWidgets((ws) => ws.filter((w) => !gone.has(w.id)));
      adoptBoards((list) =>
        list.filter((b) => b.id !== id).map((b) => ({ ...b, layout: withoutWidgets(b.layout, gone) }))
      );
      return [...gone];
    }
    setBoards((bs) => bs.filter((b) => b.id !== id));
    return [];
  };

  // What the admin calls each widget instance (#297).
  const widgetLabels = instanceLabels(widgets);
  const alertTypeLabel: Record<AlertType, string> = {
    generic: "Generic JSON webhook",
    discord: "Discord",
    slack: "Slack",
    ntfy: "ntfy",
  };
  const alertUrlPlaceholder: Record<AlertType, string> = {
    generic: "https://example.com/hook",
    discord: "https://discord.com/api/webhooks/…",
    slack: "https://hooks.slack.com/services/…",
    ntfy: "https://ntfy.sh/your-topic",
  };

  // The site banner and the status page's announcements are stored from the
  // Announcements page, each from its own editor (#589, storeSettings).
  const announcement = settings.announcement;
  const statusAnnouncements = settings.statusAnnouncements;

  // The list editor below threads a FUNCTIONAL updater through setSettings
  // (update off the latest sub-array, never a render-captured snapshot), so a
  // batched pair of row mutations can't drop data — see useKeyedRows.
  const bangs = settings.search.bangs;
  const setBangs = (
    update: (prev: Settings["search"]["bangs"]) => Settings["search"]["bangs"]
  ) =>
    setSettings((s) => ({ ...s, search: { ...s.search, bangs: update(s.search.bangs) } }));
  const bangRows = useKeyedRows(bangs, setBangs);
  const updateBang = (i: number, patch: Partial<Settings["search"]["bangs"][number]>) =>
    setBangs((list) => list.map((b, idx) => (idx === i ? { ...b, ...patch } : b)));

  // Put a theme on the site, as its default or as light mode's own (an empty
  // ref: light mode as dark), by its gallery key.
  function applyDefaultTheme(ref: string) {
    const pack = packByRef(themePacks, ref);
    if (pack) setSettings((s) => ({ ...s, theme: withDefaultTheme(s.theme, pack, themePacks) }));
  }
  function applyLightDefault(ref: string) {
    const pack = ref ? packByRef(themePacks, ref) : undefined;
    if (pack || !ref) setSettings((s) => ({ ...s, theme: withLightTheme(s.theme, pack, themePacks) }));
  }
  // That theme's new look, or the one from before the update (#1381).
  function applyLookOf(which: "theme" | "light", when: "now" | "before") {
    setSettings((s) => ({ ...s, theme: (when === "now" ? withLookNow : withLookBefore)(s.theme, themePacks, which) }));
  }

  // Store a change to the gallery (#587). The server gives the site's copy of
  // a theme it wears the same edits, in the same write (#937); once stored,
  // they're taken in here, so no save from this page brings the old look
  // back. In line with the settings' own saves, for the same reason.
  function storeGallery(store: () => Promise<GalleryChange>, opts?: SaveOptions) {
    return inLine(async () => {
      const { before, after } = await store();
      const [was, now] = [galleryPacks(before), galleryPacks(after)];
      adoptSettings((s) => {
        const theme = followGallery(s.theme, was, now);
        return theme === s.theme ? s : { ...s, theme };
      });
      looked();
    }, opts);
  }

  // A theme is leaving the gallery. Where the site names it, as its default
  // or for light mode, the site keeps the look it took from it, and what's
  // its own of the fonts and type settings is recorded while the theme can
  // still say (#1289): afterwards there's nothing to compare with, and the
  // theme's fonts would count as the site's own for good. Stored at once,
  // and waited for, so the theme is deleted only after it: a record beside
  // a theme that's still there does no harm, and a theme gone without one
  // can't be put right.
  function forgetTheme(gone: ThemePack) {
    return storeSettings((s) => {
      const is = (ref: string | undefined) => !!ref && !!packByRef([gone], ref);
      if (!is(s.theme.preset) && !is(s.theme.presetLight)) return s;
      const [dark, light] = named(s.theme);
      const own = siteOwnTypeFrom(s.theme, is(s.theme.preset) ? gone : dark, is(s.theme.presetLight) ? gone : light);
      const next = recordOwnType(s.theme, own, is(s.theme.preset) ? undefined : dark, is(s.theme.presetLight) ? undefined : light);
      return JSON.stringify(next.ownType) === JSON.stringify(s.theme.ownType) ? s : { ...s, theme: next };
    });
  }

  return {
    settings,
    setSettings,
    adoptMediaWho,
    status,
    error,
    saveNow,
    canSaveNow,
    storeSettings,
    confirm,
    theme,
    updateTheme,
    alerts,
    updateAlerts,
    adoptWidgets,
    adoptBoards,
    holdBoards,
    updateBoardRows,
    updateBoardLayout,
    integrations,
    updateIntegration,
    addIntegration,
    adoptIntegrations,
    removeIntegration,
    webhooks,
    updateWebhooks,
    updateWebhookService,
    genWebhookToken,
    boards,
    savedBoardIds,
    addBoard,
    updateBoard,
    moveBoard,
    removeBoard,
    widgets,
    widgetLabels,
    alertTypeLabel,
    alertUrlPlaceholder,
    announcement,
    statusAnnouncements,
    bangs,
    setBangs,
    bangRows,
    updateBang,
    applyDefaultTheme,
    storeGallery,
    forgetTheme,
    applyLightDefault,
    applyLookOf,
  };
}

export type SettingsDraft = ReturnType<typeof useSettingsDraft>;
