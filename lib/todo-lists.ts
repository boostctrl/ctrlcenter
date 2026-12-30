// What's on each to-do list card (#1438), kept on the server: one file per
// card in `todo/` beside config.yaml, as `prefs/` keeps each account's look
// (#637). A list is the household's to change, a few times a day, and
// config.yaml is the admin's: it can live in git, and a card's editor saves
// its settings whole, which would take back what was ticked meanwhile.
//
// Written atomically and 0600, one change to a list at a time, each made to
// the list the one before it left. Read from the disk each time: it's small,
// and one put back from a backup of the folder is then right at once.
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "./config/files";
import { globalSingleton } from "./singleton";
import { log, errorReason } from "./log";
import { MAX_TODO_ITEMS, MAX_TODO_TEXT, changedTodo, todoFull, todoText, type TodoChange, type TodoItem, type TodoList } from "./todo";

const DIR_NAME = "todo";
// The lists from before the last import that had any to replace.
const KEPT_NAME = `${DIR_NAME}.bak`;
const FILE_VERSION = 1;
// A card's id, as lib/schema/instances.ts has it: checked again here since it
// names a file.
const CARD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;

const itemId = z.string().regex(ITEM_ID);
const itemIds = z.array(itemId).max(MAX_TODO_ITEMS);
const itemText = z.string().max(MAX_TODO_TEXT).refine((t) => todoText(t) !== "");
const itemAt = z.number().int().min(0).max(MAX_TODO_ITEMS).optional();
export const todoChangeSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("add"), id: itemId, text: itemText }),
  z.object({ do: z.literal("put"), items: z.array(z.object({ id: itemId, text: itemText, done: z.boolean(), at: itemAt })).min(1).max(MAX_TODO_ITEMS) }),
  z.object({ do: z.literal("tick"), id: itemId, done: z.boolean() }),
  z.object({ do: z.literal("remove"), ids: itemIds }),
  z.object({ do: z.literal("clear"), ids: itemIds }),
]);

// The file is there but couldn't be read, or isn't a list: nothing is written
// over it, or what it holds would be lost.
export class TodoUnreadableError extends Error {}
export class TodoFullError extends Error {}

// The change each list is in the middle of, by card.
const writing = globalSingleton("__ctrlcenterTodoLists", () => new Map<string, Promise<unknown>>());

// Resolved lazily so tests can point CONFIG_PATH at a scratch directory.
function dir(name = DIR_NAME): string {
  const configPath =
    process.env.CONFIG_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "config", "config.yaml");
  return path.join(/* turbopackIgnore: true */ path.dirname(configPath), name);
}
function fileOf(card: string): string {
  if (!CARD_ID.test(card)) throw new Error(`Not a card's id: ${card}`);
  return path.join(/* turbopackIgnore: true */ dir(), `${card}.json`);
}

// The items of a file or a backup: what isn't one, or is there twice, is left
// out, as are those past the most a list holds.
function cleanItems(input: unknown): TodoItem[] | null {
  if (!Array.isArray(input)) return null;
  const seen = new Set<string>();
  return input
    .flatMap((v): TodoItem[] => {
      const i = v as Partial<TodoItem> | null;
      if (!i || typeof i !== "object" || typeof i.id !== "string" || !ITEM_ID.test(i.id) || typeof i.text !== "string") return [];
      const text = todoText(i.text);
      if (text === "" || seen.has(i.id)) return [];
      seen.add(i.id);
      return [{ id: i.id, text, done: i.done === true }];
    })
    .slice(0, MAX_TODO_ITEMS);
}

// A card's list: an empty one where nothing was ever put on it.
export async function readTodoList(card: string): Promise<TodoList> {
  const from = fileOf(card);
  let raw: string;
  try {
    raw = await fs.readFile(from, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { at: 0, items: [] };
    log.warn(`couldn't read the to-do list of ${card}: ${errorReason(e)}`);
    throw new TodoUnreadableError(card);
  }
  type File = { at?: unknown; items?: unknown } | null;
  let file: File;
  try {
    file = JSON.parse(raw) as File;
  } catch {
    // Said below, with one that's JSON and no list.
    file = null;
  }
  const items = cleanItems(file?.items);
  if (!items) {
    log.warn(`the to-do list of ${card} isn't readable; nothing is written over ${DIR_NAME}/${card}.json until it's put right or deleted`);
    throw new TodoUnreadableError(card);
  }
  const at = file?.at;
  return { at: typeof at === "number" && Number.isSafeInteger(at) && at >= 0 ? at : 0, items };
}

// One list's writes, in order; each sees the one before it.
function queue<T>(card: string, task: () => Promise<T>): Promise<T> {
  const prev = writing.get(card) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  writing.set(card, next);
  const done = () => {
    if (writing.get(card) === next) writing.delete(card);
  };
  next.then(done, done);
  return next;
}

async function store(card: string, list: TodoList): Promise<TodoList> {
  await fs.mkdir(dir(), { recursive: true, mode: 0o700 });
  await writeFileAtomic(fileOf(card), JSON.stringify({ version: FILE_VERSION, ...list }));
  return list;
}

// Later than the list it changes, even when the clock has been set back.
const nextTime = (was: TodoList) => Math.max(Date.now(), was.at + 1);

// Make one change to a card's list, and answer with the list after it. Throws
// TodoFullError for an item it has no room for, and TodoUnreadableError.
export function changeTodoList(card: string, change: TodoChange): Promise<TodoList> {
  return queue(card, async () => {
    const was = await readTodoList(card);
    if (todoFull(was.items, change)) throw new TodoFullError(card);
    const items = changedTodo(was.items, change);
    if (JSON.stringify(items) === JSON.stringify(was.items)) return was;
    return store(card, { at: nextTime(was), items });
  });
}

// When the card goes, so does its list.
export async function removeTodoLists(cards: Iterable<string>): Promise<void> {
  await Promise.all([...cards].filter((c) => CARD_ID.test(c)).map((card) => queue(card, () => fs.rm(fileOf(card), { force: true }))));
}

// The lists in the folder whose card isn't one of `cards`: a restore's, whose
// file had other cards. A new card given the same id would have the old list.
export async function pruneTodoLists(cards: readonly string[]): Promise<void> {
  const known = new Set(cards);
  const files = await listFiles().catch(() => [] as string[]);
  await removeTodoLists(files.map((f) => f.slice(0, -5)).filter((card) => !known.has(card)));
}

// The lists' files, by name: not a folder somebody made among them.
const listFiles = async (): Promise<string[]> => (await fs.readdir(dir(), { withFileTypes: true })).flatMap((f) => (f.isFile() && f.name.endsWith(".json") ? [f.name] : []));

// Before an import puts other lists in their place: a copy of every list's
// file as it is, readable or not, in a folder beside theirs, as the config is
// kept in config.yaml.bak. Answers whether there were any. With none, what an
// earlier import kept stays: the first of two in a row may have been the
// mistake, and have left none here.
export async function keepTodoLists(): Promise<boolean> {
  let files: string[];
  try {
    files = await listFiles();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
  if (files.length === 0) return false;
  const kept = dir(KEPT_NAME);
  const next = `${kept}.tmp`;
  await fs.rm(next, { recursive: true, force: true });
  try {
    await fs.mkdir(next, { recursive: true, mode: 0o700 });
    for (const f of files) await fs.copyFile(path.join(/* turbopackIgnore: true */ dir(), f), path.join(/* turbopackIgnore: true */ next, f));
    await fs.rm(kept, { recursive: true, force: true });
    await fs.rename(next, kept);
  } catch (e) {
    await fs.rm(next, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
  return true;
}

// For Admin → Backup: what's on each card's list, by the card's id. One that
// can't be read is left out, with a line in the log, rather than failing it.
export async function exportTodoLists(cards: readonly string[]): Promise<Record<string, TodoItem[]>> {
  const read = await Promise.all(cards.map(async (card) => [card, (await readTodoList(card).catch(() => null))?.items ?? []] as const));
  return Object.fromEntries(read.filter(([, items]) => items.length > 0));
}

// A backup's lists; null for a bundle that isn't one.
export function parseBundledTodoLists(input: unknown): Record<string, TodoItem[]> | null {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Record<string, TodoItem[]> = {};
  for (const [card, value] of Object.entries(input)) {
    const items = CARD_ID.test(card) ? cleanItems(value) : null;
    if (!items) return null;
    out[card] = items;
  }
  return out;
}

// Put a backup's lists back, on the cards there are, over whatever is there,
// readable or not.
export async function importTodoLists(bundle: Record<string, TodoItem[]>, cards: readonly string[]): Promise<void> {
  for (const card of cards) {
    const items = bundle[card];
    if (items) await queue(card, async () => store(card, { at: nextTime(await readTodoList(card).catch(() => ({ at: 0, items: [] }))), items }));
  }
}
