"use client";

import type { AnnouncementConfig, Settings, StatusAnnouncement } from "@/lib/schema";
import { ANNOUNCEMENT_TONES, STATUS_ANNOUNCEMENT_KINDS } from "@/lib/schema";
import { STATUS_ANNOUNCEMENT_KIND_META, announcementState, windowProblem } from "@/lib/status-announcements";
import { newThemeId } from "@/lib/prefs";
import { buttonClasses } from "@/lib/buttons";
import { EmptyState } from "@/components/kit/states";
import { ChipGroup, ChipToggles } from "@/components/ChipGroup";
import { useNow } from "@/components/useNow";
import { useLocalePrefs } from "@/components/PrefsProvider";
import { useAdmin } from "../AdminContext";
import { useConfirm } from "../Confirm";
import { useToast } from "../Toast";
import { Hint, SelectField, Switch, TextArea, TextField, ToggleRow, controlClasses, fieldLabelClasses } from "../ui";
import { STATUS_STATE_LABELS, TONE_LABELS } from "../settings/constants";
import { isoToZoneInput, zoneInputToIso } from "../settings/datetime";
import { zoneName, type TimeFormat } from "@/lib/datetime";
import InPlaceEditor from "../editor/InPlaceEditor";
import RowMenu from "../editor/RowMenu";
import { useItemEditor } from "../editor/useItemEditor";
import type { Target } from "../editor/editorMachine";
import {
  BANNER_ID,
  announcementLine,
  announcementName,
  bannerLine,
  blankAnnouncement,
  incidentAbout,
  excerpt,
  kindLine,
  newAnnouncementProblem,
  scheduleLine,
  type AnnouncementDraft,
} from "./announcementView";

// The Announcements page (#589): the site banner, the status page's
// announcements and its maintenance windows as one list, each opening into
// the shared in-place editor where its row is. They were two cards with
// every announcement's whole form open at once.
//
// All of them are part of the settings, so the editor stores its item with a
// settings save of its own (storeSettings) and waits on it.

// The hours the two examples give, by the admin's clock (#1260).
const EXAMPLE_HOURS: Record<TimeFormat, string> = { "12h": "10–11pm", "24h": "22:00–23:00" };

const MARKDOWN = "Supports inline **bold**, *italic*, `code` and [links](https://…) (http/https only). Raw HTML is shown as plain text, never rendered.";

export default function AnnouncementsManager({
  initialEdit,
  initialAdd,
  about,
}: {
  initialEdit?: string;
  initialAdd?: string;
  // The app an incident is about, and since when it's been down.
  about?: { app: string; since: number };
}) {
  const { draft: d, items: { apps } } = useAdmin();
  const { announcement, statusAnnouncements, storeSettings } = d;
  const toast = useToast();
  const confirm = useConfirm();
  // A ticking clock, so each announcement's state (Active, Scheduled,
  // Expired) stays current without a reload.
  const now = useNow(30_000);
  // The zone the form's times are in, and the rows': the admin's own, as
  // chosen in Preferences, else this browser's (#747). Where it isn't the
  // site's, the rows name it.
  const { timezone: zone, zoneTag: tag, timeFormat } = useLocalePrefs();
  const hours = EXAMPLE_HOURS[timeFormat];

  const withList = (change: (list: StatusAnnouncement[]) => StatusAnnouncement[]) => (s: Settings): Settings => ({
    ...s,
    statusAnnouncements: change(s.statusAnnouncements),
  });

  const editor = useItemEditor<AnnouncementDraft>({
    basePath: "/admin/announcements",
    initialEdit,
    // ?add= (#735): a new announcement's editor opens; ?add=maintenance, a
    // maintenance window's, and ?add=incident an incident's (#968).
    initialAdd: initialAdd
      ? initialAdd === "maintenance" || initialAdd === "incident"
        ? { seed: { kind: "status", value: { ...blankAnnouncement(newThemeId()), kind: initialAdd, ...(about ? incidentAbout(apps.find((a) => a.id === about.app)?.name, about.since, now) : null) } } }
        : {}
      : undefined,
    draftOf: (target) => {
      if (target.kind === "new") return { kind: "status", value: blankAnnouncement(newThemeId()) };
      if (target.id === BANNER_ID) return { kind: "banner", value: announcement };
      const found = statusAnnouncements.find((a) => a.id === target.id);
      return found ? { kind: "status", value: found } : null;
    },
    stored: (x) => x.value,
    validate: (x, target) => (target.kind === "new" && x.kind === "status" ? newAnnouncementProblem(x.value) : null),
    save: (id, x, opts) =>
      x.kind === "banner"
        ? storeSettings((s) => ({ ...s, announcement: x.value }), opts)
        : storeSettings(
            withList((list) => list.map((a) => (a.id === id ? x.value : a))),
            opts
          ),
    add: async (x) => {
      if (x.kind !== "status") throw new Error("There is one banner.");
      await storeSettings(withList((list) => [...list, x.value]));
      toast(`${announcementName(x.value)} added`);
      return { id: x.value.id };
    },
  });
  const { target, draft, state } = editor;
  const openId = target?.kind === "item" ? target.id : null;
  const isNew = target?.kind === "new";
  const open = (next: Target, anchor?: Element | null) => editor.requestOpen(next, { anchor });

  async function store(change: (s: Settings) => Settings, failed: string) {
    try {
      await storeSettings(change);
    } catch (e) {
      toast(e instanceof Error ? e.message : failed, "error");
    }
  }

  async function remove(a: StatusAnnouncement) {
    const name = announcementName(a);
    const ok = await confirm({
      title: `Remove ${name}?`,
      message: a.kind === "maintenance" && a.apps.length > 0 ? "Its apps alert and count toward uptime as usual again." : "It comes off the status page.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await storeSettings(withList((list) => list.filter((x) => x.id !== a.id)));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove the announcement", "error");
      return;
    }
    editor.dropIfOpen(a.id);
    toast(`Removed ${name}`);
  }

  function renderEditor(x: AnnouncementDraft) {
    const shared = {
      listName: "Announcements",
      state,
      adding: editor.adding,
      onSection: editor.setSection,
      onClose: editor.requestClose,
      onSaveNow: editor.saveNow,
      onAdd: editor.addNow,
      onKeepEditing: editor.keepEditing,
      onDiscard: editor.discard,
    };
    if (x.kind === "banner") {
      const b = x.value;
      const set = (patch: Partial<AnnouncementConfig>) =>
        editor.update((prev) => (prev.kind === "banner" ? { kind: "banner", value: { ...prev.value, ...patch } } : prev));
      return (
        <InPlaceEditor
          {...shared}
          label="Edit the site banner"
          icon={<Glyph>B</Glyph>}
          title="Site banner"
          statusLine={bannerLine(b)}
          noun="banner"
          section={editor.section || "message"}
          sections={[
            {
              id: "message",
              label: "Message",
              summary: excerpt(b.message, 40) || "Nothing written yet",
              content: (
                <>
                  <TextArea
                    label="Message"
                    value={b.message}
                    onChange={(e) => set({ message: e.target.value })}
                    rows={3}
                    placeholder={`**Maintenance tonight** ${hours} — [status](https://…)`}
                    hint={MARKDOWN}
                  />
                  <SelectField label="Tone" value={b.tone} onChange={(e) => set({ tone: e.target.value as AnnouncementConfig["tone"] })}>
                    {ANNOUNCEMENT_TONES.map((t) => (
                      <option key={t} value={t}>
                        {TONE_LABELS[t]}
                      </option>
                    ))}
                  </SelectField>
                </>
              ),
            },
            {
              id: "display",
              label: "Display",
              summary: b.enabled ? (b.dismissible ? "On, and can be closed" : "On, until you turn it off") : "Off",
              content: (
                <>
                  <ToggleRow
                    label="Show the banner"
                    hint="Across the top of every page, for everyone, until you turn it off. It needs a message to show."
                    checked={b.enabled}
                    onChange={(enabled) => set({ enabled })}
                  />
                  <ToggleRow
                    label="Dismissible"
                    hint="Let visitors close it; it returns if you change the message."
                    checked={b.dismissible}
                    onChange={(dismissible) => set({ dismissible })}
                  />
                </>
              ),
            },
          ]}
        />
      );
    }

    const a = x.value;
    const set = (patch: Partial<StatusAnnouncement>) =>
      editor.update((prev) => (prev.kind === "status" ? { kind: "status", value: { ...prev.value, ...patch } } : prev));
    const name = announcementName(a);
    const when = announcementState(a, now);
    const problem = windowProblem(a);
    return (
      <InPlaceEditor
        {...shared}
        label={isNew ? "New announcement" : `Edit ${name}`}
        icon={<Glyph>{STATUS_ANNOUNCEMENT_KIND_META[a.kind].label.slice(0, 1)}</Glyph>}
        title={isNew ? a.title.trim() || "New announcement" : name}
        statusLine={isNew ? "On the status page once it is added" : `${STATUS_STATE_LABELS[when]} · ${announcementLine(a, { state: when, timeZone: zone, tag, timeFormat })}`}
        noun="announcement"
        deleteLabel="Remove"
        onDelete={isNew ? undefined : () => void remove(a)}
        section={editor.section || "message"}
        sections={[
          {
            id: "message",
            label: "Message",
            summary: kindLine(a),
            content: (
              <>
                <TextField label="Title" value={a.title} onChange={(e) => set({ title: e.target.value })} />
                <TextArea
                  label="Message"
                  value={a.body}
                  onChange={(e) => set({ body: e.target.value })}
                  rows={2}
                  placeholder={`Upgrading the NAS ${hours} — some services may blip. [details](https://…)`}
                  hint={MARKDOWN}
                />
                <div className="flex flex-col gap-1.5">
                  <span className={fieldLabelClasses}>Kind</span>
                  <ChipGroup
                    label="Announcement kind"
                    equal
                    options={STATUS_ANNOUNCEMENT_KINDS.map((k) => ({ value: k, label: STATUS_ANNOUNCEMENT_KIND_META[k].label }))}
                    value={a.kind}
                    onChange={(kind) => set({ kind })}
                  />
                </div>
                {a.kind === "maintenance" && apps.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <span className={fieldLabelClasses}>Apps under maintenance</span>
                    <ChipToggles
                      label={`${name}: apps under maintenance`}
                      options={apps.map((app) => ({ value: app.id, label: app.name }))}
                      selected={a.apps}
                      onChange={(ids) => set({ apps: ids })}
                    />
                    <Hint>
                      {a.apps.length === 0 && "Choose the apps it covers: with none, no alerts are held. "}
                      While the window is on, their cards say <em>Maintenance</em> to anyone signed in, monitored or not, their alerts
                      are held, and their downtime shows as maintenance, outside uptime. An integration&apos;s own alerts, such as a
                      full pool on TrueNAS, still go out.
                    </Hint>
                  </div>
                )}
              </>
            ),
          },
          {
            id: "schedule",
            label: "Schedule",
            summary: scheduleLine(a, when),
            content: (
              <>
                <div className="grid grid-cols-1 gap-3 @[30rem]:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-sm">
                    <span className={fieldLabelClasses}>Starts (optional)</span>
                    <input
                      type="datetime-local"
                      value={isoToZoneInput(a.startsAt, zone)}
                      onChange={(e) => set({ startsAt: zoneInputToIso(e.target.value, zone) })}
                      className={controlClasses}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm">
                    <span className={fieldLabelClasses}>Ends (optional)</span>
                    <input
                      type="datetime-local"
                      value={isoToZoneInput(a.endsAt, zone)}
                      onChange={(e) => set({ endsAt: zoneInputToIso(e.target.value, zone) })}
                      className={controlClasses}
                    />
                  </label>
                </div>
                {problem !== null && (
                  <p role="status" className="text-xs text-status-warning">
                    {problem === "end-before-start" ? "This ends before it starts. " : "This end time can't be read. "}
                    {a.kind === "maintenance" && a.apps.length > 0
                      ? "Until it's fixed the window counts as over, so its apps alert and count toward uptime as usual."
                      : "Until it's fixed the end is ignored, and it shows until you remove it."}
                  </p>
                )}
                <Hint>
                  With a start in the future it shows as scheduled; once its end passes it stops showing. Leave both empty to show it until you remove
                  it. Times are in {zoneName(zone)} time; visitors see them in their own.
                </Hint>
              </>
            ),
          },
        ]}
      />
    );
  }

  const editorNode = target && draft ? renderEditor(draft) : null;
  const newAnnouncement = (
    <button type="button" data-new-item="" onClick={(e) => open({ kind: "new" }, e.currentTarget)} className={buttonClasses("primary", "sm")}>
      New announcement
    </button>
  );

  return (
    <section aria-labelledby="announcements-title" data-editor-host className="glass-card @container flex flex-col gap-1 p-2 [--surface-lift:0px]">
      <div data-steps-aside className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2 pt-2 pb-1">
        <div>
          <h2 id="announcements-title" className="text-[15px] leading-snug font-semibold text-ink-90">
            What visitors are told
          </h2>
          <p className="mt-0.5 text-xs text-ink-50">
            The banner runs across every page. Announcements and maintenance windows are posted on the status page, with or without the status checks, and are on the calendar page and your calendar cards.
          </p>
        </div>
        {/* With none yet it's in the card that says so (#1427). */}
        {statusAnnouncements.length > 0 && newAnnouncement}
      </div>

      {openId === BANNER_ID ? (
        <div>{editorNode}</div>
      ) : (
        <Row
          id={BANNER_ID}
          name="Site banner"
          line={bannerLine(announcement)}
          muted={!announcement.enabled}
          flash={editor.flashId === BANNER_ID}
          onOpen={(anchor) => open({ kind: "item", id: BANNER_ID }, anchor)}
          end={
            <label className="flex shrink-0 cursor-pointer items-center">
              <Switch
                checked={announcement.enabled}
                onChange={(enabled) => void store((s) => ({ ...s, announcement: { ...s.announcement, enabled } }), "Couldn't change the banner")}
                label="Show the site banner"
              />
            </label>
          }
        />
      )}

      {statusAnnouncements.map((a) => {
        if (a.id === openId) return <div key={a.id}>{editorNode}</div>;
        const name = announcementName(a);
        const when = announcementState(a, now);
        return (
          <Row
            key={a.id}
            id={a.id}
            name={name}
            line={announcementLine(a, { state: when, timeZone: zone, tag, timeFormat })}
            warn={windowProblem(a) !== null}
            muted={when === "expired"}
            flash={editor.flashId === a.id}
            onOpen={(anchor) => open({ kind: "item", id: a.id }, anchor)}
            end={
              <>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[0.7rem] font-medium ${
                    when === "active" ? "bg-status-up/15 text-ink-90" : "bg-fg/10 text-ink-70"
                  }`}
                >
                  {STATUS_STATE_LABELS[when]}
                </span>
                <RowMenu
                  label={`More for ${name}`}
                  actions={[
                    { label: "Edit", onSelect: () => open({ kind: "item", id: a.id }) },
                    { label: "Remove", onSelect: () => void remove(a), danger: true },
                  ]}
                />
              </>
            }
          />
        );
      })}
      {statusAnnouncements.length === 0 && !isNew && (
        <EmptyState data-steps-aside inset title="Nothing on the status page yet" action={newAnnouncement}>
          An announcement posts a notice or a maintenance window there.
        </EmptyState>
      )}
      {isNew && editorNode}
    </section>
  );
}

const Glyph = ({ children }: { children: string }) => (
  <span aria-hidden className="text-sm font-bold text-ink-70">
    {children}
  </span>
);

// One row of the list: the name (the button that opens it), a line on what
// it holds, and what sits at its end.
function Row({
  id,
  name,
  line,
  warn = false,
  muted = false,
  flash,
  onOpen,
  end,
}: {
  id: string;
  name: string;
  line: string;
  warn?: boolean;
  muted?: boolean;
  flash: boolean;
  onOpen: (anchor: Element | null) => void;
  end: React.ReactNode;
}) {
  return (
    <div data-row={id} data-steps-aside className="flex items-center gap-3 rounded-xl px-3 py-1.5 transition-colors hover:bg-fg/[0.04]">
      <div className="relative flex min-w-0 flex-1 items-center gap-3 py-1">
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-medium">
            <button
              type="button"
              data-row-open
              aria-label={`Edit ${name}`}
              onClick={(e) => onOpen(e.currentTarget.closest("[data-row]"))}
              className={`row-open min-w-0 truncate text-left font-medium ${muted ? "text-ink-70" : ""}`}
            >
              {name}
            </button>
            {flash && (
              <span role="status" className="saved-tag shrink-0 text-xs font-semibold text-status-up">
                Saved
              </span>
            )}
          </span>
          <span className={`block truncate text-xs ${warn ? "text-status-warning" : "text-ink-50"}`}>
            {warn ? "Check its times · " : ""}
            {line}
          </span>
        </span>
      </div>
      {end}
    </div>
  );
}
