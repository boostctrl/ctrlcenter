"use client";

import { useState } from "react";
import Link from "next/link";
import { buttonClasses } from "@/lib/buttons";
import { packByRef, packKey, type ThemePack } from "@/lib/theme";
import { boardName, MAX_BOARD_NAME, MAX_BOARDS } from "@/lib/schema";
import AudiencePicker from "@/components/admin/AudiencePicker";
import IconChooser from "../IconChooser";
import { Button, Card, Hint, ListPanel, MoveButtons, RemoveButton, ToggleRow, controlClasses } from "../ui";
import type { SettingsDraft } from "./useSettingsDraft";

// The boards (#298): one row each, in navigation order. The first is the
// home page. A board's id is its URL, set from its name when it's created
// and kept through renames so links to it keep working.
function BoardsCard({ d, themePacks }: { d: SettingsDraft; themePacks: ThemePack[] }) {
  const { boards, savedBoardIds, addBoard, updateBoard, moveBoard, removeBoard } = d;
  const [draftName, setDraftName] = useState("");
  const add = () => {
    if (!draftName.trim()) return;
    addBoard(draftName);
    setDraftName("");
  };
  return (
    <Card
      title="Boards"
      intro="Separate dashboards, each with its own arrangement of widgets. The first board is the home page; switch boards from the corner menu, or with the 1–9, [ and ] keys. A private board is there for admins, and for the members and groups you share it with. A board's icon shows beside its name in the menus."
    >
      <ListPanel>
        {boards.map((b, i) => {
          const label = boardName(b);
          const href = i === 0 ? "/" : `/b/${b.id}`;
          return (
            <div key={b.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                {boards.length > 1 && (
                  <MoveButtons index={i} count={boards.length} label={`${label} board`} onMove={moveBoard} />
                )}
                <IconChooser
                  value={b.icon ?? ""}
                  onChange={(icon) => updateBoard(b.id, { icon })}
                  label={`Icon for the ${label} board`}
                  name={label}
                />
                <input
                  value={b.name}
                  maxLength={MAX_BOARD_NAME}
                  onChange={(e) => updateBoard(b.id, { name: e.target.value })}
                  placeholder={b.id}
                  aria-label={`Name of the ${label} board`}
                  className={`${controlClasses} min-w-0 flex-1 basis-40`}
                />
                <select
                  value={b.visibility}
                  onChange={(e) =>
                    updateBoard(b.id, { visibility: e.target.value === "private" ? "private" : "public" })
                  }
                  aria-label={`Who can open the ${label} board`}
                  className={controlClasses}
                >
                  <option value="public">Everyone</option>
                  <option value="private">Private</option>
                </select>
                {/* A gallery theme pinned on the board (#337), by its key so
                    a rename keeps the pin (#395); a pin saved by name still
                    selects its pack. */}
                <select
                  value={(() => {
                    const pack = packByRef(themePacks, b.theme);
                    return pack ? packKey(pack) : "";
                  })()}
                  onChange={(e) => updateBoard(b.id, { theme: e.target.value })}
                  aria-label={`Theme for the ${label} board`}
                  className={controlClasses}
                >
                  <option value="">Site theme</option>
                  {themePacks.map((p) => (
                    <option key={packKey(p)} value={packKey(p)}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {savedBoardIds.has(b.id) ? (
                  <Link href={`${href}?edit=1`} className={buttonClasses("ghost", "sm")}>
                    Arrange
                  </Link>
                ) : (
                  <Button variant="ghost" size="sm" disabled>
                    Arrange
                  </Button>
                )}
                {boards.length > 1 && (
                  <RemoveButton label={`Delete the ${label} board`} onClick={() => removeBoard(b.id, label)} />
                )}
              </div>
              {b.visibility === "private" && (
                <AudiencePicker
                  idPrefix={`board-${b.id}-audience`}
                  value={b.audience}
                  onChange={(audience) => updateBoard(b.id, { audience })}
                />
              )}
              <span className="text-xs text-ink-45">
                {i === 0 ? "Home page, at /" : `At ${href}`}
                {b.visibility === "private" && i === 0 && boards.length > 1
                  ? " — visitors who aren't signed in get the first board open to everyone instead"
                  : ""}
              </span>
            </div>
          );
        })}
      </ListPanel>
      {boards.length < MAX_BOARDS && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5 text-sm">
            <span className="text-[13px] font-medium text-ink-60">New board</span>
            <input
              value={draftName}
              maxLength={MAX_BOARD_NAME}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Media, Infra, Family…"
              className={controlClasses}
            />
          </label>
          <Button type="submit" variant="ghost" size="sm" disabled={!draftName.trim()}>
            Add board
          </Button>
        </form>
      )}
      <Hint>
        A new board starts empty: open it with Arrange, then show widgets from
        the tray. Widgets are shared, so the same notes card can sit on two
        boards. Deleting a board keeps its widgets.
      </Hint>
    </Card>
  );
}

export default function LayoutSection({
  d,
  themePacks,
}: {
  d: SettingsDraft;
  // The gallery, to pin a theme on a board (#337).
  themePacks: ThemePack[];
}) {
  const { settings, setSettings, isWidgetShown, setWidgetShown, widgetToggles, instancesOf, updateWidget, widgetLabels } =
    d;
  const headerCards = instancesOf("headerCard");
  return (
    <>
      <BoardsCard d={d} themePacks={themePacks} />
      <Card
        title="Visible widgets"
        intro="Show or hide widgets on the home page (the first board). The content widgets (calendars, feeds, notes…) each have their own switch further down this page; the split clock/weather/status widgets are managed in the home-page editor."
      >
        <div className="flex flex-col gap-2.5">
          {widgetToggles.map((t) => (
            <ToggleRow
              key={t.id}
              label={t.label}
              checked={isWidgetShown(t.id)}
              onChange={(shown) => setWidgetShown(t.id, shown)}
            />
          ))}
          {headerCards.map((w) => (
            <ToggleRow
              key={w.id}
              label={
                headerCards.length > 1
                  ? `Date & clock (inside ${widgetLabels[w.id]})`
                  : "Date & clock (inside the header card)"
              }
              checked={w.type === "headerCard" && w.showClock}
              onChange={(showClock) => updateWidget(w.id, { showClock })}
            />
          ))}
          <ToggleRow
            label="Floating navigation menu"
            checked={settings.settingsButton}
            onChange={(settingsButton) => setSettings({ ...settings, settingsButton })}
          />
        </div>
        {!settings.settingsButton && (
          <Hint>
            With the floating navigation menu off, reach the admin directly at
            /admin.
          </Hint>
        )}
      </Card>

      <Card
        title="Arrangement"
        intro="Widgets are arranged directly on each board: drag to reorder, resize by dragging a card's edges, and show or hide everything in place — including swapping the header card for the split clock, weather, and status widgets. Each board's Arrange button above opens it in the editor."
      >
        <Link href="/?edit=1" className={`${buttonClasses("ghost", "sm")} self-start`}>
          Arrange the home page
        </Link>
      </Card>
    </>
  );
}
