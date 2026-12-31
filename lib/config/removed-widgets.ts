// The widgets an admin removed a moment ago, for its Undo (#1527). They're kept
// here, not sent to the page with the answer as a removed app is: a calendar's
// password and an API card's key never leave the server (#382). In memory and
// for an hour, so what was removed for good is soon nowhere.
import { putBack, withWidgetsBack, withoutWidgets } from "../layout";
import { widgetInstancesUpdateSchemaFor, type Board, type Config, type WidgetInstance } from "../schema";
import { globalSingleton } from "../singleton";
import type { TodoItem } from "../todo";

const KEPT_MS = 60 * 60_000;
const MAX_KEPT = 20;

// One widget as it was, and the widgets and the boards it was among. `list` is
// what was on it, for a to-do list, which isn't in the config.
type Removed = { widget: WidgetInstance; among: string[]; boards: Pick<Board, "id" | "layout">[]; list: TodoItem[] };
const kept = globalSingleton("__ctrlcenterRemovedWidgets", () => new Map<string, { at: number; removed: Removed[] }>());

function dropOld(now = Date.now()): void {
  for (const [key, { at }] of kept) if (now - at > KEPT_MS) kept.delete(key);
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
}

// Takes a widget out of `config`, and its rows off every board. With `undo`,
// the removal it's one of, it's kept under that.
export function takeOut(config: Config, widget: WidgetInstance, undo?: { key: string; list: TodoItem[] }): void {
  if (undo) {
    const boards = config.boards.filter((b) => b.layout.sections.some((r) => r.widget === widget.id) || b.layout.phone?.some((r) => r.widget === widget.id));
    const one: Removed = { widget, among: config.widgets.map((w) => w.id), boards: boards.map(({ id, layout }) => ({ id, layout })), list: undo.list };
    kept.set(undo.key, { at: Date.now(), removed: [...(kept.get(undo.key)?.removed ?? []), one] });
    dropOld();
  }
  config.widgets = config.widgets.filter((w) => w.id !== widget.id);
  for (const board of config.boards) board.layout = withoutWidgets(board.layout, new Set([widget.id]));
}

export const removedWith = (key: string): readonly Removed[] | null => {
  dropOld();
  return kept.get(key)?.removed ?? null;
};
export const forgetRemoved = (key: string) => void kept.delete(key);

// Puts them back in `config`, the last one removed first, so each finds what it
// was among: its place in the list, and on each board that's still there. One
// whose id is taken stays out. Answers why not, when there's no room for them.
export function putIn(config: Config, removed: readonly Removed[]): { back: string[] } | { why: string } {
  const back: string[] = [];
  let widgets = config.widgets;
  const boards = new Map(config.boards.map((b) => [b.id, b.layout]));
  for (const { widget, among, boards: on } of removed.toReversed()) {
    if (widgets.some((w) => w.id === widget.id)) continue;
    const one = new Set([widget.id]);
    const byId = new Map(widgets.map((w) => [w.id, w]).concat([[widget.id, widget]]) as [string, WidgetInstance][]);
    widgets = putBack(
      widgets.map((w) => w.id),
      among,
      (id) => id,
      one
    ).map((id) => byId.get(id)!);
    for (const { id, layout } of on) {
      const now = boards.get(id);
      if (now) boards.set(id, withWidgetsBack(now, layout, one));
    }
    back.push(widget.id);
  }
  const parsed = widgetInstancesUpdateSchemaFor(config.widgets).safeParse(widgets);
  if (!parsed.success) return { why: parsed.error.issues[0]?.message ?? "Invalid widget" };
  config.widgets = widgets;
  for (const b of config.boards) b.layout = boards.get(b.id)!;
  return { back };
}
