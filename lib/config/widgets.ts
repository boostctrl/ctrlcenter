// Widget instances (#297): the admin edits one at a time, from its editor on
// Boards & widgets (#588) or in place from the layout editor (#303); the
// whole list can still be replaced through the API.
import { setsOf, type ResolvedSets } from "../permissions";
import { randomUUID } from "node:crypto";
import {
  boardName,
  boardApps,
  monitoredApps,
  newInstance,
  placeChosen,
  setLook,
  widgetInstancesUpdateSchemaFor,
  type AppItem,
  type Board,
  type Group,
  type InstanceOf,
  type MediaSource,
  type WidgetInstance,
} from "../schema";
import { mediaKinds } from "../media-access";
import { ENV_CALENDAR_ID } from "../calendar-fetch";
import { defaultSpanFor, withoutWidgets, type WidgetType } from "../layout";
import { allTags } from "../groups";
import { tileChoices, type TileChoice } from "../services/ids";
import { widgetStamp } from "../widget-stamp";
import { widgetForAdmin } from "./redact";
import { importTodoLists, readTodoList, removeTodoLists } from "../todo-lists";
import { adminsFirst, cardShownTo } from "../visibility";
import { forgetRemoved, putIn, removedWith, takeOut } from "./removed-widgets";
import { mutate, readConfigInternal, unreadConfigEntries } from "./store";

// A card whose look sets nothing (#831) is stored without one, so back to the
// theme leaves nothing in the file. But for one of `misspelled`: the file has
// a part there the read doesn't know, which stays for whoever wrote it
// (#1286), and only in a look.
function tidyLook(widget: WidgetInstance, misspelled: ReadonlySet<string>): WidgetInstance {
  if (setLook(widget.look)) return widget;
  if (misspelled.has(widget.id)) return { ...widget, look: {} };
  if (!widget.look) return widget;
  const tidy = { ...widget };
  delete tidy.look;
  return tidy;
}
// A card with who it's for as it's stored (#1235). One that doesn't say keeps
// what it's set to: a script, or a page opened before it was set, would open it
// to everyone by saving something else on it. Everyone has to be said, and then
// leaves nothing in the file, as on a card that never was set.
function withAudience(widget: WidgetInstance, stored: WidgetInstance | undefined): WidgetInstance {
  const visibility = widget.visibility ?? stored?.visibility;
  if (visibility !== undefined && (visibility !== "public" || adminsFirst(widget.type))) return { ...widget, visibility } as WidgetInstance;
  const plain = { ...widget };
  delete plain.visibility;
  return plain;
}
const misspelledLooks = async (): Promise<Set<string>> => new Set((await unreadConfigEntries()).flatMap((e) => e.card ?? []));

// Replace every widget instance. Layout rows naming an instance that's gone
// are left in place and skipped when the layout resolves (lib/layout.ts), so
// this never has to touch the layout and the two saves can't race.
export async function replaceWidgets(
  widgets: WidgetInstance[],
  // Ids the save removed (#396): their rows come off every board, as a
  // single removal's do (removeWidget), so no board keeps a row naming them.
  removed: string[] = []
): Promise<WidgetInstance[]> {
  const misspelled = await misspelledLooks();
  let lists: string[] = [];
  const saved = await mutate((config) => {
    const kept = new Set(widgets.map((w) => w.id));
    lists = config.widgets.flatMap((w) => (w.type === "todo" && !kept.has(w.id) ? [w.id] : []));
    const stored = new Map(config.widgets.map((w) => [w.id, w]));
    config.widgets = widgets.map((w) => withAudience(tidyLook(w, misspelled), stored.get(w.id)));
    if (removed.length > 0) {
      const gone = new Set(removed);
      for (const board of config.boards)
        board.layout = withoutWidgets(board.layout, gone);
    }
    return config.widgets;
  });
  await removeTodoLists(lists);
  return saved;
}

// One instance as its editor needs it (#303): as stored, secrets included —
// the board page only ever has the redacted copy, and saving that back would
// wipe them — with what the editors offer to pick from. Admin-only callers.
export type WidgetEditContext = {
  widget: WidgetInstance;
  groups: Group[];
  tags: string[];
  // The apps with status checks (#1227).
  apps: Pick<AppItem, "id" | "name" | "group" | "tags">[];
  // The apps with a tile to show, for an Applications card (#775).
  tiles: Pick<AppItem, "group" | "tags" | "private">[];
  checksOn: boolean;
  // Whether a country is chosen for public holidays (#1229).
  holidaysOn: boolean;
  // Whether a place is chosen for the weather and the sun (#1261).
  placeOn: boolean;
  // Whether the Media page is on, whose episodes and films a calendar's card
  // can show (#1248).
  mediaOn: boolean;
  // The kinds of integration that feed it.
  mediaFrom: MediaSource[];
  integrations: TileChoice[];
  // The boards showing it (a row that isn't hidden), by name, for the
  // Remove step's confirmation (#318).
  boards: string[];
  // What a service's tile gives each who gets it (#1183).
  permissions: ResolvedSets;
};
export async function widgetForEditing(id: string): Promise<WidgetEditContext | null> {
  const config = await readConfigInternal();
  const widget = config.widgets.find((w) => w.id === id);
  if (!widget) return null;
  return {
    widget,
    groups: config.groups,
    tags: allTags(config.apps),
    apps: monitoredApps(config.apps).map(({ id, name, group, tags }) => ({ id, name, group, tags })),
    tiles: boardApps(config.apps).map(({ group, tags, private: hidden }) => ({ group, tags, private: hidden })),
    checksOn: config.settings.statusChecks,
    holidaysOn: config.settings.calendarPage.holidays !== "",
    placeOn: placeChosen(config.settings.weather),
    mediaOn: config.settings.media.enabled,
    mediaFrom: mediaKinds(config.settings.media, config.integrations),
    integrations: tileChoices(config.integrations),
    boards: config.boards
      .filter((b) => b.layout.sections.some((r) => r.widget === id && !r.hidden))
      .map(boardName),
    permissions: setsOf(config),
  };
}

export class InvalidWidgetsError extends Error {}

// Save one instance, adding it when its id is new — checked against the rules
// for the whole list (caps, URL schemes), so editing one in place can't get
// past what a save of the whole list enforces. The others are left exactly as
// stored. A list already past a cap on a kind (a 2.x file upgraded with more
// feed cards than fit, #426) is held only to what's stored: an edit in place
// saves, and only adding another of that kind is refused, so the list can
// be trimmed down.
export async function saveWidget(edited: WidgetInstance): Promise<WidgetInstance> {
  const misspelled = await misspelledLooks();
  return mutate((config) => {
    const exists = config.widgets.some((w) => w.id === edited.id);
    const widget = withAudience(tidyLook(edited, misspelled), config.widgets.find((w) => w.id === edited.id));
    const next = exists
      ? config.widgets.map((w) => (w.id === widget.id ? widget : w))
      : [...config.widgets, widget];
    const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse(next);
    if (!parsed.success) throw new InvalidWidgetsError(parsed.error.issues[0]?.message ?? "Invalid widget");
    config.widgets = next;
    return widget;
  });
}

// Create a widget of a type with a fresh id (the type, then a short random
// suffix) and its defaults — the layout editor's add-widget palette (#303).
// A feed card starts with one empty URL row to type into, as in Settings.
// `integration`: a tile already set to one, so a tile for none is never left
// behind (#1186).
export async function addWidget(type: WidgetType, integration?: string): Promise<WidgetInstance> {
  return mutate((config) => {
    let id = "";
    do id = `${type}-${randomUUID().slice(0, 8)}`;
    while (config.widgets.some((w) => w.id === id));
    const created = newInstance(type, id);
    if (integration !== undefined && !config.integrations.some((i) => i.id === integration)) throw new InvalidWidgetsError("That integration isn't there any more");
    const widget =
      created.type === "feed" ? { ...created, urls: [""] } : created.type === "integration" && integration !== undefined ? { ...created, integration } : created;
    const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse([...config.widgets, widget]);
    if (!parsed.success) throw new InvalidWidgetsError(parsed.error.issues[0]?.message ?? "Can't add that widget");
    config.widgets.push(widget);
    return widget;
  });
}

// A copy of a widget under an id of its own (#830), with everything it's set
// to, credentials included, which never leave the server for it. All but its
// alerts: two of them on one address would each send every alert.
export async function duplicateWidget(id: string): Promise<WidgetInstance | null> {
  return mutate((config) => {
    const from = config.widgets.find((w) => w.id === id);
    if (!from) return null;
    // Its password is the environment's, which that one alone may use.
    if (from.type === "calendar" && from.id === ENV_CALENDAR_ID && from.username.trim() !== "" && from.password === "")
      throw new InvalidWidgetsError("This calendar's password is in the environment (CTRLCENTER_CALDAV_PASS), which a copy can't use. Add a calendar, and give it its own.");
    let fresh = "";
    do fresh = `${from.type}-${randomUUID().slice(0, 8)}`;
    while (config.widgets.some((w) => w.id === fresh));
    const copy = tidyLook({ ...structuredClone(from), id: fresh }, new Set());
    if (copy.type === "api") delete copy.alerts;
    const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse([...config.widgets, copy]);
    if (!parsed.success) throw new InvalidWidgetsError(parsed.error.issues[0]?.message ?? "Can't copy that widget");
    config.widgets.push(copy);
    return copy;
  });
}

// Where a calendar added by its address goes (#839): on the board asked
// for, or with none asked for, the first board with a Calendar card waiting,
// else the first board. On that board, a card waiting there takes it: one
// on show, with no address yet, set for everyone (#1235) and on no other
// board, so who sees its events is who can open that one. And one with no sign-in of its own, and
// not 2.x's (ENV_CALENDAR_ID): the address pasted would be read with that
// card's username and password, and 2.x's with CTRLCENTER_CALDAV_PASS,
// sent to whatever host it names. A new install's stock card is 2.x's id.
// With none, a new card goes at the board's end. Null when there's no such
// board.
export function calendarSpot(
  config: { boards: readonly Board[]; widgets: readonly WidgetInstance[] },
  boardId?: string
): { board: Board; waiting?: InstanceOf<"calendar"> } | null {
  const waitingOn = (board: Board) => {
    for (const row of board.layout.sections) {
      if (row.hidden) continue;
      const w = config.widgets.find((x) => x.id === row.widget);
      if (w?.type !== "calendar" || w.url.trim() !== "" || !cardShownTo(w, "visitor")) continue;
      if (w.id === ENV_CALENDAR_ID || w.username.trim() !== "" || w.password !== "") continue;
      if (config.boards.some((b) => b !== board && b.layout.sections.some((r) => r.widget === w.id))) continue;
      return w;
    }
    return undefined;
  };
  if (boardId !== undefined) {
    const board = config.boards.find((b) => b.id === boardId);
    return board ? { board, waiting: waitingOn(board) } : null;
  }
  for (const board of config.boards) {
    const waiting = waitingOn(board);
    if (waiting) return { board, waiting };
  }
  return config.boards[0] ? { board: config.boards[0] } : null;
}

// Put a calendar on the calendar page by its address (#839), for an admin
// adding one there: a calendar is a Calendar card on a board, so it goes
// where calendarSpot says, on the board the admin chose or the one the page
// offered first. Answers with the card and the board it's on, whose
// audience is who sees its events.
export async function addCalendarFeed(url: string, boardId?: string): Promise<{ widget: WidgetInstance; board: Board }> {
  return mutate((config) => {
    const spot = calendarSpot(config, boardId);
    if (!spot) throw new InvalidWidgetsError(boardId === undefined ? "There's no board to put the calendar on" : "That board isn't there any more");
    const { board, waiting } = spot;
    if (waiting) {
      const widget = { ...waiting, url };
      const next = config.widgets.map((w) => (w.id === widget.id ? widget : w));
      const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse(next);
      if (!parsed.success) throw new InvalidWidgetsError(parsed.error.issues[0]?.message ?? "Invalid calendar");
      config.widgets = next;
      return { widget, board };
    }
    let id = "";
    do id = `calendar-${randomUUID().slice(0, 8)}`;
    while (config.widgets.some((w) => w.id === id));
    const widget = { ...newInstance("calendar", id), url };
    const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse([...config.widgets, widget]);
    if (!parsed.success) throw new InvalidWidgetsError(parsed.error.issues[0]?.message ?? "Can't add that calendar");
    config.widgets.push(widget);
    board.layout = { ...board.layout, sections: [...board.layout.sections, { widget: id, span: defaultSpanFor("calendar") }] };
    return { widget, board };
  });
}

// Delete one instance and its rows on every board (#318), so no board keeps
// a row naming it. False when there's no such widget. `only`: for whoever
// takes back one they just made. `on` is the one board they put it on: shown on
// another by now, it stays (#1313). `as` is what was in it (`widgetStamp`): it
// stays too with anything set up in it since, as from another tab (#1490). Not
// told by it: one password put in place of another, as neither is sent. Nor
// what's on a to-do list (#1438), which isn't in the config: one with anything
// on it stays as well. Otherwise the list goes with its card.
// `undo`: a name of the caller's for the removal this is one of, which
// putBackWidgets takes back.
export async function removeWidget(id: string, only: { on?: string; as?: string; undo?: string } = {}): Promise<boolean | "elsewhere" | "changed"> {
  const { on, as, undo } = only;
  const listed = as !== undefined && (await readConfigInternal()).widgets.some((w) => w.id === id && w.type === "todo") && (await readTodoList(id).then((l) => l.items.length > 0, () => true));
  // What was on its list, if it's a to-do list. One that can't be read comes
  // back empty.
  const items = undo === undefined ? [] : await readTodoList(id).then((l) => l.items, () => []);
  let list = false;
  const removed = await mutate((config) => {
    const widget = config.widgets.find((w) => w.id === id);
    if (!widget) return false;
    if (on !== undefined && config.boards.some((b) => b.id !== on && b.layout.sections.some((r) => r.widget === id && !r.hidden))) return "elsewhere";
    if (as !== undefined && (listed || widgetStamp(widgetForAdmin(widget)) !== as)) return "changed";
    list = widget.type === "todo";
    takeOut(config, widget, undo === undefined ? undefined : { key: undo, list: items });
    return true;
  });
  if (list) await removeTodoLists([id]);
  return removed;
}

// Undo (#1527): the widgets of one removal back as they were, with their
// credentials, their places on every board and what was on a to-do list.
// Null when nothing is kept under `undo` any more.
export async function putBackWidgets(undo: string): Promise<{ widgets: WidgetInstance[]; boards: Board[] } | null> {
  const removed = removedWith(undo);
  if (!removed) return null;
  const { back, ...now } = await mutate((config) => {
    const done = putIn(config, removed);
    if ("why" in done) throw new InvalidWidgetsError(done.why);
    return { back: done.back, widgets: config.widgets, boards: config.boards };
  });
  forgetRemoved(undo);
  await importTodoLists(Object.fromEntries(removed.filter((r) => r.list.length > 0).map((r) => [r.widget.id, r.list])), back);
  return now;
}
