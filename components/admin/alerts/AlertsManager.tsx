"use client";

import { useCallback, useState } from "react";
import type { AlertChannel, Settings } from "@/lib/schema";
import type { ChannelLog } from "@/lib/delivery-log";
import { EmptyState } from "@/components/kit/states";
import { usePolling } from "@/components/usePolling";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { alertingWidgets, channelKind, channelNamer, widgetAlertName } from "@/lib/alert-channels";
import { alertConditionsOn, integrationLabels } from "@/lib/services/ids";
import { newThemeId } from "@/lib/prefs";
import { buttonClasses } from "@/lib/buttons";
import { useAdmin } from "../AdminContext";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { DragGrip, Switch } from "../ui";
import { reorder, useReorder, dropIndicatorClass } from "../useReorder";
import { ChannelDestination, ChannelEvents, ChannelQuiet } from "../settings/AlertChannelEditor";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import { blankChannel, channelLine, channelSummaries, lastDelivery, newChannelProblem } from "./channelView";
import DeliveryLog from "./DeliveryLog";

// Each channel's recent deliveries (#567), read from the server and read
// again every 30 seconds while the page is open, and at once after a Send
// test (#875), which the old read kept "Trying again since…" over. Null
// until the first read.
function useDeliveryLogs(): { logs: Record<string, ChannelLog> | null; reload: () => void } {
  const [logs, setLogs] = useState<Record<string, ChannelLog> | null>(null);
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const res = await fetch("/api/alerts/deliveries", { cache: "no-store", signal });
      if (!res.ok) return;
      const body = await res.json();
      if (signal.aborted) return;
      setLogs(body && typeof body.channels === "object" && body.channels ? body.channels : {});
    } catch {
      // The rows read without it; the next poll tries again.
    }
  }, []);
  const refresh = usePolling(load, 30_000);
  const reload = useCallback(() => void refresh(), [refresh]);
  return { logs, reload };
}

// The alert channels (#589): a list, each channel opening into the shared
// in-place editor where its row is. They were every channel's whole form at
// once, inside the Alerts card.
//
// A channel is part of the settings (alerts.channels), so the editor stores
// it with a settings save of its own (storeSettings) and waits on that, as
// every other editor waits on its item's save; the switch and the moves on a
// row are stored the same way.

type Channels = AlertChannel[];
const withChannels = (change: (list: Channels) => Channels) => (s: Settings): Settings => ({
  ...s,
  alerts: { ...s.alerts, channels: change(s.alerts.channels) },
});

export default function AlertsManager({ initialEdit, initialSection, initialAdd }: { initialEdit?: string; initialSection?: string; initialAdd?: string }) {
  const { draft: d, monitored, refreshOverview } = useAdmin();
  const { alerts, storeSettings, alertTypeLabel, alertUrlPlaceholder } = d;
  const channels = alerts.channels;
  const toast = useToast();
  const confirm = useConfirm();
  const { logs, reload: reloadLogs } = useDeliveryLogs();
  // When each delivery was, in the admin's own zone, named where it isn't
  // the site's (#747). Quiet hours keep the site's clock, as they say.
  const { timezone: timeZone, zoneTag, timeFormat } = useLocalePrefs();

  // The API widgets (#539) and integrations (#540) that send alerts, for a
  // channel's filter.
  const alertWidgets = alertingWidgets(d.widgets).map((w) => ({ id: w.id, name: widgetAlertName(w, d.widgetLabels) }));
  const labels = integrationLabels(d.integrations);
  const alertIntegrations = d.integrations.filter((i) => alertConditionsOn(i).length > 0).map((i) => ({ id: i.id, name: labels[i.id] }));

  const editor = useItemEditor<AlertChannel>({
    basePath: "/admin/alerts",
    initialEdit,
    initialSection,
    // ?add= (#735): a new channel's editor opens.
    initialAdd: initialAdd ? {} : undefined,
    draftOf: (target) => (target.kind === "new" ? blankChannel(newThemeId()) : (channels.find((c) => c.id === target.id) ?? null)),
    stored: (c) => c,
    validate: (c, target) => (target.kind === "new" ? newChannelProblem(c) : null),
    save: (id, c, opts) => storeSettings(withChannels((list) => list.map((x) => (x.id === id ? c : x))), opts),
    add: async (c) => {
      await storeSettings(withChannels((list) => [...list, c]));
      // As the list names it: a second of one name is "Gotify cam 2".
      toast(`${channelNamer([...channels.filter((x) => x.id !== c.id), c])(c)} added`);
      return { id: c.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const isNew = target?.kind === "new";
  const editing = target !== null;
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });
  // Named as the list will name them, the open one by its draft.
  const shown = draft && openId ? channels.map((c) => (c.id === openId ? draft : c)) : channels;
  const nameOf = channelNamer(isNew && draft ? [...shown, draft] : shown);

  // A change to the list outside an editor: stored at once.
  async function store(change: (list: Channels) => Channels, failed: string) {
    try {
      await storeSettings(withChannels(change));
    } catch (e) {
      toast(e instanceof Error ? e.message : failed, "error");
    }
  }
  const move = (from: number, to: number) => store((list) => reorder(list, from, to), "Couldn't move the channel");
  const { handlers, grip, dragIndex, overIndex, dropEdge } = useReorder(channels, (next) => {
    const order = next.map((c) => c.id);
    void store((list) => [...list].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)), "Couldn't move the channel");
  });

  async function remove(ch: AlertChannel) {
    const name = nameOf(ch);
    const ok = await confirm({
      title: `Remove the ${name} channel?`,
      message: "Nothing more is sent to it, and its settings go with it.",
      confirmLabel: "Remove channel",
      danger: true,
    });
    if (!ok) return;
    try {
      await storeSettings(withChannels((list) => list.filter((c) => c.id !== ch.id)));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove the channel", "error");
      return;
    }
    editor.dropIfOpen(ch.id);
    toast(`Removed ${name}`);
  }

  function renderEditor(ch: AlertChannel) {
    const name = nameOf(ch);
    const summaries = channelSummaries(ch, timeFormat);
    const line = channelLine(ch, name, timeFormat);
    const set = (patch: Partial<AlertChannel>) => editor.update((prev) => ({ ...prev, ...patch }));
    return (
      <InPlaceEditor
        label={isNew ? "New channel" : `Edit ${name}`}
        icon={
          <span aria-hidden className="text-sm font-bold text-ink-70">
            {channelKind(ch).slice(0, 1).toUpperCase()}
          </span>
        }
        title={isNew ? ch.name.trim() || `New ${channelKind(ch)} channel` : name}
        statusLine={line.text}
        statusWarn={line.warn}
        listName="Alerts"
        noun="channel"
        deleteLabel="Remove channel"
        state={state}
        adding={editor.adding}
        section={["events", "quiet", ...(isNew ? [] : ["deliveries"])].includes(editor.section) ? editor.section : "destination"}
        onSection={editor.setSection}
        onClose={editor.requestClose}
        onSaveNow={editor.saveNow}
        onAdd={editor.addNow}
        onDelete={isNew ? undefined : () => void remove(ch)}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discard}
        sections={[
          {
            id: "destination",
            label: "Where it goes",
            summary: summaries.destination,
            content: (
              <ChannelDestination
                channel={ch}
                name={name}
                onChange={set}
                stored={!isNew}
                // The test goes through the stored channel.
                saving={state.dirty || state.save === "saving"}
                formatLabel={alertTypeLabel}
                urlPlaceholder={alertUrlPlaceholder}
                onTested={() => {
                  reloadLogs();
                  // The sidebar counts the channels in trouble.
                  refreshOverview();
                }}
              />
            ),
          },
          {
            id: "events",
            label: "What it hears",
            summary: summaries.events,
            content: <ChannelEvents channel={ch} name={name} onChange={set} apps={monitored} widgets={alertWidgets} integrations={alertIntegrations} />,
          },
          {
            id: "quiet",
            label: "Quiet hours",
            summary: summaries.quiet,
            content: <ChannelQuiet channel={ch} name={name} onChange={set} timeZone={d.settings.timezone} />,
          },
          // A channel not yet added has sent nothing.
          ...(isNew
            ? []
            : [
                {
                  id: "deliveries",
                  label: "Recent deliveries",
                  summary: lastDelivery(logs?.[ch.id], timeZone, zoneTag, timeFormat)?.text ?? (logs ? "Nothing sent yet" : "Reading…"),
                  content: <DeliveryLog log={logs?.[ch.id]} timeZone={timeZone} zoneTag={zoneTag} loaded={logs !== null} />,
                },
              ]),
        ]}
      />
    );
  }

  const editorNode = target && draft ? renderEditor(draft) : null;
  const newChannel = (
    <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
      New channel
    </button>
  );

  return (
    <section aria-labelledby="alert-channels-title" data-editor-host className="glass-card @container flex flex-col gap-1 p-2 [--surface-lift:0px]">
      <div data-steps-aside className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2 pt-2 pb-1">
        <div>
          <h2 id="alert-channels-title" className="text-[15px] leading-snug font-semibold text-ink-90">
            Channels
          </h2>
          <p className="mt-0.5 text-xs text-ink-50">
            {alerts.enabled ? "Where alerts are sent. Each channel hears only what you choose." : "Alerts are off: nothing is sent until they are switched on above."}
          </p>
        </div>
        {/* With none yet it's in the card that says so (#1427). */}
        {channels.length > 0 && newChannel}
      </div>
      {channels.length === 0 && !isNew && (
        <EmptyState data-steps-aside inset title="No channels yet" action={newChannel}>
          Add one to start sending: a webhook (Discord, Slack, ntfy or your own), email, Telegram, Gotify, Pushover, or an Apprise server for
          anything else.
        </EmptyState>
      )}
      {channels.map((ch, index) => {
        if (ch.id === openId) return <div key={ch.id}>{editorNode}</div>;
        const name = nameOf(ch);
        const line = channelLine(ch, name, timeFormat);
        const delivered = lastDelivery(logs?.[ch.id], timeZone, zoneTag, timeFormat);
        const last = index === channels.length - 1;
        return (
          <div
            key={ch.id}
            data-row={ch.id}
            data-steps-aside
            {...(editing ? {} : handlers(index))}
            className={`flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-fg/[0.04] ${dropIndicatorClass(index, { dragIndex, overIndex, dropEdge })} ${
              dragIndex === index ? "opacity-50" : ""
            }`}
          >
            <span className={`flex w-5 shrink-0 justify-center ${editing || channels.length < 2 ? "invisible" : ""}`}>
              <DragGrip {...(editing ? {} : grip(index))} />
            </span>
            <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-medium">
                  <button
                    type="button"
                    data-row-open
                    aria-label={`Edit ${name}`}
                    onClick={(e) => open({ kind: "item", id: ch.id }, e.currentTarget.closest("[data-row]"))}
                    className={`row-open min-w-0 truncate text-left font-medium ${ch.enabled ? "" : "text-ink-70"}`}
                  >
                    {name}
                  </button>
                  {editor.flashId === ch.id && (
                    <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                      Saved
                    </span>
                  )}
                </span>
                {/* What's wrong is told whole, on as many lines as it takes:
                    a phone cut it off before the reason (#1144). */}
                <span className={`block text-xs ${line.warn ? "text-status-warning" : "truncate text-ink-50"}`}>{line.text}</span>
                {delivered && (
                  <span className={`block text-xs ${delivered.warn ? "[overflow-wrap:anywhere] text-status-warning" : "truncate text-ink-50"}`}>
                    {delivered.text}
                  </span>
                )}
              </span>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center">
              <Switch
                checked={ch.enabled}
                onChange={(enabled) => void store((list) => list.map((c) => (c.id === ch.id ? { ...c, enabled } : c)), "Couldn't change the channel")}
                label={`${name} enabled`}
              />
            </label>
            <RowMenu
              label={`More for ${name}`}
              actions={[
                { label: "Edit", onSelect: () => open({ kind: "item", id: ch.id }) },
                { label: "Move up", onSelect: () => void move(index, index - 1), disabled: editing || index === 0 },
                { label: "Move down", onSelect: () => void move(index, index + 1), disabled: editing || last },
                { label: "Move to top", onSelect: () => void move(index, 0), disabled: editing || index === 0 },
                { label: "Move to end", onSelect: () => void move(index, channels.length - 1), disabled: editing || last },
                { label: "Remove channel", onSelect: () => void remove(ch), danger: true },
              ]}
            />
          </div>
        );
      })}
      {isNew && editorNode}
    </section>
  );
}
